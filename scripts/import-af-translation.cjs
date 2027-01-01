#!/usr/bin/env node
'use strict';

/*
 * Validate the returned Afrikaans copy against the English source inventory
 * and emit the machine-readable translation working set used by later i18n
 * work. Source and translation TXT files are never modified by this script.
 *
 * Run from the repository root:
 *   node scripts/import-af-translation.cjs
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DIR = path.join(ROOT, 'docs', 'localisation');
const SOURCE = path.join(DIR, 'all-outdoor-website-translation-source.txt');
const AF = path.join(DIR, 'all-outdoor-website-translation-af-changed.txt');
const OUT = path.join(DIR, 'translation-import.af.json');

const fields = ['EN', 'SCREEN', 'ROLE', 'COMPONENT', 'CONTEXT', 'STATE', 'SOURCE', 'NOTES', 'CONFIDENCE'];

function parseSource(text) {
  const found = new Map();
  const order = [];
  let cur = null;
  for (const line of text.split(/\r?\n/)) {
    const head = line.match(/^\[([A-Z]+-\d+)\]$/);
    if (head) {
      cur = { id: head[1], part: head[1].split('-')[0] };
      found.set(cur.id, cur);
      order.push(cur.id);
      continue;
    }
    if (!cur) continue;
    const m = line.match(/^([A-Z][A-Z ]*): (.*)$/);
    if (m && fields.includes(m[1])) cur[m[1]] = m[2];
  }
  return { found, order };
}

function parseAf(text) {
  const values = new Map();
  const order = [];
  const bad = [];
  for (let i = 0; i < text.split(/\r?\n/).length; i++) {
    const line = text.split(/\r?\n/)[i];
    if (!line || line.startsWith('#')) continue;
    const sep = line.indexOf('|');
    if (sep <= 0) {
      bad.push({ line: i + 1, text: line.slice(0, 100) });
      continue;
    }
    const id = line.slice(0, sep);
    const value = line.slice(sep + 1);
    if (values.has(id)) bad.push({ line: i + 1, duplicateId: id });
    values.set(id, value);
    order.push(id);
  }
  return { values, order, bad };
}

function tokens(s) {
  return (s.match(/\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g) || [])
    .map((x) => x.replace(/\s+/g, ' ').trim())
    .sort();
}

function hasBanned(value) {
  // Link targets are routes, not visible copy: a markdown link to
  // /kyc/verify is the real identity-verification screen and must stay.
  const visible = value.replace(/\]\([^)]*\)/g, ']');
  return /\bKYC\b|\bEscrow\b|Gun Galore/i.test(visible);
}

function main() {
  const sourceText = fs.readFileSync(SOURCE, 'utf8');
  const afText = fs.readFileSync(AF, 'utf8');
  const { found, order: sourceOrder } = parseSource(sourceText);
  const { values: af, order: afOrder, bad } = parseAf(afText);

  const problems = [];
  if (found.size !== sourceOrder.length) problems.push('Source has duplicate or malformed IDs');
  if (bad.length) problems.push(`${bad.length} malformed or duplicate Afrikaans rows`);
  for (const id of sourceOrder) if (!af.has(id)) problems.push(`Missing Afrikaans ID: ${id}`);
  for (const id of new Set(afOrder)) if (!found.has(id)) problems.push(`Extra Afrikaans ID: ${id}`);
  if (sourceOrder.join('|') !== afOrder.join('|')) problems.push('ID order differs between source and translation');

  const entries = [];
  const counts = {};
  for (const id of sourceOrder) {
    const src = found.get(id);
    const value = af.get(id) ?? '';
    const en = src.EN ?? '';
    const a = tokens(en);
    const b = tokens(value);
    const codeSensitive = JSON.stringify(a) !== JSON.stringify(b);
    const banned = hasBanned(en) || hasBanned(value);
    const identical = value.trim() === en.trim();
    const status = banned
      ? 'hold-source-wording'
      : codeSensitive
        ? 'code-sensitive'
        : identical
          ? 'unchanged-review'
          : 'ready-for-catalogue';
    counts[status] = (counts[status] || 0) + 1;
    entries.push({
      id,
      part: src.part,
      english: en,
      afrikaans: value,
      status,
      screen: src.SCREEN,
      role: src.ROLE,
      component: src.COMPONENT,
      context: src.CONTEXT,
      state: src.STATE,
      source: src.SOURCE,
      notes: src.NOTES,
      confidence: src.CONFIDENCE,
    });
  }

  const output = {
    generatedAt: new Date().toISOString(),
    sourceFile: path.relative(ROOT, SOURCE).split(path.sep).join('/'),
    translationFile: path.relative(ROOT, AF).split(path.sep).join('/'),
    sourceRows: sourceOrder.length,
    translationRows: afOrder.length,
    counts,
    problems,
    entries,
  };
  fs.writeFileSync(OUT, JSON.stringify(output, null, 2) + '\n', 'utf8');

  console.log(
    JSON.stringify(
      {
        sourceRows: sourceOrder.length,
        translationRows: afOrder.length,
        counts,
        problems: problems.slice(0, 20),
        output: path.relative(ROOT, OUT).split(path.sep).join('/'),
      },
      null,
      2,
    ),
  );
  if (problems.length) process.exitCode = 1;
}

main();
