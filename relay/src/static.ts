// Serves the phone app's web build (mobile/dist) so a phone can open it straight from the relay.
// Read-only: GET/HEAD only, files inside the folder only, no directory listings.

import fs from 'node:fs';
import path from 'node:path';
import type http from 'node:http';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

const HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
};

/** Returns a request handler for the folder, or null if the folder has no index.html. */
export function staticFiles(dir: string): ((req: http.IncomingMessage, res: http.ServerResponse) => boolean) | null {
  const root = path.resolve(dir);
  if (!fs.existsSync(path.join(root, 'index.html'))) return null;

  return (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return false;
    let rel: string;
    try {
      rel = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    } catch {
      return false;
    }
    if (rel.includes('\0')) return false;
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.resolve(root, '.' + rel);
    if (file !== root && !file.startsWith(root + path.sep)) return false; // outside the folder
    let stat: fs.Stats;
    try {
      stat = fs.statSync(file);
    } catch {
      return false;
    }
    if (!stat.isFile()) return false;
    const type = TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
    // built bundles have content hashes in their names and can be cached; the page itself must not be
    const cache = rel.includes('/_expo/static/') ? 'public, max-age=31536000, immutable' : 'no-cache';
    res.writeHead(200, { ...HEADERS, 'Content-Type': type, 'Content-Length': stat.size, 'Cache-Control': cache });
    if (req.method === 'HEAD') res.end();
    else fs.createReadStream(file).pipe(res);
    return true;
  };
}
