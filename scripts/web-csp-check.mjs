#!/usr/bin/env node
// L1 CSP compliance scan (REDESIGN_V3_TEST_PLAN §1): the strict CSP in
// web-assets.mjs forbids inline styles and non-whitelisted inline scripts.
// Scans dist/web HTML for `style=` attributes, <style> tags, and inline
// <script> bodies that are not the sha256-whitelisted index.html bootstrap.
import fs from 'node:fs';
import path from 'node:path';
import { webScriptSrcHashes } from '../src/management/web-assets.mjs';
import crypto from 'node:crypto';

const root = path.resolve('dist/web');
if (!fs.existsSync(root)) { console.error('dist/web missing — run `npm run web:build` first'); process.exit(1); }
const allowedHashes = new Set(webScriptSrcHashes(root).map(h => h.replace(/'/g, '')));
const failures = [];

for (const entry of fs.readdirSync(root)) {
  if (!entry.endsWith('.html')) continue;
  const html = fs.readFileSync(path.join(root, entry), 'utf8');
  if (/<style[\s>]/i.test(html)) failures.push(`${entry}: inline <style> tag`);
  for (const match of html.matchAll(/<[a-z][^>]*\sstyle=/gi)) failures.push(`${entry}: inline style attribute near "${match[0].slice(0, 60)}"`);
  for (const match of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
    const hash = `sha256-${crypto.createHash('sha256').update(match[1]).digest('base64')}`;
    if (!allowedHashes.has(hash)) failures.push(`${entry}: inline <script> not in the index.html sha256 whitelist`);
  }
}

if (failures.length) {
  console.error('CSP compliance scan FAILED:');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log('CSP compliance scan passed: no inline styles; all inline scripts whitelisted.');
