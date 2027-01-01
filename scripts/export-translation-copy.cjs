#!/usr/bin/env node
'use strict';

/*
 * Export the English source copy for the ALL Outdoor Afrikaans localisation
 * project, with the context needed to choose the right Afrikaans wording.
 *
 * This is deliberately a SOURCE-COPY INVENTORY, not an i18n runtime:
 *   - the site has no message catalogue yet, so there are no production keys;
 *   - the IDs in the export are stable for this generated file only;
 *   - no legal pages, admin screens or customer-authored content are exported.
 *
 * Usage:
 *   node scripts/export-translation-copy.cjs
 *   node scripts/export-translation-copy.cjs --out docs/localisation/...
 *   node scripts/export-translation-copy.cjs --stats
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const FRONTEND = path.join(ROOT, 'frontend');
const ts = require(path.join(FRONTEND, 'node_modules', 'typescript'));

const OUT_REL = path.join(
  'docs',
  'localisation',
  'all-outdoor-website-translation-source.txt',
);

const args = process.argv.slice(2);
const statsOnly = args.includes('--stats');
const filterArg = args.find((a) => a.startsWith('--filter='));
const filterRe = filterArg ? new RegExp(filterArg.slice('--filter='.length), 'i') : null;
const jsonOutArg = args.find((a) => a.startsWith('--json-out='));
const jsonOut = jsonOutArg ? jsonOutArg.slice('--json-out='.length) : null;
const outIndex = args.indexOf('--out');
const outPath = outIndex >= 0 && args[outIndex + 1]
  ? path.resolve(args[outIndex + 1])
  : path.join(ROOT, OUT_REL);

/* ───────────────────────────── source scope ───────────────────────────── */

function walkFiles(dir, predicate, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.next', '.git', 'dist'].includes(entry.name)) continue;
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(p, predicate, acc);
    else if (predicate(p)) acc.push(p);
  }
  return acc;
}

const isTsSource = (p) =>
  /\.(ts|tsx)$/.test(p) && !/\.(spec|test)\.(ts|tsx)$/.test(p);

function keepFrontendFile(p) {
  if (!isTsSource(p)) return false;
  const rel = path.relative(FRONTEND, p).split(path.sep).join('/');
  if (rel.startsWith('app/(legal)/')) return false;
  if (rel.startsWith('app/admin/')) return false;
  // This is a legal annex, not product UI. It is part of the signed-in
  // terms and is intentionally outside the "no legal copy" scope.
  if (rel.startsWith('app/members/regulated-items/')) return false;
  if (rel.startsWith('components/admin/')) return false;
  if (rel.startsWith('lib/scan-v3/')) return false;
  if (rel.startsWith('components/scan-v3/')) return false;
  if (/\/__(?:fixtures|mocks)__\//.test(`/${rel}`)) return false;
  // CIP cartridge names are proper technical designations, not prose.
  if (rel === 'lib/post-vocab-cartridges.ts') return false;
  // Handled by extractPostVocab() so the helper's value/label/aliases/group
  // arguments are assigned the right roles instead of being scraped.
  if (rel === 'lib/post-vocab.ts') return false;
  // Build/dev files not rendered by the customer-facing app.
  if (rel.startsWith('scripts/')) return false;
  return true;
}

/* ───────────────────────────── shared text utils ───────────────────────── */

const NAMED_ENTITIES = {
  amp: '&',
  apos: "'",
  quot: '"',
  nbsp: ' ',
  lt: '<',
  gt: '>',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  laquo: '«',
  raquo: '»',
  times: '×',
  rarr: '→',
  larr: '←',
  check: '✓',
  bull: '•',
  middot: '·',
  copy: '©',
  reg: '®',
  trade: '™',
  deg: '°',
  euro: '€',
  pound: '£',
};

function decodeEntities(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => {
      try { return String.fromCodePoint(parseInt(n, 16)); } catch { return _; }
    })
    .replace(/&#(\d+);/g, (_, n) => {
      try { return String.fromCodePoint(Number(n)); } catch { return _; }
    })
    .replace(/&([a-zA-Z]+);/g, (m, n) => NAMED_ENTITIES[n] ?? m);
}

function normalize(s) {
  return decodeEntities(String(s))
    .replace(/\u00a0/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function oneLine(s) {
  return normalize(s).replace(/\s+/g, ' ').trim();
}

function repairMojibake(s) {
  // A handful of source files contain UTF-8 punctuation that was decoded as
  // Windows-1252 and then saved as UTF-8 again. Reverse that for the copy
  // inventory, but flag it so the source can be fixed separately.
  const cp1252 = new Map([
    [0x20ac, 0x80], [0x201a, 0x82], [0x0192, 0x83], [0x201e, 0x84],
    [0x2026, 0x85], [0x2020, 0x86], [0x2021, 0x87], [0x02c6, 0x88],
    [0x2030, 0x89], [0x0160, 0x8a], [0x2039, 0x8b], [0x0152, 0x8c],
    [0x017d, 0x8e], [0x2018, 0x91], [0x2019, 0x92], [0x201c, 0x93],
    [0x201d, 0x94], [0x2022, 0x95], [0x2013, 0x96], [0x2014, 0x97],
    [0x02dc, 0x98], [0x2122, 0x99], [0x0161, 0x9a], [0x203a, 0x9b],
    [0x0153, 0x9c], [0x017e, 0x9e], [0x0178, 0x9f],
  ]);
  const byteFor = (ch) => {
    const cp = ch.codePointAt(0);
    return cp <= 0xff ? cp : (cp1252.get(cp) ?? -1);
  };
  const chars = [...s];
  let out = '';
  let changed = false;
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const cp = ch.codePointAt(0);
    if (cp === 0xe2 && i + 2 < chars.length) {
      const b1 = byteFor(chars[i + 1]);
      const b2 = byteFor(chars[i + 2]);
      if (b1 >= 0x80 && b1 <= 0xbf && b2 >= 0x80 && b2 <= 0xbf) {
        out += String.fromCodePoint(((cp & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f));
        i += 2;
        changed = true;
        continue;
      }
    }
    if ((cp === 0xc2 || cp === 0xc3) && i + 1 < chars.length) {
      const b1 = byteFor(chars[i + 1]);
      if (b1 >= 0x80 && b1 <= 0xbf) {
        out += String.fromCodePoint(((cp & 0x1f) << 6) | (b1 & 0x3f));
        i += 1;
        changed = true;
        continue;
      }
    }
    out += ch;
  }
  return { text: out, repaired: changed };
}

function hasLetters(s) {
  return /[A-Za-zÀ-ÖØ-öø-ÿ]/.test(s);
}

function startsWithLetter(s) {
  return /^[A-Za-zÀ-ÖØ-öø-ÿ]/.test(s);
}

function wordCount(s) {
  return (s.match(/[A-Za-zÀ-ÖØ-öø-ÿ]+(?:['’][A-Za-z]+)?/g) || []).length;
}

function isLikelyNaturalLanguage(s) {
  if (!s || s.length < 2 || !hasLetters(s)) return false;
  if (/^[A-Za-z]$/.test(s)) return false; // a currency symbol / single glyph
  if (/^[Mm]\s*[-+]?\d/.test(s) && /^[MmZzLlHhVvCcSsQqTtAa0-9.,\s+-]+$/.test(s)) return false; // SVG path
  if (/^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(s)) return false;
  if (/^(https?:|mailto:|tel:|data:|\/\/|\/api\/|\/)[^\s]*$/i.test(s)) return false;
  if (/^[a-z]{2,3}(?:[-_][A-Z]{2})?$/.test(s)) return false; // locale / language code
  if (/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+\/\S*/.test(s)) return false; // dev API line
  if (/^[a-z0-9]+(?:[:-][a-z0-9]+)+$/.test(s)) return false; // event / custom event name
  if (/^[A-Z_][A-Z0-9_]{2,}$/.test(s)) return false; // enum or constant
  if (/^[a-z][a-zA-Z0-9]+(?:\.[a-zA-Z0-9]+)+$/.test(s)) return false; // dotted token
  if (/^\d{4}-\d{2}-\d{2}(?:T|\s|$)/.test(s)) return false;
  if (/\{?[A-Za-z_.]+\}?T\d{2}:\d{2}:\d{2}Z?/.test(s)) return false; // date skeleton
  if (/^[0-9a-f]{16,}$/i.test(s)) return false;
  if (/^(var|rgba?|hsla?)\(/.test(s)) return false;
  if (/(?:var\(--|\b\d+(?:\.\d+)?px\b|\bcubic-bezier\(|\bcalc\(|@media|@keyframes)/.test(s)) return false;
  if (/^(M|m|Z|z|c|C)[0-9\s,.-]+$/.test(s)) return false;
  if (/^#[0-9a-f]{3,8}$/i.test(s)) return false;
  if (/^[A-Z0-9_./:-]+$/.test(s)) return false; // enum / code identifier
  if (/^[a-z0-9_-]+$/.test(s)) return false; // slug / token
  if (/(?:^|\s)(?:--[\w-]+|!?[a-z]+-\[?[\w./%-]+\]?)/.test(s) && wordCount(s) >= 2) {
    // Tailwind-ish class strings are usually found in a skipped className attr.
    if (/\b(?:flex|grid|block|inline-flex|rounded|border|bg-|text-|px-|py-|mt-|mb-|w-full|h-full|items-|justify-|gap-|relative|absolute|hidden)\b/.test(s)) {
      return false;
    }
  }
  return wordCount(s) >= 2 || /[.!?…]$/.test(s);
}

function posixRelative(p) {
  return path.relative(ROOT, p).split(path.sep).join('/');
}

function lineOf(sf, node) {
  return sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
}

/* ───────────────────────────── screen labels ───────────────────────────── */

const APP_AREA_LABELS = new Map([
  ['', 'Home'],
  ['a', 'Action links (secure token pages)'],
  ['account', 'Account'],
  ['bench', 'The Bench / reloading tool'],
  ['brand', 'Brand pages'],
  ['brands', 'Brands'],
  ['cart', 'Cart'],
  ['category', 'Category pages'],
  ['checkout', 'Checkout'],
  ['coming-soon', 'Coming-soon page'],
  ['community', 'Community'],
  ['condition-guide', 'Condition guide'],
  ['consent', 'Consent pages'],
  ['dashboard', 'Seller dashboard'],
  ['dealer-portal', 'Dealer portal'],
  ['documents', 'Document Centre'],
  ['faq', 'Help and FAQ'],
  ['forgot-password', 'Forgot password'],
  ['how-selling-works', 'How selling works'],
  ['kyc', 'Identity verification'],
  ['licence-centre', 'Licence Centre / Motivation Writer'],
  ['listings', 'Listings'],
  ['members', 'Members'],
  ['messages', 'Messages'],
  ['motivation', 'Motivation'],
  ['my', 'My account'],
  ['not-found', 'Page not found'],
  ['notifications', 'Notifications'],
  ['offers', 'Offers'],
  ['offline', 'Offline'],
  ['orders', 'Orders'],
  ['preview', 'Preview'],
  ['profile', 'Profile'],
  ['report-a-bug', 'Report a bug'],
  ['reset-password', 'Reset password'],
  ['saved-searches', 'Saved searches'],
  ['scan', 'Document scanning'],
  ['sellers', 'Seller profile'],
  ['settings', 'Settings'],
  ['shipping', 'Shipping'],
  ['sign-in', 'Sign in'],
  ['sign-up', 'Sign up'],
  ['support', 'Support'],
  ['transactions', 'Transactions'],
  ['v', 'Consent / handover page'],
  ['value', 'Item valuation'],
  ['verify-email', 'Verify email'],
  ['verify-phone', 'Verify phone'],
  ['wishlist', 'Wishlist'],
  ['witness', 'Witness form'],
]);

const COMPONENT_AREA_LABELS = new Map([
  ['bench', 'The Bench / reloading tool'],
  ['bug-report', 'Report a bug'],
  ['community', 'Community'],
  ['consent', 'Consent pages'],
  ['document-centre', 'Document Centre'],
  ['licence-centre', 'Licence Centre / Motivation Writer'],
  ['licence-pack', 'Licence pack'],
  ['licence-tracker', 'Application tracker'],
  ['media', 'Media upload'],
  ['motivation', 'Motivation'],
  ['pwa', 'Installed-app (PWA) shell'],
  ['scan', 'Document scanning'],
  ['scan-upload', 'Document scanning'],
  ['sell', 'Selling flow'],
  ['shell', 'Site shell'],
  ['ui', 'Shared UI'],
  ['valuation', 'Item valuation'],
]);

function surfaceFor(relPosix) {
  const parts = relPosix.replace(/^frontend\//, '').split('/');
  if (parts[0] === 'app') {
    const rest = parts.slice(1);
    const file = rest[rest.length - 1];
    let dirs = rest.slice(0, -1);
    let label = APP_AREA_LABELS.get(dirs[0] ?? '') ?? (dirs[0] || 'Home');
    if (!dirs.length && file === 'layout.tsx') return 'Site-wide layout and chrome';
    if (!dirs.length) return label;
    const route = '/' + dirs.join('/');
    let detail = dirs.slice(1).join(' / ');
    if (file !== 'page.tsx') {
      const base = file.replace(/\.(tsx|ts)$/, '');
      detail = detail ? `${detail} / ${base}` : base;
    }
    return `${label}${detail ? ` — ${detail}` : ''} (route ${route})`;
  }
  if (parts[0] === 'components') {
    const rest = parts.slice(1);
    const fileBase = (rest[rest.length - 1] || '').replace(/\.(tsx|ts)$/, '');
    const dirs = rest.slice(0, -1);
    if (!dirs.length) return `Shared component — ${fileBase}`;
    const area = COMPONENT_AREA_LABELS.get(dirs[0]) ?? dirs[0].replace(/-/g, ' ');
    return `Shared component — ${area}${dirs.length > 1 ? ' / ' + dirs.slice(1).join(' / ') : ''} — ${fileBase}`;
  }
  if (parts[0] === 'lib') {
    return `Shared frontend library — ${(parts[1] ?? 'lib').replace(/\.(tsx|ts)$/, '')}`;
  }
  return relPosix;
}

/* ───────────────────────────── JSX helpers ─────────────────────────────── */

const VISIBLE_ATTRS = new Set([
  'aria-label',
  'ariaLabel',
  'aria-description',
  'ariaDescription',
  'aria-placeholder',
  'aria-valuetext',
  'label',
  'placeholder',
  'hint',
  'title',
  'alt',
  'description',
  'subtitle',
  'tipTitle',
  'tipLabel',
  'tip',
  'backLabel',
  'body',
  'emptyMsg',
  'desc',
  'cancelLabel',
  'confirmLabel',
  'helper',
  'helperText',
  'helperMessage',
  'message',
  'emptyText',
  'emptyLabel',
  'prompt',
  'caption',
  'heading',
  'subheading',
  'ctaLabel',
  'confirmText',
  'cancelText',
  'titleText',
  'descriptionText',
  'labelText',
  'lastUpdated',
  'summary',
  'sublabel',
  'error',
  'changeLabel',
  'removeLabel',
  'nextLabel',
  'badgeLabel',
  'defaultTitle',
  'unavailableMessage',
  'maintenanceMessage',
  'categoryLabel',
  'publishError',
  'amountText',
  'titleAccessory',
]);

const SEMANTIC_TAGS = new Map([
  ['h1', 'heading (H1)'],
  ['h2', 'heading (H2)'],
  ['h3', 'heading (H3)'],
  ['h4', 'heading (H4)'],
  ['h5', 'heading (H5)'],
  ['h6', 'heading (H6)'],
  ['p', 'paragraph'],
  ['li', 'list item'],
  ['label', 'form label'],
  ['option', 'select option'],
  ['legend', 'form-group legend'],
  ['summary', 'disclosure toggle'],
  ['th', 'table heading'],
  ['td', 'table cell'],
  ['dt', 'definition-list term'],
  ['dd', 'definition-list description'],
  ['caption', 'table caption'],
  ['figcaption', 'image caption'],
  ['blockquote', 'quotation'],
  ['a', 'link label'],
  ['button', 'button label'],
  ['title', 'title / accessible name'],
  ['text', 'SVG text'],
  ['tspan', 'SVG text'],
]);

function jsxTagName(node, sf) {
  if (!node) return '';
  const name = ts.isJsxElement(node)
    ? node.openingElement.tagName
    : node.tagName;
  if (!name) return '';
  return name.getText(sf);
}

function isInsideRawElement(ancestors, sf) {
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const a = ancestors[i];
    if (ts.isJsxElement(a)) {
      const tag = jsxTagName(a, sf).split('.').pop().toLowerCase();
      if (tag === 'style' || tag === 'script' || tag === 'code' || tag === 'pre' || tag === 'kbd' || tag === 'samp') {
        return true;
      }
    }
    if (ts.isFunctionLike(a)) break;
  }
  return false;
}

function isButtonTag(tag) {
  return tag === 'button' || /(?:^|\.)(?:Button|Btn)$/.test(tag);
}

function semanticRoleForTag(tag) {
  const simple = tag.split('.').pop().replace(/<.*>$/, '');
  if (isButtonTag(tag)) return 'button label';
  if (/^(?:Link|NavLink)$/.test(simple)) return 'link label';
  if (SEMANTIC_TAGS.has(simple.toLowerCase())) return SEMANTIC_TAGS.get(simple.toLowerCase());
  if (/^(?:Button|IconButton|SubmitButton|ActionButton)$/.test(simple)) return 'button label';
  if (/Title$/.test(simple)) return 'heading / title';
  if (/Text$/.test(simple)) return 'text';
  return null;
}

const BLOCK_TAGS = new Set([
  'button', 'a', 'Link', 'NavLink', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'p', 'li', 'label', 'option', 'legend', 'summary', 'th', 'td', 'dt', 'dd',
  'caption', 'figcaption', 'blockquote', 'title', 'text', 'tspan',
]);

function findAncestor(ancestors, predicate) {
  for (let i = ancestors.length - 1; i >= 0; i--) {
    if (predicate(ancestors[i])) return ancestors[i];
  }
  return null;
}

function nearestJsxElements(ancestors) {
  return ancestors.filter((a) => ts.isJsxElement(a));
}

function jsxRoleFromAncestors(ancestors, sf) {
  const els = nearestJsxElements(ancestors);
  for (let i = els.length - 1; i >= 0; i--) {
    const tag = jsxTagName(els[i], sf);
    const role = semanticRoleForTag(tag);
    if (role) return { role, tag, element: els[i] };
  }
  if (els.length) {
    const tag = jsxTagName(els[els.length - 1], sf);
    return { role: `text in <${tag}>`, tag, element: els[els.length - 1] };
  }
  return null;
}

function jsxBlockAncestor(ancestors, sf) {
  const els = nearestJsxElements(ancestors);
  for (let i = els.length - 1; i >= 0; i--) {
    const tag = jsxTagName(els[i], sf);
    if (BLOCK_TAGS.has(tag) || semanticRoleForTag(tag)) return els[i];
  }
  return els.length ? els[els.length - 1] : null;
}

function functionDisplayName(fn, sf) {
  if (!fn) return '';
  if (fn.name && typeof fn.name.getText === 'function') return fn.name.getText(sf);
  let p = fn.parent;
  if (p && ts.isVariableDeclaration(p)) return p.name.getText(sf);
  if (p && ts.isPropertyAssignment(p)) return p.name.getText(sf);
  if (p && ts.isPropertyDeclaration(p)) return p.name.getText(sf);
  if (p && ts.isExportAssignment(p)) return 'default export';
  return '';
}

function nearestFunctionContext(ancestors, sf) {
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const a = ancestors[i];
    if (
      ts.isFunctionDeclaration(a) ||
      ts.isFunctionExpression(a) ||
      ts.isArrowFunction(a) ||
      ts.isMethodDeclaration(a)
    ) {
      return functionDisplayName(a, sf);
    }
  }
  return '';
}

/* ───────────────────────────── context builders ───────────────────────── */

function getKeyPath(node, sf) {
  const names = [];
  let cur = node;
  for (let depth = 0; depth < 8 && cur && cur.parent; depth++) {
    cur = cur.parent;
    if (ts.isPropertyAssignment(cur)) {
      names.unshift(cur.name.getText(sf).replace(/^['"]|['"]$/g, ''));
    } else if (ts.isVariableDeclaration(cur)) {
      names.unshift(cur.name.getText(sf));
      break;
    } else if (
      ts.isFunctionDeclaration(cur) ||
      ts.isClassDeclaration(cur)
    ) {
      if (cur.name) names.unshift(cur.name.getText(sf));
      break;
    }
  }
  return names.join(' → ');
}

function getConditionContext(ancestors, sf) {
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const a = ancestors[i];
    if (ts.isConditionalExpression(a)) {
      // Only meaningful when the string is in a branch, not the test.
      if (a.whenTrue === ancestors[i + 1]) {
        return `${oneLine(a.condition.getText(sf)).slice(0, 180)} → true branch`;
      }
      if (a.whenFalse === ancestors[i + 1]) {
        return `${oneLine(a.condition.getText(sf)).slice(0, 180)} → false branch`;
      }
      // A nested node in a branch has an ancestor between it and the conditional.
      // Check by node position rather than direct parent.
    }
    if (ts.isIfStatement(a)) {
      const test = oneLine(a.expression.getText(sf)).slice(0, 180);
      return `if (${test})`;
    }
  }
  return '';
}

function getEnclosingTernaryFor(node, sf) {
  // Position-based check: is `node` inside the true/false branch of a ternary,
  // rather than its condition? Walk up, checking ranges.
  let cur = node;
  let cursor = node;
  while (cursor && cursor.parent) {
    const p = cursor.parent;
    if (ts.isConditionalExpression(p)) {
      const nStart = node.getStart(sf);
      const nEnd = node.getEnd();
      const t = p.whenTrue;
      const f = p.whenFalse;
      if (nStart >= t.getStart(sf) && nEnd <= t.getEnd()) {
        return `${oneLine(p.condition.getText(sf)).slice(0, 180)} → true branch`;
      }
      if (nStart >= f.getStart(sf) && nEnd <= f.getEnd()) {
        return `${oneLine(p.condition.getText(sf)).slice(0, 180)} → false branch`;
      }
      // In the condition itself: not a display condition.
      return '';
    }
    if (
      ts.isFunctionDeclaration(p) ||
      ts.isArrowFunction(p) ||
      ts.isFunctionExpression(p) ||
      ts.isMethodDeclaration(p)
    ) {
      return '';
    }
    cursor = p;
  }
  return '';
}

function getCallContext(ancestors, sf) {
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const a = ancestors[i];
    if (ts.isCallExpression(a)) {
      return oneLine(a.expression.getText(sf)).slice(0, 100);
    }
    if (ts.isFunctionLike(a) || ts.isJsxElement(a)) break;
  }
  return '';
}

function getNearestStatementCondition(ancestors, sf, node) {
  // Direct if/else branch check for non-JSX strings.
  let child = node;
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const a = ancestors[i];
    if (ts.isIfStatement(a)) {
      const s = node.getStart(sf);
      const e = node.getEnd();
      if (child === a.thenStatement || (child.getStart && child.getStart(sf) >= a.thenStatement.getStart(sf) && child.getEnd() <= a.thenStatement.getEnd())) {
        return `if (${oneLine(a.expression.getText(sf)).slice(0, 160)})`;
      }
      if (a.elseStatement && child.getStart && child.getStart(sf) >= a.elseStatement.getStart(sf) && child.getEnd() <= a.elseStatement.getEnd()) {
        return `else of if (${oneLine(a.expression.getText(sf)).slice(0, 160)})`;
      }
      return '';
    }
    if (ts.isFunctionLike(a)) break;
    child = a;
  }
  return '';
}

function flattenJsxForContext(node, sf, depth = 0, budget = { n: 0 }) {
  if (!node || depth > 8 || budget.n > 360) return '';
  let out = '';
  const add = (s) => {
    if (!s || budget.n > 360) return;
    const room = 360 - budget.n;
    const piece = s.slice(0, room);
    out += piece;
    budget.n += piece.length;
  };
  const visitExpr = (expr, d) => {
    if (!expr || d > 7) return;
    expr = unwrapExpression(expr);
    if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) return add(expr.text);
    if (ts.isTemplateExpression(expr)) return add(templateOutline(expr));
    if (ts.isConditionalExpression(expr)) {
      visitExpr(expr.whenTrue, d + 1);
      add(' / ');
      visitExpr(expr.whenFalse, d + 1);
      return;
    }
    if (ts.isBinaryExpression(expr) && expr.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      visitExpr(expr.left, d + 1);
      visitExpr(expr.right, d + 1);
      return;
    }
    if (
      ts.isBinaryExpression(expr) &&
      [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(expr.operatorToken.kind)
    ) {
      visitExpr(expr.left, d + 1);
      add(' / ');
      visitExpr(expr.right, d + 1);
      return;
    }
    if (ts.isBinaryExpression(expr) && expr.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
      visitExpr(expr.right, d + 1);
      return;
    }
    if (ts.isArrayLiteralExpression(expr)) {
      expr.elements.forEach((el, i) => {
        if (i) add(', ');
        visitExpr(el, d + 1);
      });
      return;
    }
    if (ts.isCallExpression(expr)) {
      // Common string-producing wrappers: show the call expression as a placeholder.
      return add(`{${oneLine(expr.expression.getText(sf)).slice(0, 45)}}`);
    }
    if (ts.isIdentifier(expr) || ts.isPropertyAccessExpression(expr)) {
      return add(`{${oneLine(expr.getText(sf)).slice(0, 55)}}`);
    }
    add('{…}');
  };
  if (ts.isJsxElement(node)) {
    for (const c of node.children) {
      if (ts.isJsxText(c)) add(c.text);
      else if (ts.isJsxExpression(c)) visitExpr(c.expression, depth);
      else if (ts.isJsxElement(c)) add(flattenJsxForContext(c, sf, depth + 1, budget));
      else if (ts.isJsxFragment(c)) add(flattenJsxForContext(c, sf, depth + 1, budget));
    }
  } else if (ts.isJsxFragment(node)) {
    for (const c of node.children) {
      if (ts.isJsxText(c)) add(c.text);
      else if (ts.isJsxExpression(c)) visitExpr(c.expression, depth);
      else if (ts.isJsxElement(c)) add(flattenJsxForContext(c, sf, depth + 1, budget));
      else if (ts.isJsxFragment(c)) add(flattenJsxForContext(c, sf, depth + 1, budget));
    }
  }
  return out;
}

function unwrapExpression(expr) {
  for (;;) {
    if (!expr) return expr;
    if (
      ts.isParenthesizedExpression(expr) ||
      ts.isAsExpression(expr) ||
      ts.isTypeAssertionExpression(expr) ||
      ts.isNonNullExpression(expr) ||
      (typeof ts.isSatisfiesExpression === 'function' && ts.isSatisfiesExpression(expr))
    ) {
      expr = expr.expression;
      continue;
    }
    return expr;
  }
}

function templateOutline(tpl) {
  let out = tpl.head.text;
  for (const span of tpl.templateSpans) {
    const e = oneLine(span.expression.getText());
    out += `{${e.length > 60 ? e.slice(0, 57) + '…' : e}}`;
    out += span.literal.text;
  }
  return out;
}

/* ───────────────────────────── candidate records ───────────────────────── */

const records = [];
const recordKeys = new Set();
const handled = new WeakSet();
let currentFile = null;
let currentSource = null;
let currentRel = null;

function addRecord({ english, node, role, screen, component, context, condition, sourceLine, flags, confidence = 'high', part = 'website-ui' }) {
  let text = oneLine(english);
  const fixed = repairMojibake(text);
  text = fixed.text;
  if (!text || !hasLetters(text)) return false;
  if (/^[A-Za-z]$/.test(text)) return false;
  if (text.length > 12000) text = text.slice(0, 12000) + '…';
  const line = sourceLine ?? lineOf(currentSource, node);
  const key = `${currentRel}:${line}:${text}`;
  if (recordKeys.has(key)) return false;
  recordKeys.add(key);
  const cleanMeta = (value) => oneLine(repairMojibake(String(value ?? '')).text);
  const entry = {
    english: text,
    line,
    file: currentRel,
    screen: cleanMeta(screen ?? surfaceFor(currentRel)),
    role: cleanMeta(role || 'text'),
    component: cleanMeta(component || ''),
    context: cleanMeta(context || ''),
    condition: cleanMeta(condition || ''),
    flags: [
      ...(flags || []),
      ...(fixed.repaired ? ['source contains mojibake punctuation — clean this up before translation'] : []),
    ],
    confidence,
    part,
  };
  records.push(entry);
  return true;
}

/* ───────────────────────────── terminology flags ───────────────────────── */

const TERM_FLAGS = [
  [/\b(dealer stock|dealer transfer|private arrangement|stock-in|stocking dealer|handover|handed over|dispatch|dispatched)\b/i, 'handover / vehicle-transfer vocabulary'],
  [/\b(make (?:an )?offer|counter(?:ed| offer)?|offer(?:s|ed|ing)?|place bid|auto bid|outbid|bid(?:s|ding)?|lead|reserve(?: price)?)\b/i, 'offer / auction vocabulary'],
  [/\b(listing|listings|list(?:ed)? for free|list an item)\b/i, 'listing / advert vocabulary'],
  [/\b(dealer|licen[cs]e|motivation|competency certificate|serial number|firearm|air rifle|calibre|barrel|rifle|shotgun|handgun|SAPS)\b/i, 'firearm / SAPS vocabulary'],
  [/\b(like new|condition[- ]grade)\b/i, 'condition-grade vocabulary'],
  [/\b(buyer protection|guarantee|warranty)\b/i, 'buyer-protection wording'],
  [/\b(wishlist|saved searches|feature in feed|featured placement|featured listing)\b/i, 'saved / featured vocabulary'],
  [/\b(cart|basket|checkout)\b/i, 'cart / checkout vocabulary'],
];

function flagsFor(english, role, context) {
  const out = [];
  for (const [re, label] of TERM_FLAGS) {
    if (re.test(english)) {
      if (label === 'firearm / SAPS vocabulary' && role === 'image alt text' && /ALL Outdoor/i.test(english)) continue;
      out.push(label);
    }
  }
  if (/^(?:New|Like New|Good|Fair|Poor)$/i.test(english.trim()) || /(?:condition|grade)/i.test(role) || /condition guide/i.test(context || '')) {
    out.push('condition-grade vocabulary');
  }
  return [...new Set(out)];
}

/* ───────────────────────────── JSX value traversal ─────────────────────── */

function markStringNodes(root) {
  if (!root) return;
  (function walk(n) {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateExpression(n)) {
      handled.add(n);
      if (ts.isStringLiteral(n) && n.parent && ts.isJsxAttribute(n.parent)) { /* already handled by caller */ }
    }
    if (ts.isJsxElement(n) || ts.isJsxFragment(n)) {
      // A nested JSX subtree is processed on its own. Do not swallow its
      // attribute/text strings into the outer expression.
      return;
    }
    ts.forEachChild(n, walk);
  })(root);
}

function markAllStringsInSubtree(root) {
  if (!root) return;
  (function walk(n) {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateExpression(n)) {
      handled.add(n);
    }
    ts.forEachChild(n, walk);
  })(root);
}

function addVisibleString(english, node, ancestors, opts = {}) {
  const { roleOverride, conditionOverride, extraContext, flags: extraFlags } = opts;
  const jsxRole = roleOverride ?? jsxRoleFromAncestors(ancestors, currentSource);
  const role = jsxRole?.role ?? 'text';
  const block = jsxBlockAncestor(ancestors, currentSource);
  let blockText = block ? oneLine(flattenJsxForContext(block, currentSource)) : '';
  if (blockText.length > 330) blockText = blockText.slice(0, 327) + '…';
  const contextBits = [];
  if (blockText && blockText !== oneLine(english)) contextBits.push(`nearby text: “${blockText}”`);
  if (opts.tag && jsxRole?.tag) contextBits.push(`element: <${jsxRole.tag}>`);
  if (extraContext) contextBits.push(extraContext);
  if (opts.parentTag && opts.parentTag !== jsxRole?.tag) contextBits.push(`nearest element: <${opts.parentTag}>`);
  const condition = conditionOverride ?? getEnclosingTernaryFor(node, currentSource) ?? '';
  const component = nearestFunctionContext(ancestors, currentSource);
  const flags = flagsFor(english, role, contextBits.join(' '));
  return addRecord({
    english,
    node,
    role,
    component,
    context: contextBits.join('; '),
    condition,
    flags: [...flags, ...(extraFlags || [])],
    confidence: 'high',
  });
}

function collectValueStrings(expr, ancestors, opts = {}, state = {}) {
  if (!expr) return;
  expr = unwrapExpression(expr);
  if (!expr) return;
  if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
    handled.add(expr);
    const cond = state.condition ?? getEnclosingTernaryFor(expr, currentSource) ?? '';
    addVisibleString(expr.text, expr, ancestors, {
      roleOverride: opts.roleOverride,
      conditionOverride: cond,
      extraContext: opts.extraContext,
      flags: opts.flags,
      parentTag: opts.parentTag,
    });
    return;
  }
  if (ts.isTemplateExpression(expr)) {
    handled.add(expr);
    const text = templateOutline(expr);
    const cond = state.condition ?? getEnclosingTernaryFor(expr, currentSource) ?? '';
    addVisibleString(text, expr, ancestors, {
      roleOverride: opts.roleOverride,
      conditionOverride: cond,
      extraContext: opts.extraContext,
      flags: opts.flags,
      parentTag: opts.parentTag,
    });
    return;
  }
  if (ts.isConditionalExpression(expr)) {
    const cond = oneLine(expr.condition.getText(currentSource)).slice(0, 180);
    collectValueStrings(expr.whenTrue, ancestors, opts, { ...state, condition: `${cond} → true branch` });
    collectValueStrings(expr.whenFalse, ancestors, opts, { ...state, condition: `${cond} → false branch` });
    return;
  }
  if (ts.isBinaryExpression(expr)) {
    const op = expr.operatorToken.kind;
    if (op === ts.SyntaxKind.PlusToken) {
      const { text, nodes } = flattenPlus(expr);
      if (hasLetters(text) && nodes.length) {
        handled.add(expr);
        for (const n of nodes) handled.add(n);
        const cond = state.condition ?? getEnclosingTernaryFor(expr, currentSource) ?? '';
        addVisibleString(text, nodes[0] ?? expr, ancestors, {
          roleOverride: opts.roleOverride,
          conditionOverride: cond,
          extraContext: opts.extraContext,
          flags: opts.flags,
          parentTag: opts.parentTag,
        });
      }
      return;
    }
    if (op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken) {
      collectValueStrings(expr.left, ancestors, opts, state);
      collectValueStrings(expr.right, ancestors, opts, state);
      return;
    }
    if (op === ts.SyntaxKind.AmpersandAmpersandToken) {
      collectValueStrings(expr.right, ancestors, opts, state);
      return;
    }
    return;
  }
  if (ts.isArrayLiteralExpression(expr)) {
    for (const el of expr.elements) collectValueStrings(el, ancestors, opts, state);
    return;
  }
  // A nested JSX element has its own visible nodes visited by the main walk.
  // Calls, identifiers and property reads are dynamic values: they are
  // represented by their surrounding copy, not turned into source copy.
}

function flattenPlus(expr) {
  let text = '';
  const nodes = [];
  function rec(e) {
    e = unwrapExpression(e);
    if (!e) return;
    if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      rec(e.left);
      rec(e.right);
    } else if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) {
      text += e.text;
      nodes.push(e);
    } else if (ts.isTemplateExpression(e)) {
      text += templateOutline(e);
      nodes.push(e);
    } else {
      let src = '';
      try { src = oneLine(e.getText(currentSource)); } catch { src = '…'; }
      text += `{${src.length > 60 ? src.slice(0, 57) + '…' : src}}`;
    }
  }
  rec(expr);
  return { text: normalize(text), nodes };
}

function collectAttrStrings(attr, ancestors, sf) {
  const name = attr.name.getText(sf);
  const init = attr.initializer;
  if (!init) return;
  const roleByAttr = {
    'aria-label': 'accessible name (aria-label)',
    ariaLabel: 'accessible name (aria-label)',
    'aria-description': 'accessible description (aria-description)',
    ariaDescription: 'accessible description (aria-description)',
    'aria-placeholder': 'accessible placeholder (aria-placeholder)',
    'aria-valuetext': 'accessible value text (aria-valuetext)',
    placeholder: 'input placeholder',
    alt: 'image alt text',
    title: 'tooltip / title attribute',
    label: 'label prop',
    hint: 'hint prop',
    description: 'description prop',
    subtitle: 'subtitle prop',
    tipTitle: 'tooltip title prop',
    tipLabel: 'tooltip label prop',
    tip: 'tooltip prop',
    backLabel: 'back-link label prop',
    body: 'body prop',
    emptyMsg: 'empty-state message prop',
    desc: 'description prop',
    cancelLabel: 'cancel-button label prop',
    confirmLabel: 'confirm-button label prop',
    helper: 'helper text prop',
    helperText: 'helper text prop',
    helperMessage: 'helper text prop',
    message: 'message prop',
    emptyText: 'empty-state text prop',
    emptyLabel: 'empty-state label prop',
    prompt: 'prompt prop',
    caption: 'caption prop',
    heading: 'heading prop',
    subheading: 'subheading prop',
    ctaLabel: 'CTA label prop',
    confirmText: 'confirm action text prop',
    cancelText: 'cancel action text prop',
    titleText: 'title text prop',
    descriptionText: 'description text prop',
    labelText: 'label text prop',
  };
  const role = roleByAttr[name] ?? 'visible text attribute';
  // Target element: the JSX element owning this attribute.
  let owner = ancestors[ancestors.length - 1];
  // The caller passes ancestors ending at the JSXAttribute; step back to owner.
  for (let i = ancestors.length - 1; i >= 0; i--) {
    if (ts.isJsxElement(ancestors[i])) { owner = ancestors[i]; break; }
  }
  const ownerTag = owner ? jsxTagName(owner, sf) : '';
  const ownerText = owner ? oneLine(flattenJsxForContext(owner, sf)).slice(0, 220) : '';
  const extra = ownerText && ownerText !== '' ? `owner element: <${ownerTag}> “${ownerText}”` : `owner element: <${ownerTag}>`;
  const opts = { roleOverride: { role }, extraContext: extra };
  if (init && (ts.isStringLiteral(init) || ts.isNoSubstitutionTemplateLiteral(init))) {
    handled.add(init);
    addVisibleString(init.text, init, ancestors, opts);
  } else if (init && ts.isJsxExpression(init) && init.expression) {
    markAllStringsInSubtree(init.expression);
    collectValueStrings(init.expression, ancestors, opts);
  }
}

/* ───────────────────────────── generic string rules ────────────────────── */

const PROP_COPY_KEYS = new Set([
  'label', 'labels', 'title', 'subtitle', 'description', 'desc', 'hint',
  'helper', 'helperText', 'helperMessage', 'text', 'message', 'msg', 'error',
  'success', 'reason', 'note', 'notes', 'blurb', 'summary', 'headline',
  'caption', 'empty', 'emptyMsg', 'emptyText', 'emptyLabel', 'placeholder',
  'ariaLabel', 'aria-label', 'detail', 'details', 'copy', 'prompt', 'tagline',
  'name', 'intro', 'outro', 'warning', 'cta', 'confirm', 'cancel', 'question',
  'answer', 'backLabel', 'nextLabel', 'prevLabel', 'confirmLabel',
  'cancelLabel', 'tip', 'tipTitle', 'tipLabel', 'subheading', 'heading',
  'ctaLabel', 'body', 'subject', 'preheader', 'shortText', 'longText',
  'emptyLine', 'lead', 'notThis', 'means',
]);

const STYLE_KEYS = new Set([
  'color', 'colour', 'background', 'backgroundColor', 'border', 'borderColor',
  'borderTop', 'borderBottom', 'borderLeft', 'borderRight', 'borderWidth',
  'borderStyle', 'borderRadius', 'borderTopColor', 'borderBottomColor',
  'borderLeftColor', 'borderRightColor', 'padding', 'paddingTop', 'paddingBottom',
  'paddingLeft', 'paddingRight', 'margin', 'marginTop', 'marginBottom',
  'marginLeft', 'marginRight', 'fontFamily', 'fontSize', 'fontWeight',
  'fontStyle', 'lineHeight', 'letterSpacing', 'textAlign', 'textTransform',
  'textDecoration', 'textDecorationLine', 'textDecorationColor', 'display',
  'position', 'top', 'left', 'right', 'bottom', 'width', 'height', 'minWidth',
  'minHeight', 'maxWidth', 'maxHeight', 'gap', 'rowGap', 'columnGap',
  'gridTemplateColumns', 'gridTemplateRows', 'alignItems', 'justifyContent',
  'flexDirection', 'flexWrap', 'flex', 'flexShrink', 'flexGrow', 'overflow',
  'overflowX', 'overflowY', 'whiteSpace', 'boxShadow', 'outline', 'opacity',
  'transform', 'transition', 'zIndex', 'cursor', 'pointerEvents', 'objectFit',
  'aspectRatio', 'backgroundImage', 'textOverflow', 'wordBreak', 'listStyle',
  'appearance', 'boxSizing', 'filter', 'backdropFilter', 'animation',
  'boxShadow', 'stroke', 'fill', 'strokeWidth', 'strokeLinecap',
  'strokeLinejoin', 'strokeDasharray', 'vectorEffect', 'shapeRendering',
]);

const TECHNICAL_CALL_RE = /(?:^|\.)(?:console\.(?:log|warn|error|info|debug)|logger\.(?:log|warn|error|debug|info)|track\w*|analytics\.\w+|capture\w*|fetch|apiFetch|event(?:\(|$)|dispatchEvent|setItem|getItem|removeItem|querySelector|setAttribute|getAttribute|replace|split|join|includes|startsWith|endsWith|match|test|trim|toUpperCase|toLowerCase|encodeURIComponent|decodeURIComponent|Date|RegExp|String|Number|Boolean|Array|Object\.(?:keys|values|entries|assign)|localStorage\.[\w]+|sessionStorage\.[\w]+|router\.(?:push|replace|prefetch|back|forward|refresh)|redirect|notFound|permanentRedirect)$/i;

const STRICT_MESSAGE_CALL_RE = /(?:^|\.)(?:setError|setErr|set[A-Za-z]*Error|setNotice|setToast|setMessage|setMsg|setHint|setAnnouncement|set[A-Za-z]*Message|set[A-Za-z]*Notice|toast|toast\.(?:error|success|info|warning)|showToast|notify|announce|alert|confirm)$/;

function nearestCallContext(node, ancestors) {
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const a = ancestors[i];
    if (ts.isCallExpression(a)) {
      let callee = '';
      try { callee = a.expression.getText(currentSource); } catch {}
      return { call: a, callee };
    }
    if (ts.isFunctionLike(a) || ts.isJsxElement(a)) break;
  }
  return null;
}

function inNonVisibleJsxAttr(ancestors, sf) {
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const a = ancestors[i];
    if (ts.isJsxAttribute(a)) {
      return !VISIBLE_ATTRS.has(a.name.getText(sf));
    }
    if (ts.isJsxElement(a)) break;
  }
  return false;
}

function nearestJsxAttr(ancestors) {
  for (let i = ancestors.length - 1; i >= 0; i--) {
    if (ts.isJsxAttribute(ancestors[i])) return ancestors[i];
    if (ts.isJsxElement(ancestors[i])) return null;
  }
  return null;
}

function getArrayOwner(node, sf) {
  let cur = node;
  for (let i = 0; i < 8 && cur && cur.parent; i++) {
    if (ts.isArrayLiteralExpression(cur)) {
      const p = cur.parent;
      if (p && ts.isPropertyAssignment(p)) return p.name.getText(sf).replace(/^['"]|['"]$/g, '');
      if (p && ts.isVariableDeclaration(p)) return p.name.getText(sf);
      if (p && ts.isReturnStatement(p)) return '';
      return '';
    }
    cur = cur.parent;
  }
  return '';
}

function getParentPropName(node, sf) {
  let cur = node;
  for (let i = 0; i < 6 && cur && cur.parent; i++) {
    const p = cur.parent;
    if (ts.isPropertyAssignment(p)) {
      // Only when the string is part of the value, not the key.
      if (cur === p.name) return '';
      return p.name.getText(sf).replace(/^['"]|['"]$/g, '');
    }
    if (ts.isFunctionLike(p) || ts.isJsxElement(p)) return '';
    cur = p;
  }
  return '';
}

function isPropertyKey(node) {
  const p = node.parent;
  return !!p && (
    (ts.isPropertyAssignment(p) && p.name === node) ||
    (ts.isMethodDeclaration(p) && p.name === node) ||
    (ts.isPropertySignature(p) && p.name === node) ||
    ts.isImportDeclaration(p) ||
    ts.isExportDeclaration(p)
  );
}

function isLikelyStyleString(s, ancestors) {
  if (/^(?:var\(--|rgba?\(|hsla?\()/.test(s)) return true;
  if (/^(?:none|inherit|initial|unset|auto|solid|relative|absolute|fixed|sticky|flex|grid|block|inline|inline-flex|inline-block|hidden|center|left|right|top|bottom|middle|row|column|wrap|nowrap|pointer|default|transparent|currentColor)$/.test(s)) return true;
  if (/^[0-9.]+(?:px|rem|em|vh|vw|%|ms|s)?(?:\s+[0-9.]+(?:px|rem|em|vh|vw|%))*(?:\s+[0-9.]+(?:px|rem|em|vh|vw|%))?$/.test(s)) return true;
  if (/\b(?:px|rem|em|rgba?\(|var\(--|cubic-bezier\(|linear-gradient\(|calc\()/.test(s) && wordCount(s) < 8) return true;
  return false;
}

function considerGenericString(node, ancestors, sf) {
  let raw;
  if (ts.isTemplateExpression(node)) raw = templateOutline(node);
  else raw = node.text;
  const english = normalize(raw);
  if (!english || !hasLetters(english) || english === 'use client' || english === 'use server') return;

  const p = node.parent;
  if (isPropertyKey(node)) return;

  // Event names, locale codes and date skeletons are emitted in various
  // contexts; screen them before the broader context tests.
  if (
    /^[a-z0-9]+(?:[:-][a-z0-9]+)+$/.test(english) ||
    /^[a-z]{2,3}(?:[-_][A-Z]{2})?$/.test(english) ||
    /^\d{4}-\d{2}-\d{2}(?:T|\s|$)/.test(english) ||
    /\{?[A-Za-z_.]+\}?T\d{2}:\d{2}:\d{2}Z?/.test(english)
  ) return;

  // Static text left after template expressions. If that is just a path,
  // filename, query-string fragment or API route, the template is plumbing.
  const staticOnly = english.replace(/\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g, '').trim();
  if (
    /(?:API_URL|process\.env|localhost|trycloudflare\.com|^https?:|^\/|\/[a-z0-9_-]+\/[a-z0-9_/-]+)/i.test(english) ||
    /\.(?:pdf|jpe?g|png|webp|svg|csv|json|js|tsx?|css)\b/i.test(staticOnly) ||
    /^\{[^{}]+\}:[a-z]+$/i.test(english) ||
    /^[.{}[\]#a-z0-9_-]+(?:\s*[,>+~]\s*[.{}[\]a-z0-9_="'-]+)+$/i.test(english) ||
    /:not\(|\[disabled\]|\[href\]|\[tabindex/.test(english)
  ) return;

  // Never turn JSX prop/style values into generic copy; visible JSX props
  // were already collected by collectAttrStrings.
  if (inNonVisibleJsxAttr(ancestors, sf)) return;
  if (nearestJsxAttr(ancestors)) return;

  // Comments are not AST nodes. Skip obvious code / CSS / selectors.
  if (/^[#.]?[A-Za-z][\w-]*(?:\s*[,{][\s\S]*)?$/.test(english) && /[{}]/.test(english)) return;
  if (/[{};]/.test(english) && /(?:^|\s)(?:\.?[a-z-]+\s*\{|@media|@keyframes|var\(--)/i.test(english)) return;
  if (/(?:function\s*\(|=>|\b(?:document|window)\.\w+|localStorage|sessionStorage)/.test(english)) return;
  if (isLikelyStyleString(english, ancestors)) return;
  if (/^(?:aria-|data-|on[A-Z]|role$|type$|inputMode$|autoComplete$)/.test(english)) return;
  if (/mime|application\/|text\/|image\/|multipart\//i.test(english)) return;
  if (/^[\w.+-]+\.(?:tsx?|jsx?|css|json|png|jpe?g|webp|svg|woff2?)$/i.test(english)) return;

  const parentProp = getParentPropName(node, sf);
  if (parentProp && STYLE_KEYS.has(parentProp)) return;
  if (parentProp && ['aliases', 'value', 'slug', 'code', 'id', 'key', 'type', 'kind', 'method', 'event', 'source', 'href', 'src', 'path', 'url', 'locale', 'timeZone', 'd', 'points', 'paths', 'bulletPath', 'pages', 'optionId', 'download', 'CSV_URL', 'mapsUrl', 'metric', 'scope', 'idBase', 'icon', 'itemId', 'htmlFor', 'tabIndex'].includes(parentProp)) return;

  const keyPathNow = getKeyPath(node, sf);
  if (/(?:^| → )(?:d|points|paths|bulletPath|pages|optionId|download|CSV_URL|mapsUrl|metric|scope|idBase|icon|itemId|__typename|sourceId|sourceKey)$/.test(keyPathNow)) return;

  const callCtx = nearestCallContext(node, ancestors);
  if (callCtx) {
    const callee = callCtx.callee;
    const base = callee.split('.').pop() || callee;
    if (TECHNICAL_CALL_RE.test(callee) || ['log', 'warn', 'error', 'info', 'debug'].includes(base) && /(?:console|logger)/i.test(callee)) return;
    if (/^(?:console|logger)$/.test(callee.split('.')[0])) return;
    if (/^(?:track|analytics)/i.test(base)) return;
    if (/^(?:track|trackEvent|capture|identify|page)$/i.test(base)) return;
    if (['trackInstall', 'trackEvent', 'track'].includes(base)) return;
    if (/^(?:encodeURIComponent|decodeURIComponent|btoa|atob|escape|unescape)$/.test(base)) return;
    if (/^(?:JSON\.stringify|JSON\.parse)$/.test(callee)) return;
    // post-vocab's e(value, label, aliases, group): only the visible label
    // (argument 1) and group heading (argument 3) are display copy.
    if (callee === 'e' && callCtx.call.arguments.length) {
      const arg = callCtx.call.arguments.find((a) => a === node || isDescendant(a, node));
      const idx = arg ? callCtx.call.arguments.indexOf(arg) : -1;
      if (idx === 0 || idx === 2) return;
    }
  }

  const isAllowedProp = parentProp && PROP_COPY_KEYS.has(parentProp);
  const isMessageCall = callCtx && STRICT_MESSAGE_CALL_RE.test(callCtx.callee);
  const isAlertCall = callCtx && /(?:^|\.)(?:alert|confirm)$/.test(callCtx.callee);
  const arrOwner = getArrayOwner(node, sf);
  if (arrOwner === 'aliases') return;
  const uiArrayRe = /(?:LABEL|OPTION|TITLE|TEXT|MESSAGE|COPY|TIP|HINT|STEP|REASON|ERROR|WARN|PROVINCE|COUNTR|CONDITION|GRADE|MODE|STATUS|KIND|FILTER|SORT|FEATURE|BULLET|FAQ|CHECKLIST|RULE)/i;
  const isUiArray = arrOwner && uiArrayRe.test(arrOwner);

  if (!isLikelyNaturalLanguage(english) && !isAllowedProp && !isMessageCall && !isAlertCall && !isUiArray) return;

  // Styling/class strings that slipped past prop filtering.
  if (/^[a-z0-9[\]:_-]+(?:\s+[a-z0-9[\]:_./%-]+)+$/.test(english) && /\b(?:flex|grid|block|inline|rounded|border|bg-|text-|px-|py-|mt-|mb-|w-|h-|gap-|items-|justify-|relative|absolute|hidden|font-|leading-|tracking-)\b/.test(english)) return;

  // Pick the display role / context.
  let role = 'text';
  if (isMessageCall) role = 'user-facing message / feedback';
  else if (isAlertCall) role = 'browser alert / confirm message';
  else if (parentProp === 'label') role = 'label';
  else if (parentProp === 'title') role = 'title';
  else if (parentProp === 'description') role = 'description';
  else if (parentProp === 'hint') role = 'hint';
  else if (parentProp === 'placeholder') role = 'placeholder';
  else if (parentProp === 'ariaLabel' || parentProp === 'aria-label') role = 'accessible label';
  else if (parentProp === 'body') role = 'body copy';
  else if (parentProp === 'message' || parentProp === 'msg' || parentProp === 'error') role = 'message';
  else if (parentProp === 'reason') role = 'reason';
  else if (parentProp === 'blurb') role = 'summary blurb';
  else if (parentProp === 'tagline') role = 'tagline';
  else if (parentProp === 'headline') role = 'headline';
  else if (parentProp === 'subject') role = 'email subject';
  else if (parentProp === 'preheader') role = 'email preheader';
  if (arrOwner) role = `array item (${arrOwner})`;
  else if (role === 'text' && parentProp) role = `${parentProp} value`;
  if (role === 'text' && callCtx) {
    if (callCtx.callee === 'e') role = 'community suggestion label / group';
    else role = 'message / generated text';
  }

  const fn = nearestFunctionContext(ancestors, sf);
  const keyPath = getKeyPath(node, sf);
  const call = callCtx?.callee ? oneLine(callCtx.callee).slice(0, 90) : '';
  const contextBits = [];
  if (keyPath) contextBits.push(`property path: ${keyPath}`);
  if (call) contextBits.push(`call/expression: ${call}()`);
  if (fn) contextBits.push(`function/component: ${fn}`);
  if (arrOwner) contextBits.push(`array/collection: ${arrOwner}`);
  const condition = getConditionContext(ancestors, sf) || getNearestStatementCondition(ancestors, sf, node);
  addRecord({
    english,
    node,
    role,
    component: fn,
    context: contextBits.join('; '),
    condition,
    flags: flagsFor(english, role, ''),
    confidence: isAllowedProp || isMessageCall || isAlertCall || isUiArray ? 'high' : 'medium',
  });
}

/* ───────────────────────────── traverse a source file ──────────────────── */

function processFile(file) {
  const src = fs.readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(
    file,
    src,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  currentFile = file;
  currentSource = sf;
  currentRel = posixRelative(file);

  function visit(node, ancestors) {
    if (ts.isJsxText(node)) {
      const raw = normalize(node.text);
      if (raw && hasLetters(raw) && !/^\s*$/.test(raw) && !isInsideRawElement(ancestors, sf)) {
        addVisibleString(raw, node, ancestors);
      }
      return;
    }

    if (ts.isJsxAttribute(node)) {
      const name = node.name.getText(sf);
      if (VISIBLE_ATTRS.has(name)) {
        if (node.initializer) markAllStringsInSubtree(node.initializer);
        collectAttrStrings(node, [...ancestors, node], sf);
      }
      // Visit children for nested JSX expression values (but do not generic
      // string-extract from non-visible attributes).
      ts.forEachChild(node, (c) => visit(c, [...ancestors, node]));
      return;
    }

    if (ts.isJsxExpression(node) && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))) {
      if (node.expression && !isInsideRawElement(ancestors, sf)) {
        markStringNodes(node.expression);
        collectValueStrings(node.expression, [...ancestors, node]);
      }
      // Still walk into the expression: it can contain nested JSX elements
      // with their own text and attributes.
      ts.forEachChild(node, (c) => visit(c, [...ancestors, node]));
      return;
    }

    if (
      (ts.isStringLiteral(node) ||
        ts.isNoSubstitutionTemplateLiteral(node) ||
        ts.isTemplateExpression(node)) &&
      !handled.has(node)
    ) {
      const newAnc = [...ancestors, node];
      if (ts.isTemplateExpression(node)) {
        markStringNodes(node);
        considerGenericString(node, ancestors, sf);
        return;
      }
      considerGenericString(node, ancestors, sf);
    }

    ts.forEachChild(node, (c) => visit(c, [...ancestors, node]));
  }
  visit(sf, []);
}

function isDescendant(root, node) {
  for (let cur = node; cur; cur = cur.parent) {
    if (cur === root) return true;
  }
  return false;
}

/* ───────────────────────────── backend/seed content ────────────────────── */

function unwrapTypeExpression(node) {
  let n = node;
  while (n && (ts.isAsExpression(n) || ts.isSatisfiesExpression?.(n))) n = n.expression;
  return n;
}

function findVarInitializer(sf, name) {
  for (const st of sf.statements) {
    if (!ts.isVariableStatement(st)) continue;
    for (const d of st.declarationList.declarations) {
      if (d.name.getText(sf) === name) return d.initializer;
    }
  }
  return null;
}

function objectProp(obj, key, sf) {
  if (!obj || !ts.isObjectLiteralExpression(obj)) return null;
  for (const p of obj.properties) {
    if (!ts.isPropertyAssignment(p)) continue;
    const name = p.name.getText(sf).replace(/^['"]|['"]$/g, '');
    if (name === key) return p.initializer;
  }
  return null;
}

function literalText(node) {
  if (!node) return null;
  node = unwrapExpression(node);
  if (!node) return null;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isTemplateExpression(node)) return templateOutline(node);
  return null;
}

function valueVariants(node, inheritedCondition = '', out = []) {
  if (!node) return out;
  node = unwrapExpression(node);
  if (!node) return out;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    out.push({ node, text: node.text, condition: inheritedCondition });
    return out;
  }
  if (ts.isTemplateExpression(node)) {
    out.push({ node, text: templateOutline(node), condition: inheritedCondition });
    return out;
  }
  if (ts.isConditionalExpression(node)) {
    const cond = oneLine(node.condition.getText(currentSource)).slice(0, 180);
    valueVariants(node.whenTrue, `${cond} → true branch`, out);
    valueVariants(node.whenFalse, `${cond} → false branch`, out);
    return out;
  }
  if (ts.isBinaryExpression(node)) {
    const op = node.operatorToken.kind;
    if (op === ts.SyntaxKind.PlusToken) {
      const flat = flattenPlus(node);
      if (hasLetters(flat.text) && flat.nodes.length) out.push({ node: flat.nodes[0], text: flat.text, condition: inheritedCondition });
      return out;
    }
    if (op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken) {
      valueVariants(node.left, inheritedCondition, out);
      valueVariants(node.right, inheritedCondition, out);
    } else if (op === ts.SyntaxKind.AmpersandAmpersandToken) {
      valueVariants(node.right, inheritedCondition, out);
    }
  }
  return out;
}

function propertyIsFalse(obj, key, sf) {
  if (!obj || !ts.isObjectLiteralExpression(obj)) return false;
  const p = objectProp(obj, key, sf);
  if (!p) return false;
  return unwrapExpression(p).kind === ts.SyntaxKind.FalseKeyword;
}

function setCurrent(sf, file) {
  const prev = { currentFile, currentSource, currentRel };
  currentSource = sf;
  currentRel = posixRelative(file);
  currentFile = file;
  return prev;
}

function restoreCurrent(prev) {
  currentFile = prev.currentFile;
  currentSource = prev.currentSource;
  currentRel = prev.currentRel;
}

function extractHelpCentre() {
  const file = path.join(ROOT, 'backend', 'prisma', 'seed-data', 'help-centre.ts');
  if (!fs.existsSync(file)) return 0;
  const src = fs.readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const prev = setCurrent(sf, file);
  const arr = findVarInitializer(sf, 'HELP_CENTRE_ENTRIES');
  let added = 0;
  if (arr && ts.isArrayLiteralExpression(arr)) {
    for (const el of arr.elements) {
      if (!ts.isObjectLiteralExpression(el)) continue;
      const key = literalText(objectProp(el, 'sourceKey', sf)) || 'help-entry';
      const titleNode = objectProp(el, 'title', sf);
      const qNode = objectProp(el, 'question', sf);
      const ansNode = objectProp(el, 'answer', sf);
      const title = literalText(titleNode) || '';
      const question = literalText(qNode) || '';
      for (const [name, node, titleText] of [
        ['title', titleNode, 'Help Centre entry title'],
        ['question', qNode, 'Help Centre question (the user-facing wording of the question)'],
        ['answer', ansNode, 'Help Centre answer (rich text; keep markdown links and inline formatting intact)'],
      ]) {
        if (!node) continue;
        const text = literalText(node);
        if (!text) continue;
        let context;
        if (name === 'answer') {
          context = `Help Centre entry “${key}” — answer. Question it answers: “${question || title}”.`;
        } else if (name === 'question') {
          context = `Help Centre entry “${key}” — question shown above the answer. Title: “${title}”.`;
        } else {
          context = `Help Centre entry “${key}” — article title.`;
        }
        const ok = addRecord({
          english: text,
          node,
          role: titleText,
          screen: 'Help Centre (on-site help content)',
          component: key,
          context,
          condition: '',
          flags: flagsFor(text, titleText, context),
          confidence: 'high',
          part: 'help-centre',
        });
        if (ok) added++;
      }
    }
  }
  restoreCurrent(prev);
  return added;
}

function extractCategoryTree() {
  const file = path.join(ROOT, 'backend', 'prisma', 'category-tree.ts');
  if (!fs.existsSync(file)) return 0;
  const src = fs.readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const prev = setCurrent(sf, file);
  const screen = 'Website category picker and category navigation';
  let added = 0;
  const parentNameBySlug = new Map();
  const activeParent = new Map();
  const parents = findVarInitializer(sf, 'categories');
  if (parents && ts.isArrayLiteralExpression(parents)) {
    for (const el of parents.elements) {
      if (!ts.isObjectLiteralExpression(el)) continue;
      const name = literalText(objectProp(el, 'name', sf));
      const slug = literalText(objectProp(el, 'slug', sf));
      if (!name || !slug) continue;
      const active = !propertyIsFalse(el, 'isActive', sf);
      parentNameBySlug.set(slug, name);
      activeParent.set(slug, active);
      if (!active) continue;
      const ok = addRecord({
        english: name,
        node: objectProp(el, 'name', sf),
        role: 'top-level category name',
        screen,
        component: 'category-tree.ts / categories',
        context: `Top-level category in the storefront taxonomy (slug “${slug}”).`,
        flags: flagsFor(name, 'top-level category name', `category slug ${slug}`),
        confidence: 'high',
        part: 'catalogue',
      });
      if (ok) added++;
    }
  }
  const subs = findVarInitializer(sf, 'subCategories');
  if (subs && ts.isObjectLiteralExpression(subs)) {
    for (const prop of subs.properties) {
      if (!ts.isPropertyAssignment(prop)) continue;
      const parentSlug = prop.name.getText(sf).replace(/^['"]|['"]$/g, '');
      if (!activeParent.get(parentSlug)) continue;
      const parentName = parentNameBySlug.get(parentSlug) || parentSlug;
      if (!ts.isArrayLiteralExpression(prop.initializer)) continue;
      for (const el of prop.initializer.elements) {
        if (!ts.isObjectLiteralExpression(el)) continue;
        if (propertyIsFalse(el, 'isActive', sf)) continue;
        const name = literalText(objectProp(el, 'name', sf));
        if (!name) continue;
        const ownSlug = literalText(objectProp(el, 'slug', sf));
        const fullSlug = `${parentSlug}--${ownSlug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
        const ok = addRecord({
          english: name,
          node: objectProp(el, 'name', sf),
          role: 'subcategory name',
          screen,
          component: 'category-tree.ts / subCategories',
          context: `Subcategory under the top-level category “${parentName}” (parent slug “${parentSlug}”, category slug “${fullSlug}”).`,
          flags: flagsFor(name, 'subcategory name', `${parentName} ${fullSlug}`),
          confidence: 'high',
          part: 'catalogue',
        });
        if (ok) added++;
      }
    }
  }
  restoreCurrent(prev);
  return added;
}

function extractPostVocab() {
  const file = path.join(FRONTEND, 'lib', 'post-vocab.ts');
  if (!fs.existsSync(file)) return 0;
  const src = fs.readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const prev = setCurrent(sf, file);
  let added = 0;
  const seenGroups = new Set();
  const screen = 'Community post composer — type-ahead suggestion labels';
  function arrayOwner(arg) {
    for (let cur = arg; cur; cur = cur.parent) {
      if (ts.isArrayLiteralExpression(cur)) {
        const p = cur.parent;
        if (p && ts.isPropertyAssignment(p)) return p.name.getText(sf).replace(/^['"]|['"]$/g, '');
        if (p && ts.isVariableDeclaration(p)) return p.name.getText(sf);
        return '(anonymous array)';
      }
      if (ts.isObjectLiteralExpression(cur)) break;
    }
    return '';
  }
  function visit(n) {
    if (ts.isCallExpression(n) && n.expression.getText(sf) === 'e') {
      const args = n.arguments;
      const owner = arrayOwner(n) || 'post-vocab';
      const groupNode = args[3] && (ts.isStringLiteral(args[3]) || ts.isNoSubstitutionTemplateLiteral(args[3])) ? args[3] : null;
      const group = groupNode ? groupNode.text : '';
      let labelNode = null;
      let implicit = false;
      if (args[1] && (ts.isStringLiteral(args[1]) || ts.isNoSubstitutionTemplateLiteral(args[1]))) {
        labelNode = args[1];
      } else if (args[0] && (ts.isStringLiteral(args[0]) || ts.isNoSubstitutionTemplateLiteral(args[0]))) {
        labelNode = args[0];
        implicit = true;
      }
      if (labelNode) {
        const label = labelNode.text;
        const isGroupLabel = groupNode && labelNode === groupNode ? false : false;
        const ok = addRecord({
          english: label,
          node: labelNode,
          role: 'community suggestion label',
          screen,
          component: 'post-vocab.ts e()',
          context:
            `Vocabulary “${owner}”${group ? `, group “${group}”` : ''}. Shown in the community composer's type-ahead picker.` +
            (implicit ? ' The string is both the stored slug and the only label supplied (no separate display label).' : ''),
          flags: [
            ...flagsFor(label, 'community suggestion label', `${owner} ${group}`),
            ...(implicit ? ['slug used as display label — needs a proper Afrikaans display label'] : []),
          ],
          confidence: 'high',
          part: 'community-vocab',
        });
        if (ok) added++;
      }
      if (groupNode) {
        const gkey = `${owner}|${group}`;
        if (!seenGroups.has(gkey)) {
          seenGroups.add(gkey);
          const ok = addRecord({
            english: group,
            node: groupNode,
            role: 'community suggestion group heading',
            screen,
            component: 'post-vocab.ts e()',
            context: `Group heading in the community composer's suggestion picker. Vocabulary “${owner}”.`,
            flags: flagsFor(group, 'community suggestion group heading', owner),
            confidence: 'high',
            part: 'community-vocab',
          });
          if (ok) added++;
        }
      }
    }
    ts.forEachChild(n, visit);
  }
  visit(sf);
  restoreCurrent(prev);
  return added;
}

function serverSurface(rel) {
  return `Server API — ${rel.replace(/^backend\/src\//, '').replace(/\.ts$/, '')}`;
}

function classOrFunctionContext(ancestors, sf) {
  const bits = [];
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const a = ancestors[i];
    if (ts.isMethodDeclaration(a) && a.name) bits.unshift(a.name.getText(sf));
    else if (ts.isFunctionDeclaration(a) && a.name) bits.unshift(a.name.getText(sf));
    else if (ts.isClassDeclaration(a) && a.name) bits.unshift(a.name.getText(sf));
  }
  return bits.slice(-3).join('.');
}

function extractServerMessages() {
  const backendSrc = path.join(ROOT, 'backend', 'src');
  const files = walkFiles(
    backendSrc,
    (p) => {
      if (!/\.ts$/.test(p) || /\.(spec|test)\.ts$/.test(p)) return false;
      const rel = path.relative(backendSrc, p).split(path.sep).join('/');
      if (/(?:^|\/)(admin|dev|scripts)(?:\/|-|\.|$)/i.test(rel)) return false;
      if (/(?:^|\/)([^/]*admin[^/]*|[^/]*payout-test[^/]*|[^/]*\.test\.[^/]*)$/i.test(rel)) return false;
      return true;
    },
  );
  let added = 0;
  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const prev = setCurrent(sf, file);
    const rel = posixRelative(file);
    const screen = serverSurface(rel);
    const coveredNodes = new WeakSet();

    const pickMessage = (call) => {
      if (!call.arguments || !call.arguments.length) return { node: null, text: null };
      const a0 = unwrapExpression(call.arguments[0]);
      let text = literalText(a0);
      if (text) return { node: a0, text };
      if (a0 && ts.isObjectLiteralExpression(a0)) {
        const m = objectProp(a0, 'message', sf);
        const t = literalText(m);
        if (t) return { node: m, text: t };
      }
      return { node: null, text: null };
    };

    function visit(node, ancestors) {
      if (ts.isNewExpression(node)) {
        const callee = node.expression.getText(sf);
        if (/(?:Exception|Error)$/.test(callee) && /Exception$/.test(callee)) {
          const { node: msgNode, text } = pickMessage(node);
          if (text && msgNode) {
            coveredNodes.add(msgNode);
            const cond = getEnclosingTernaryFor(msgNode, sf) || getNearestStatementCondition(ancestors, sf, msgNode);
            const context = classOrFunctionContext(ancestors, sf);
            const ok = addRecord({
              english: text,
              node: msgNode,
              role: 'API error message (returned to the website when this request fails)',
              screen,
              component: context,
              context: `Thrown as ${callee} from ${context || rel}.`,
              condition: cond,
              flags: flagsFor(text, 'API error message', ''),
              confidence: 'medium',
              part: 'server-errors',
            });
            if (ok) added++;
          }
        }
      }
      if (
        ts.isPropertyAssignment(node) &&
        ['message', 'error', 'reason', 'hint'].includes(node.name.getText(sf).replace(/^['"]|['"]$/g, ''))
      ) {
        const key = node.name.getText(sf).replace(/^['"]|['"]$/g, '');
        const variants = valueVariants(node.initializer);
        for (const variant of variants) {
          if (!variant.text || coveredNodes.has(variant.node)) continue;
          const ok = addRecord({
            english: variant.text,
            node: variant.node,
            role: `server-visible message (${key} property)`,
            screen,
            component: classOrFunctionContext(ancestors, sf),
            context: `Server-side “${key}” string in ${rel}. May be returned by the API or used in a customer message.`,
            condition: variant.condition || '',
            flags: flagsFor(variant.text, 'server message', ''),
            confidence: 'medium',
            part: 'server-errors',
          });
          if (ok) added++;
        }
      }
      ts.forEachChild(node, (c) => visit(c, [...ancestors, node]));
    }
    visit(sf, []);
    restoreCurrent(prev);
  }
  return added;
}

function extractInAppNotifications() {
  // The notification bell and /notifications page render rows persisted by
  // NotificationsService.persist / persistByEmail. Their title/body fields are
  // website copy even though they live in the backend.
  const backendSrc = path.join(ROOT, 'backend', 'src');
  const files = walkFiles(
    backendSrc,
    (p) => /\.ts$/.test(p) && !/\.(spec|test)\.ts$/.test(p) && !p.includes(`${path.sep}admin${path.sep}`),
  );
  let added = 0;
  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    if (!src.includes('.persist(') && !src.includes('.persistByEmail(')) continue;
    const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const prev = setCurrent(sf, file);
    const rel = posixRelative(file);
    function visit(node, ancestors) {
      if (ts.isCallExpression(node)) {
        const callee = node.expression.getText(sf);
        const isPersist = /(?:^|\.)persist$/.test(callee);
        const isPersistByEmail = /(?:^|\.)persistByEmail$/.test(callee);
        if (isPersist || isPersistByEmail) {
          const optArg = isPersistByEmail ? node.arguments[1] : node.arguments[0];
          const obj = optArg ? unwrapExpression(optArg) : null;
          if (obj && ts.isObjectLiteralExpression(obj)) {
            const category = literalText(objectProp(obj, 'category', sf)) || '';
            const type = literalText(objectProp(obj, 'type', sf)) || '';
            const method = classOrFunctionContext(ancestors, sf) || rel;
            for (const key of ['title', 'body']) {
              const valNode = objectProp(obj, key, sf);
              for (const variant of valueVariants(valNode)) {
                const text = variant.text;
                if (!text || !variant.node) continue;
                const ok = addRecord({
                  english: text,
                  node: variant.node,
                  role: `in-app notification ${key} (notification bell / notifications page)`,
                  screen: 'In-app notifications (bell and /notifications)',
                  component: method,
                  context: `Persisted by ${callee}()${category ? `; category ${category}` : ''}${type ? `; type ${type}` : ''}. Shown in the member's notification inbox.`,
                  condition: variant.condition || getEnclosingTernaryFor(variant.node, sf) || '',
                  flags: flagsFor(text, `in-app notification ${key}`, ''),
                  confidence: 'high',
                  part: 'in-app-notifications',
                });
                if (ok) added++;
              }
            }
          }
        }
      }
      ts.forEachChild(node, (c) => visit(c, [...ancestors, node]));
    }
    visit(sf, []);
    restoreCurrent(prev);
  }
  return added;
}

/* ───────────────────────────── grouping and rendering ───────────────────── */

const PART_DEFS = [
  {
    key: 'website-ui',
    prefix: 'WEB',
    title: 'PART 1 — CUSTOMER-FACING WEBSITE INTERFACE',
    blurb:
      'Copy in pages, forms, dialogs, navigation, shared components and frontend helper modules. ' +
      'This includes visible text, accessible names, placeholders, tooltips, alt text, page metadata and client-side feedback.',
  },
  {
    key: 'server-errors',
    prefix: 'SRV',
    title: 'PART 2 — SERVER MESSAGES THAT CAN SURFACE ON THE WEBSITE',
    blurb:
      'Strings thrown by API exception classes, validation rules and message-like response properties. ' +
      'Natural-language messages are normally what the website shows when an action fails. ' +
      'Some entries are defensive or developer-facing: verify that the message is actually shown before spending translation time on it.',
  },
  {
    key: 'in-app-notifications',
    prefix: 'NOTIF',
    title: 'PART 3 — IN-APP NOTIFICATION TITLES AND BODIES',
    blurb:
      'Notification rows persisted by the backend and rendered in the website’s notification bell and /notifications page.',
  },
  {
    key: 'help-centre',
    prefix: 'HELP',
    title: 'PART 4 — HELP CENTRE ARTICLES (ON-SITE CONTENT)',
    blurb:
      'Seeded Help Centre titles, questions and answers. Answers may contain Markdown links; keep link targets and syntax intact.',
  },
  {
    key: 'catalogue',
    prefix: 'CAT',
    title: 'PART 5 — CATEGORY NAMES (ON-SITE CONTENT)',
    blurb:
      'Active top-level categories and subcategories from the canonical category tree. These names are used by the shop navigation, category picker and filters.',
  },
  {
    key: 'community-vocab',
    prefix: 'VOC',
    title: 'PART 6 — COMMUNITY POST SUGGESTION LABELS',
    blurb:
      'Labels and group headings shown in the community post composer’s type-ahead pickers. ' +
      'Some entries currently use the stored value slug as their display label; those are flagged because they need a proper Afrikaans display label, not merely a literal translation.',
  },
];

const PART_INDEX = new Map(PART_DEFS.map((p, i) => [p.key, i]));

function groupRecords(raw) {
  const map = new Map();
  for (const r of raw) {
    const sig = [
      r.part, r.file, r.english, r.role, r.screen, r.component,
      r.context, r.condition, r.confidence,
    ].join('\u241f');
    if (!map.has(sig)) map.set(sig, { ...r, lines: [] });
    const g = map.get(sig);
    if (!g.lines.includes(r.line)) g.lines.push(r.line);
  }
  return [...map.values()].map((g) => ({ ...g, lines: g.lines.sort((a, b) => a - b) }));
}

function finalConfidenceNote(g) {
  if (g.confidence === 'medium') {
    return 'inferred from code — confirm this string is actually shown to customers before translating';
  }
  return 'direct source copy';
}

function gitInfo() {
  try {
    const cp = require('child_process');
    const head = cp.execFileSync('git', ['-C', ROOT, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
    const branch = cp.execFileSync('git', ['-C', ROOT, 'branch', '--show-current'], { encoding: 'utf8' }).trim();
    return { head, branch };
  } catch {
    return { head: '', branch: '' };
  }
}

function renderInventory(groups) {
  const ordered = [...groups].sort((a, b) => {
    const pa = PART_INDEX.get(a.part) ?? 99;
    const pb = PART_INDEX.get(b.part) ?? 99;
    if (pa !== pb) return pa - pb;
    const fa = a.file.localeCompare(b.file);
    if (fa !== 0) return fa;
    if (a.lines[0] !== b.lines[0]) return a.lines[0] - b.lines[0];
    if (a.english !== b.english) return a.english.localeCompare(b.english);
    return a.role.localeCompare(b.role);
  });

  const byPart = {};
  const byConfidence = {};
  for (const g of ordered) {
    byPart[g.part] = (byPart[g.part] || 0) + 1;
    byConfidence[g.confidence] = (byConfidence[g.confidence] || 0) + 1;
  }

  // Number in final display order. IDs belong to this export only; they are
  // not production i18n keys (the site has no i18n key system yet).
  const counters = {};
  for (const g of ordered) {
    const def = PART_DEFS.find((p) => p.key === g.part) || { prefix: 'COPY' };
    counters[def.prefix] = (counters[def.prefix] || 0) + 1;
    g.id = `${def.prefix}-${String(counters[def.prefix]).padStart(5, '0')}`;
  }

  const out = [];
  const rule = (ch = '=') => ch.repeat(88);
  const git = gitInfo();
  const now = new Date().toISOString().slice(0, 10);

  out.push(rule('='));
  out.push('ALL OUTDOOR — WEBSITE TRANSLATION SOURCE COPY (ENGLISH) WITH CONTEXT');
  out.push(rule('='));
  out.push(`Generated: ${now}`);
  out.push(`Source: repository root of this checkout${git.branch ? `, branch ${git.branch}` : ''}${git.head ? `, HEAD ${git.head}` : ''} (working tree)`);
  out.push('');
  out.push('WHAT THIS FILE IS');
  out.push('  A plain-text inventory of platform-owned English copy that the customer-facing');
  out.push('  ALL Outdoor website shows, with enough source and UI context for an Afrikaans');
  out.push('  translator or translation agent to choose the correct wording.');
  out.push('  It is not an i18n catalogue: the site has no message keys yet. The IDs below');
  out.push('  are stable for this export only. Each SOURCE line points back to the exact');
  out.push('  source location(s) for the string.');
  out.push('  Identical occurrences with the same file, text, role, area and context are');
  out.push('  grouped into one record; SOURCE lists every matching line. The same English');
  out.push('  text in another file or context is a separate record.');
  out.push('');
  out.push('SCOPE — INCLUDED');
  out.push('  • Public and signed-in customer pages (all non-admin app routes).');
  out.push('  • Shared customer-facing components, navigation, dialogs, forms, errors,');
  out.push('    status labels, empty states, onboarding, install/PWA prompts, scanner UI.');
  out.push('  • Visible text and user-facing attributes: button/link text, headings,');
  out.push('    labels, hints, placeholders, tooltips, alt text, ARIA names, page titles');
  out.push('    and descriptions.');
  out.push('  • Customer-facing server error and validation messages that can be displayed');
  out.push('    by the website (see Part 2).');
  out.push('  • In-app notification titles/bodies shown in the notification inbox (Part 3).');
  out.push('  • On-site Help Centre content and active category names (Parts 4–5).');
  out.push('  • Community post suggestion labels and group headings (Part 6).');
  out.push('');
  out.push('SCOPE — EXCLUDED');
  out.push('  • Customer-authored wording: listing titles/descriptions, messages, reviews,');
  out.push('    comments, usernames, bios, uploaded documents and other member content.');
  out.push('  • Legal documents and policies: frontend/app/(legal)/**, the members-only');
  out.push('    Regulated Items Annex, and policy body text. (Consent/workflow copy that');
  out.push('    appears inside a normal flow remains in scope and needs reviewer sign-off.)');
  out.push('  • Admin and operator-only screens and API messages.');
  out.push('  • Outbound email, SMS and push-notification templates — separate channel.');
  out.push('  • AI prompts, OCR/model instructions, internal logs, telemetry, test fixtures.');
  out.push('  • Third-party hosted pages and vendor widgets.');
  out.push('  • Technical proper names such as cartridge designations (CIP list) and');
  out.push('    category/attribute short codes. Brand names stay as brand names.');
  out.push('');
  out.push('HOW TO READ EACH RECORD');
  out.push('  ID          Export-local identifier (WEB = UI, SRV = server message,');
  out.push('              NOTIF = in-app notification, HELP = Help Centre, CAT = category,');
  out.push('              VOC = community vocabulary).');
  out.push('  EN          The exact English source text, flattened to one line. Tokens in');
  out.push('              {braces} are code interpolations from the source. Do not translate');
  out.push('              a token name or change its punctuation; keep all tokens.');
  out.push('  SCREEN      Page/area, derived from the route or component path, plus the');
  out.push('              feature name where one is known.');
  out.push('  ROLE        UI element or place the text is used, e.g. button label,');
  out.push('              paragraph, input placeholder, aria-label, API error message.');
  out.push('  COMPONENT   Nearest React component, named helper function, or server');
  out.push('              class.method from which the copy is rendered.');
  out.push('  CONTEXT     Nearby visible text, the owner element, property path, call');
  out.push('              expression, or other source-level context. Where this is empty,');
  out.push('              use SCREEN + ROLE + the source line.');
  out.push('  STATE       Branch/condition under which this variant is chosen (JSX');
  out.push('              ternary or if/else condition in the source; ternary branches are');
  out.push('              marked true branch / false branch). Not runtime state.');
  out.push('  SOURCE      Repo-relative file path and source line number(s).');
  out.push('  NOTES       Term-watch hints (keyword matches, not translation decisions),');
  out.push('              special handling notes, and confidence.');
  out.push('  CONFIDENCE  "direct source copy" = read directly from JSX/displays or a');
  out.push('              dedicated copy constant. "inferred from code" = a natural-language');
  out.push('              string found in code that may be rendered; verify placement first.');
  out.push('');
  out.push('BEFORE YOU TRANSLATE');
  out.push('  Do not translate this file word-for-word from a generic dictionary. Agree a');
  out.push('  glossary first for these high-risk term groups (they are flagged in NOTES):');
  out.push('    • Dealer Stock / dealer transfer / private arrangement / handover / dispatch;');
  out.push('    • offer / counter offer / bid / auto bid / lead / outbid / reserve price;');
  out.push('    • listing / list for FREE;');
  out.push('    • Motivation / licence holder / competency certificate / serial number;');
  out.push('    • firearm taxonomy (stock, barrel, action, rimfire, brass cases, loads);');
  out.push('    • condition grades (New, Like New, Good, Fair, Poor);');
  out.push('    • Buyer protection / guarantee wording;');
  out.push('    • cart/basket, checkout, Sign in/Sign out, Book a courier, Feature in feed.');
  out.push('');
  out.push('  Terms in braces, Markdown links and HTML tags must remain intact. Several');
  out.push('  English plural strings are assembled in JavaScript (for example by adding');
  out.push('  an English “s”); these need Afrikaans plural messages, not a translated');
  out.push('  suffix. They are flagged "plural assembled in code".');
  out.push('');
  out.push('  Nine settings-page strings contained mojibake punctuation in the source');
  out.push('  (three-character sequences in place of real punctuation). They are repaired to');
  out.push('  real punctuation in this inventory');
  out.push('  and flagged in NOTES so the source can be fixed separately.');
  out.push('');
  out.push('  The source uses more than one English name for some features (Document');
  out.push('  Centre / Licence Centre / Paper Work Vault; Motivation Writer / Motivation');
  out.push('  Creator; The Bench / Reloading Tool; cart / basket). Those need one agreed');
  out.push('  Afrikaans naming decision before batch translation.');
  out.push('');
  out.push(`COUNTS — ${ordered.length} grouped copy entries (${records.length} source occurrences)`);
  for (const p of PART_DEFS) {
    const n = byPart[p.key] || 0;
    if (n) out.push(`  ${p.title}: ${n}`);
  }
  out.push(`  CONFIDENCE: direct source copy ${byConfidence.high || 0}; inferred from code ${byConfidence.medium || 0}`);
  out.push('');

  let currentPart = null;
  let currentFile = null;
  for (const g of ordered) {
    if (g.part !== currentPart) {
      currentPart = g.part;
      currentFile = null;
      const def = PART_DEFS.find((p) => p.key === g.part) || { title: g.part, blurb: '' };
      out.push('');
      out.push('');
      out.push(rule('='));
      out.push(def.title);
      out.push(rule('='));
      out.push(def.blurb);
      out.push(`Entries in this part: ${byPart[g.part] || 0}`);
      out.push('');
    }
    if (g.file !== currentFile) {
      currentFile = g.file;
      out.push('');
      out.push(rule('-'));
      out.push(`FILE: ${g.file}`);
      out.push(rule('-'));
    }
    out.push('');
    out.push(`[${g.id}]`);
    out.push(`EN: ${g.english}`);
    out.push(`SCREEN: ${g.screen}`);
    out.push(`ROLE: ${g.role}`);
    if (g.component) out.push(`COMPONENT: ${g.component}`);
    if (g.context) out.push(`CONTEXT: ${g.context}`);
    if (g.condition) out.push(`STATE: ${g.condition}`);
    out.push(`SOURCE: ${g.file}:${g.lines.join(', ')}`);
    const notes = [...new Set(g.flags || [])];
    if (/\?\s*['"]s['"]\s*:\s*['"]['"]|['"]['"]\s*:\s*['"]s['"]|=== 1 \?/.test(g.english)) {
      notes.push('plural assembled in code — use a full Afrikaans plural message');
    }
    if (notes.length) out.push(`NOTES: ${notes.join(' | ')}`);
    out.push(`CONFIDENCE: ${finalConfidenceNote(g)}`);
  }
  out.push('');
  out.push(rule('='));
  out.push('END OF COPY INVENTORY');
  out.push(rule('='));
  out.push('');

  return { text: out.join('\n'), ordered, byPart, byConfidence };
}

/* ───────────────────────────── run ─────────────────────────────────────── */

if (require.main === module) {
  const files = [
    ...walkFiles(path.join(FRONTEND, 'app'), keepFrontendFile),
    ...walkFiles(path.join(FRONTEND, 'components'), keepFrontendFile),
    ...walkFiles(path.join(FRONTEND, 'lib'), keepFrontendFile),
  ];
  for (const file of files) processFile(file);
  const helpAdded = extractHelpCentre();
  const categoryAdded = extractCategoryTree();
  const vocabAdded = extractPostVocab();
  const serverAdded = extractServerMessages();
  const notifAdded = extractInAppNotifications();
  if (statsOnly) console.log({ helpAdded, categoryAdded, vocabAdded, serverAdded, notifAdded });

  const grouped = groupRecords(records);
  const rendered = renderInventory(grouped);

  if (jsonOut) {
    fs.writeFileSync(path.resolve(jsonOut), JSON.stringify({ raw: records, grouped: rendered.ordered }, null, 2));
    console.log(`Wrote ${records.length} raw / ${grouped.length} grouped records to ${jsonOut}`);
  }

  if (!statsOnly) {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, rendered.text, 'utf8');
    console.log(`Wrote ${outPath}`);
    console.log(JSON.stringify({ grouped: grouped.length, raw: records.length, byPart: rendered.byPart, byConfidence: rendered.byConfidence }, null, 2));
  }

  if (statsOnly) {
    const byPart = {};
    for (const r of records) byPart[r.part] = (byPart[r.part] || 0) + 1;
    const byRole = {};
    for (const r of records) byRole[r.role] = (byRole[r.role] || 0) + 1;
    console.log({ files: files.length, records: records.length, byPart, topRoles: Object.entries(byRole).sort((a,b)=>b[1]-a[1]).slice(0,35) });
    console.log('\nFIRST 80 RECORDS\n');
    for (const r of (filterRe ? records.filter((x) => filterRe.test(JSON.stringify(x))) : records).slice(0, 80)) {
      console.log(`[${r.file}:${r.line}] (${r.role}, ${r.confidence}) ${JSON.stringify(r.english).slice(0,220)}`);
      console.log(`  ctx: ${r.context}`);
      if (r.condition) console.log(`  cond: ${r.condition}`);
      if (r.flags.length) console.log(`  flags: ${r.flags.join(', ')}`);
    }
  }
}

module.exports = { records, processFile };
