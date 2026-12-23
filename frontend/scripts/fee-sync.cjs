#!/usr/bin/env node
/**
 * THE PLATFORM FEE — two copies of one schedule, and a gate that refuses to let
 * them drift.
 *
 * `backend/src/payments/fee.calculator.ts` charges the money. The browser copy
 * in `lib/platform-fee.ts` draws the preview before the buyer commits. A drift
 * would make the checkout total disagree with the amount charged: this script
 * runs from `npm run build` and fails before that can ship.
 *
 * It checks the full root-category rate map, the default, the minimum, the
 * R75,000 high-value tail and the auction split. A missing/unparsed block is a
 * hard failure, not a silent pass.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const BACKEND = path.resolve(ROOT, '..', 'backend', 'src', 'payments', 'fee.calculator.ts');
const FRONTEND = path.join(ROOT, 'lib', 'platform-fee.ts');
const problems = [];

function read(file, label) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (err) {
    problems.push(`${label}: cannot read ${path.relative(ROOT, file)} (${err.message})`);
    return null;
  }
}

/** The balanced `{ ... }` initializer following a named constant. */
function objectBlock(src, name, label) {
  const start = src.indexOf(name);
  if (start === -1) {
    problems.push(`${label}: could not find ${name}`);
    return null;
  }
  const open = src.indexOf('{', start + name.length);
  if (open === -1) {
    problems.push(`${label}: found ${name} but no object initializer after it`);
    return null;
  }
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(open + 1, i);
  }
  problems.push(`${label}: ${name} initializer is not closed`);
  return null;
}

/** Every `'root': 800` / `ammo: 900` entry inside the rate-map block. */
function rateMapOf(src, label) {
  const block = objectBlock(src, 'SUCCESS_FEE_RATE_BPS', label);
  if (block == null) return new Map();
  const found = new Map();
  const re = /(?:'([^']+)'|"([^"]+)"|([A-Za-z_$][\w$]*))\s*:\s*(\d+)\s*,?/g;
  let m;
  while ((m = re.exec(block))) {
    const key = m[1] || m[2] || m[3];
    if (!key || found.has(key)) {
      problems.push(`${label}: duplicate/unreadable category rate key near "${m[0].trim()}"`);
      continue;
    }
    found.set(key, Number(m[4]));
  }
  if (found.size === 0) {
    problems.push(`${label}: no root-category rate entries matched — this check no longer understands the file`);
  }
  return found;
}

function numberConstant(src, name, label) {
  // Anchored to an assignment so a type/interface mention cannot satisfy it.
  const re = new RegExp(`(?:export\\s+)?const\\s+${name}\\s*=\\s*([\\d_]+(?:\\.[\\d]+)?)`);
  const m = src.match(re);
  if (!m) {
    problems.push(`${label}: could not find numeric constant ${name}`);
    return null;
  }
  return Number(m[1].replace(/_/g, ''));
}

const backendSrc = read(BACKEND, 'backend');
const frontendSrc = read(FRONTEND, 'frontend');

if (backendSrc && frontendSrc) {
  const backendRates = rateMapOf(backendSrc, 'backend');
  const frontendRates = rateMapOf(frontendSrc, 'frontend');

  for (const [key, rate] of backendRates) {
    if (!frontendRates.has(key)) {
      problems.push(`category "${key}" is missing from the frontend rate map (backend ${rate} bps)`);
    } else if (frontendRates.get(key) !== rate) {
      problems.push(
        `category "${key}" differs: backend ${rate} bps vs frontend ${frontendRates.get(key)} bps`,
      );
    }
  }
  for (const key of frontendRates.keys()) {
    if (!backendRates.has(key)) {
      problems.push(`category "${key}" exists only in the frontend rate map`);
    }
  }

  const pairs = [
    ['DEFAULT_PLATFORM_FEE_RATE_BPS', 'DEFAULT_PLATFORM_FEE_RATE_BPS'],
    ['MIN_COMMISSION_CENTS', 'MIN_PLATFORM_FEE_CENTS'],
    ['HIGH_VALUE_THRESHOLD_CENTS', 'HIGH_VALUE_THRESHOLD_CENTS'],
    ['HIGH_VALUE_RATE_BPS', 'HIGH_VALUE_RATE_BPS'],
    ['SHIPPING_HANDLING_RATE', 'SHIPPING_HANDLING_RATE'],
    ['AUCTION_SPLIT_RATE', 'AUCTION_SPLIT_RATE'],
  ];
  for (const [backendName, frontendName] of pairs) {
    const b = numberConstant(backendSrc, backendName, 'backend');
    const f = numberConstant(frontendSrc, frontendName, 'frontend');
    if (b !== null && f !== null && b !== f) {
      problems.push(`${backendName} differs: backend ${b}, frontend ${f}`);
    }
  }
}

if (problems.length > 0) {
  console.error('\n[fee-sync] The Success Fee schedule disagrees with the backend:\n');
  for (const p of problems) console.error(`  • ${p}`);
  console.error(
    '\nThe backend charges the money; the frontend only draws it. Fix ' +
      'backend/src/payments/fee.calculator.ts (the authority), then mirror it in ' +
      'lib/platform-fee.ts.\n',
  );
  process.exit(1);
}

console.log('[fee-sync] Success Fee card, floor, high-value tail, delivery margin and auction split in sync with the backend.');
