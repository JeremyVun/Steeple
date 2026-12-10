// Fails on a font size, line height, padding, margin, gap or scroll padding or margin that is not on the design
// system's scales (src/styles/tokens.css). A raw value passes only with a comment on the
// line above it giving the reason; those are counted and printed.

import { readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SHEETS = ['tokens.css', 'base.css', 'app.css', 'devsign.css'].map((f) => join(root, 'src/styles', f));

const SPACING_PROP = /^(?:(?:scroll-)?(?:padding|margin)(?:-(?:top|right|bottom|left|inline|block)(?:-(?:start|end))?)?|gap|row-gap|column-gap)$/;
const SIZE_VARS = new Set(['--touch-target', '--control-height']);

function declarations(file) {
  const text = readFileSync(file, 'utf8');
  const commentEnds = new Set();
  const bare = text.replace(/\/\*[\s\S]*?\*\//g, (c, at) => {
    const endLine = text.slice(0, at + c.length).split('\n').length;
    const before = text.slice(text.lastIndexOf('\n', at - 1) + 1, at);
    if (!before.trim()) commentEnds.add(endLine);
    return c.replace(/[^\n]/g, ' ');
  });
  const out = [];
  for (const m of bare.matchAll(/([a-z-]+)\s*:\s*([^;{}]+);/g)) {
    const line = bare.slice(0, m.index).split('\n').length;
    out.push({ file, line, prop: m[1], value: m[2].replace(/\s*!important\s*$/, '').trim(), excused: commentEnds.has(line - 1) });
  }
  return out;
}

function terms(value) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const ch of value) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (/\s/.test(ch) && depth === 0) {
      if (cur) out.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

const all = SHEETS.flatMap(declarations);

const custom = new Map();
for (const m of SHEETS.map((f) => readFileSync(f, 'utf8')).join('\n').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(--[a-z0-9-]+)\s*:\s*([^;{}]+);/g)) {
  if (!custom.has(m[1])) custom.set(m[1], []);
  custom.get(m[1]).push(m[2].trim());
}

const spacingVars = new Set([...custom.keys()].filter((name) => /^--space-\d+$/.test(name)));
function isSpacingTerm(term) {
  if (term === '0' || term === 'auto' || /^-?\d+(\.\d+)?%$/.test(term)) return true;
  const v = term.match(/^var\((--[a-z0-9-]+)\)$/);
  if (v) return spacingVars.has(v[1]);
  const c = term.match(/^calc\((.*)\)$/);
  if (!c) return false;
  const inside = c[1]
    .replace(/var\((--[a-z0-9-]+)\)/g, (_, name) => (spacingVars.has(name) || SIZE_VARS.has(name) ? ' ' : ' RAW '))
    .replace(/env\(safe-area-inset-(?:top|right|bottom|left)\)/g, ' ');
  return !/RAW|[a-z%]/i.test(inside.replace(/(^|[\s(*/+-])-?\d+(\.\d+)?(?=[\s)*/+-]|$)/g, '$1'));
}
for (let grew = true; grew;) {
  grew = false;
  for (const [name, values] of custom) {
    if (spacingVars.has(name) || /^--(?:text|lead)-/.test(name)) continue;
    if (values.every((value) => terms(value).length === 1 && isSpacingTerm(value) && value !== 'auto' && value !== '0')) {
      spacingVars.add(name);
      grew = true;
    }
  }
}

const typeOk = { 'font-size': /^var\(--text-[a-z-]+\)$/, 'line-height': /^var\(--lead-[a-z-]+\)$/ };
const faults = [];
const excused = [];
for (const d of all) {
  let ok;
  if (d.prop in typeOk) ok = d.value === 'inherit' || typeOk[d.prop].test(d.value);
  else if (d.prop === 'font') ok = d.value === 'inherit';
  else if (SPACING_PROP.test(d.prop)) ok = d.value === 'inherit' || terms(d.value).every(isSpacingTerm);
  else continue;
  if (ok) continue;
  (d.excused ? excused : faults).push(d);
}

const where = (d) => relative(root, d.file) + ':' + d.line + '  ' + d.prop + ': ' + d.value;
for (const d of excused) console.log('excused  ' + where(d));
console.log('tokens-check: ' + excused.length + ' commented exception' + (excused.length === 1 ? '' : 's'));
if (faults.length) {
  for (const d of faults) console.error('raw      ' + where(d));
  console.error('tokens-check: ' + faults.length + ' value' + (faults.length === 1 ? '' : 's') + ' off the scales (tokens.css)');
  process.exit(1);
}
