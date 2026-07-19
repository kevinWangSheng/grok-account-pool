import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const TYPES = Object.freeze({ '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' });

// The production CSP forbids inline scripts. The only sanctioned exception is the
// build-time-fixed theme bootstrap inside index.html (anti-FOUC), whitelisted by
// sha256. Hashes are computed from the built file so any drift fails closed.
const inlineScriptHashes = new Map();
export function webScriptSrcHashes(webRoot) {
  const root = path.resolve(webRoot);
  if (inlineScriptHashes.has(root)) return inlineScriptHashes.get(root);
  const hashes = [];
  try {
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    for (const match of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
      hashes.push(`'sha256-${crypto.createHash('sha256').update(match[1]).digest('base64')}'`);
    }
  } catch { /* build output missing: no inline exceptions */ }
  inlineScriptHashes.set(root, hashes);
  return hashes;
}

export function webContentSecurityPolicy(webRoot) {
  const hashes = webScriptSrcHashes(webRoot);
  return `default-src 'self'; script-src 'self'${hashes.length ? ` ${hashes.join(' ')}` : ''}; style-src 'self'; connect-src 'self'; img-src 'self' data:; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`;
}

export function createManagementWebHandler({ webRoot = path.resolve('dist/web') } = {}) {
  const root = path.resolve(webRoot);
  const csp = webContentSecurityPolicy(root);
  return function managementWebHandler(request, response) {
    if (!['GET', 'HEAD'].includes(request.method)) { response.writeHead(405, { allow: 'GET, HEAD', 'cache-control': 'no-store' }).end(); return; }
    const url = new URL(request.url, 'http://management.local');
    let requested;
    try { requested = decodeURIComponent(url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '')); } catch { response.writeHead(400, { 'cache-control': 'no-store' }).end(); return; }
    let file = path.resolve(root, requested);
    if ((!file.startsWith(`${root}${path.sep}`) && file !== root) || requested.includes('\0')) { response.writeHead(400, { 'cache-control': 'no-store' }).end(); return; }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html');
    if (!fs.existsSync(file)) { response.writeHead(503, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }).end('Management UI assets are unavailable; run the web build.'); return; }
    const extension = path.extname(file); const stat = fs.statSync(file);
    response.writeHead(200, {
      'content-type': TYPES[extension] ?? 'application/octet-stream', 'content-length': stat.size,
      'cache-control': extension === '.html' ? 'no-store' : 'public, max-age=31536000, immutable',
      'content-security-policy': csp,
      'cross-origin-resource-policy': 'same-origin', 'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY',
    });
    if (request.method === 'HEAD') response.end(); else fs.createReadStream(file).pipe(response);
  };
}
