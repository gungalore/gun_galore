#!/usr/bin/env bash
# ────────────────────────────────────────────────────────────────────
# Deploy to the live box.
#
#   bash infra/deploy/deploy.sh [--backend-only|--frontend-only]
#
# ── WHY THE BUILDS ARE SYNCHRONOUS ─────────────────────────────────
#
# An earlier version detached each build, wrote BUILD_EXIT to a log, and polled
# for it. That polling loop was the bug that took the site down on 2026-08-19 —
# `grep -c ... || echo 0` emits "0\n0" when there is no match, so it broke on
# its first iteration and reloaded pm2 onto a half-written .next.
#
# The rewrite that replaced the loop was tested and correct, and STILL wrong,
# because the premise was wrong: measured on this box, `ssh host "cmd &"`
# returns only after the backgrounded job finishes — 13 seconds for a 12-second
# sleep, and no better with setsid, because ssh holds the session until its
# descendants release the channel. So the poller never had anything to wait for.
# Every "safe to reload" it ever printed said "0s". The deploy was safe by
# ACCIDENT: ssh blocked, so the build was always done before the check ran.
#
# ssh already waits. So the build runs in the foreground and its exit code is
# read DIRECTLY — no marker file, no parsing, no polling, and no chance of
# misreading any of them. The whole apparatus existed to work around a tool-call
# timeout on the operator's side, and it bought a failure mode for nothing.
#
# This means a full run takes as long as the builds do (~4 minutes). That is
# correct behaviour for a deploy, not a problem to engineer around.
#
# ── THE OTHER TWO RECURRING MISTAKES ───────────────────────────────
#
#   DEPLOYING TO THE RETIRED BOX. `ssh gungalore` no longer resolves — the alias
#   was deleted because deploying there applies a replaced migration baseline
#   over a live database. This only
#   ever talks to `alloutdoor`, and refuses if the branch or HEAD is not what
#   was just pushed.
#
#   STALE PRISMA TYPES. `nest build` type-checks against the OLD generated
#   client and pm2 then reloads the old dist. `prisma generate` always runs
#   first.
#
# Nothing is reloaded unless its build genuinely succeeded AND left a usable
# artefact. A refused deploy is not an outage — the old version keeps serving.
# ────────────────────────────────────────────────────────────────────
set -uo pipefail

HOST=alloutdoor
APP=/home/alloutdoor/app
BRANCH=feat/takealot-ux-parity

say() { printf '\n=== %s ===\n' "$*"; }
die() { printf '\nSTOPPED: %s\n' "$*" >&2; exit 1; }

MODE=both
SKIP_BACKUP=no
for arg in "$@"; do
  case "$arg" in
    --backend-only|--frontend-only) MODE="$arg" ;;
    --skip-backup) SKIP_BACKUP=yes ;;
    *) die "unknown argument: $arg" ;;
  esac
done

# ── 0. local ────────────────────────────────────────────────────────
say "local checks"
[ -d backend ] && [ -d frontend ] || die "run this from the repo root"
git diff --quiet || die "uncommitted changes — commit or stash first"
LOCAL=$(git rev-parse HEAD)
echo "local HEAD: ${LOCAL:0:8}"
git push -q origin "$BRANCH" || die "push failed"
echo "pushed $BRANCH"

# ── 1. the right box, and a pull that will not be blocked ───────────
say "verifying the target"
REMOTE_BRANCH=$(ssh "$HOST" "cd $APP && git rev-parse --abbrev-ref HEAD")
[ "$REMOTE_BRANCH" = "$BRANCH" ] || die "box is on '$REMOTE_BRANCH', expected '$BRANCH'"
echo "box branch: $REMOTE_BRANCH"

# ── 2. BACK UP BEFORE ANYTHING ON THE BOX CHANGES ───────────────────
#
# This runs before the lockfile reset and before the pull, because those are
# the first things that modify the box. "Back up before changing anything"
# is only true if nothing has changed yet.
#
# ⚠️ A FAILED BACKUP IS FATAL. It used to be `|| echo "WARNING"`, which meant a
# broken backup.sh printed one line and the deploy carried on into
# `prisma migrate deploy` — a migration against production with no rollback
# point. The warning scrolled past in the build output and nobody saw it.
# Use --skip-backup to override deliberately; there is no accidental path.
#
# ⚠️ AND "IT EXITED 0" IS NOT A BACKUP. This checks the dump is NEW (touched
# during this run) and NON-EMPTY, because listing the latest dump happily
# prints yesterday's when today's never got written — the same class of
# mistake as trusting a build that exits 0 without an artefact.
say "pre-deploy backup"
if [ "$SKIP_BACKUP" = "yes" ]; then
  echo "  SKIPPED by --skip-backup — no rollback point for this deploy"
else
  STAMP_BEFORE=$(ssh "$HOST" "date +%s")
  ssh "$HOST" "~/bin/backup.sh"     || die "backup FAILED — nothing on the box has been touched. See /var/backups/alloutdoor/backup.log"

  DUMP=$(ssh "$HOST" "ls -t /var/backups/alloutdoor/db/*.dump 2>/dev/null | head -1")
  [ -n "$DUMP" ] || die "backup exited 0 but produced no dump — refusing to deploy"

  DUMP_AGE=$(ssh "$HOST" "stat -c %Y '$DUMP'")
  DUMP_SIZE=$(ssh "$HOST" "stat -c %s '$DUMP'")
  [ "$DUMP_AGE" -ge "$STAMP_BEFORE" ]     || die "latest dump $(basename "$DUMP") predates this run — backup.sh wrote nothing new"
  [ "$DUMP_SIZE" -gt 0 ] || die "dump $(basename "$DUMP") is empty — refusing to deploy"

  echo "  rollback point: $(basename "$DUMP") (${DUMP_SIZE} bytes)"
fi

# ── 2b. the pull, now that a rollback point exists ──────────────────
# npm install rewrites package-lock.json on the box, which eventually blocks a
# fast-forward pull. Those edits are never wanted — the lockfile in the repo is
# the intended one — so they are discarded rather than left to fail a deploy at
# the worst moment.
# ⚠️ ONE PATH AT A TIME. This used to name three lockfiles in a single
# `git checkout --`, including a ROOT package-lock.json that does not exist in
# this repo. git rejects the WHOLE pathspec list when one entry matches
# nothing, so neither real lockfile was ever reset — and `2>/dev/null; true`
# hid the failure, so the deploy died one step later at the pull instead,
# blaming "local edits on the box". Reset each independently.
for LOCK in backend/package-lock.json frontend/package-lock.json warden/package-lock.json; do
  ssh "$HOST" "cd $APP && git checkout -- $LOCK 2>/dev/null || true"
done
ssh "$HOST" "cd $APP && git pull --ff-only -q origin $BRANCH" || die "pull failed — check for local edits on the box"
REMOTE=$(ssh "$HOST" "cd $APP && git rev-parse HEAD")
[ "$REMOTE" = "$LOCAL" ] || die "box HEAD ${REMOTE:0:8} != local ${LOCAL:0:8}"
echo "box HEAD matches local: ${REMOTE:0:8}"

# ── 3. backend ──────────────────────────────────────────────────────
if [ "$MODE" != "--frontend-only" ]; then
  say "backend"
  ssh "$HOST" "cd $APP/backend && npm install --no-audit --no-fund >/dev/null 2>&1" \
    || die "npm install failed"
  ssh "$HOST" "cd $APP/backend && npx prisma migrate deploy 2>&1 | tail -3" \
    || die "prisma migrate deploy failed"
  # ALWAYS before the build: nest build type-checks against the generated
  # client, and a stale one lets pm2 reload the old dist with no visible error.
  ssh "$HOST" "cd $APP/backend && npx prisma generate >/dev/null 2>&1" \
    || die "prisma generate failed"

  echo "  building (this takes a minute)…"
  ssh "$HOST" "cd $APP/backend && npm run build" || die "backend build FAILED — nothing was reloaded, the old version is still serving"

  # A build can exit 0 and still leave nothing usable if the disk filled.
  ssh "$HOST" "test -s $APP/backend/dist/src/main.js" \
    || die "backend build exited 0 but dist/src/main.js is missing or empty"

  ssh "$HOST" "pm2 reload alloutdoor-backend --update-env >/dev/null 2>&1" || die "pm2 reload failed"
  sleep 10
  # TWICE: one 200 can be the old process still answering during a rolling reload.
  ssh "$HOST" "curl -sf http://localhost:3001/api/health >/dev/null" || die "backend unhealthy after reload"
  echo "  health 1: OK"
  sleep 4
  ssh "$HOST" "curl -sf http://localhost:3001/api/health >/dev/null" || die "backend unhealthy on second check"
  echo "  health 2: OK"
fi

# ── 4. frontend ─────────────────────────────────────────────────────
if [ "$MODE" != "--backend-only" ]; then
  say "frontend"
  ssh "$HOST" "cd $APP/frontend && npm install --no-audit --no-fund >/dev/null 2>&1" \
    || die "npm install failed"

  echo "  building (this takes a few minutes)…"
  ssh "$HOST" "cd $APP/frontend && npm run build" || die "frontend build FAILED — nothing was reloaded, the old version is still serving"

  # BUILD_ID, not .next — the directory exists throughout the build and proves
  # nothing. An empty BUILD_ID is exactly the state the site was reloaded into
  # on 2026-08-19.
  ssh "$HOST" "test -s $APP/frontend/.next/BUILD_ID" \
    || die "frontend build exited 0 but .next/BUILD_ID is missing or empty"

  ssh "$HOST" "pm2 reload alloutdoor-frontend --update-env >/dev/null 2>&1" || die "pm2 reload failed"
  sleep 12
  ssh "$HOST" "curl -sf http://localhost:3000 >/dev/null" || die "frontend unhealthy after reload"
  echo "  health 1: OK"
  sleep 4
  ssh "$HOST" "curl -sf http://localhost:3000 >/dev/null" || die "frontend unhealthy on second check"
  echo "  health 2: OK"
fi

# ── 5. warden ───────────────────────────────────────────────────────
#
# 🚨 THIS STAGE DID NOT EXIST UNTIL 2026-09-03, AND THAT IS WHY WARDEN HAD
# NEVER RUN. Its source ships with the pull like everything else, so the box
# had the code for weeks — but nothing installed it, built it or started it,
# and the Site board sat reading "Warden is not deployed" with no step
# anywhere that would have changed that.
#
# ⚠️ WARDEN NEVER FAILS THE DEPLOY. It watches the marketplace; it is not the
# marketplace. A box with no warden/.env yet, or one where the process was
# never started, is a normal state — this stage says so plainly and moves on,
# because dying here would block a frontend fix on a monitoring daemon. The
# one thing it will NOT do is stay quiet: a skipped Warden is printed as a
# skip, never as a success.
if [ "$MODE" != "--frontend-only" ]; then
  say "warden"

  if ! ssh "$HOST" "test -d $APP/warden"; then
    echo "  SKIPPED: no warden/ on the box"
  else
    ssh "$HOST" "cd $APP/warden && npm install --no-audit --no-fund >/dev/null 2>&1"       || echo "  WARNING: warden npm install failed — leaving the running process alone"

    if ssh "$HOST" "cd $APP/warden && npm run build >/dev/null 2>&1"; then
      # Same guard the other two get: an exit 0 with nothing usable behind it
      # is the state a full disk produces. boot.js, not index.js — see
      # warden/ecosystem.config.cjs for why that distinction is load-bearing.
      if ssh "$HOST" "test -s $APP/warden/dist/boot.js"; then

        # `pm2 describe` rather than a grep of `pm2 list`: the list is a
        # rendered table and "warden" would also match a process merely
        # mentioning it. Absent is not an error — it is a first deploy.
        if ssh "$HOST" "pm2 describe warden >/dev/null 2>&1"; then
          ssh "$HOST" "pm2 reload warden --update-env >/dev/null 2>&1"             || echo "  WARNING: pm2 reload warden failed"
          sleep 6
          # It fails closed on a missing or short WARDEN_TOKEN by EXITING at
          # boot, so "still online a few seconds later" is a real check and
          # not a formality. min_uptime/max_restarts bound the spin.
          if ssh "$HOST" "pm2 describe warden | grep -q 'status.*online'"; then
            echo "  reloaded and online"
          else
            echo "  WARNING: warden is NOT online after reload — pm2 logs warden"
          fi
        else
          echo "  SKIPPED: built, but no pm2 process yet."
          echo "           First deploy: cd $APP/warden && pm2 start ecosystem.config.cjs && pm2 save"
          echo "           It needs warden/.env (mode 600) with WARDEN_TOKEN first — see warden/README.md."
        fi
      else
        echo "  WARNING: warden build exited 0 but dist/boot.js is missing — not reloading"
      fi
    else
      echo "  WARNING: warden build FAILED — the running process was left alone"
    fi
  fi
fi

# ── 6. from outside ─────────────────────────────────────────────────
#
# The 18+ entrance gate was retired on 2026-12-16. `/` must now answer 200 to
# an anonymous visitor, the old `/gate` URL must permanently redirect to `/`,
# and robots.txt + sitemap.xml must both be reachable. A redirect on `/` or a
# 200 gate page means the old gate build is still serving.
say "public"
for i in 1 2; do
  out=$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' https://alloutdoor.co.za/)
  code=${out%% *}
  location=${out#* }
  echo "  site: $code ${location:-(no redirect)}"
  [ "$code" = "200" ] || die "public site returned $code (expected 200; is the old gate still redirecting?)"

  gate_out=$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' https://alloutdoor.co.za/gate)
  gate_code=${gate_out%% *}
  gate_location=${gate_out#* }
  echo "  old gate: $gate_code ${gate_location:-(no redirect)}"
  [ "$gate_code" = "308" ] || die "old /gate returned $gate_code, expected 308 to /"
  [ "$gate_location" = "https://alloutdoor.co.za/" ] || die "old /gate redirect went to $gate_location"

  robots=$(curl -s -o /dev/null -w '%{http_code}' https://alloutdoor.co.za/robots.txt)
  sitemap=$(curl -s -o /dev/null -w '%{http_code}' https://alloutdoor.co.za/sitemap.xml)
  echo "  robots: $robots, sitemap: $sitemap"
  [ "$robots" = "200" ] || die "robots.txt returned $robots"
  [ "$sitemap" = "200" ] || die "sitemap.xml returned $sitemap"
  sleep 3
done

say "deployed ${LOCAL:0:8}"
ssh "$HOST" "pm2 list --no-color | grep -E 'alloutdoor-(backend|frontend)|warden'"
