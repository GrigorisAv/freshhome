#!/usr/bin/env node
/**
 * Post-processes `expo export -p web` output into an installable PWA:
 * writes dist/sw.js with a content-derived VERSION (so every deploy is detected
 * as an update) and a precache list of the app shell and hashed bundles.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? walk(p) : [p];
  });
}

const files = walk(dist).map((p) => '/' + path.relative(dist, p).split(path.sep).join('/'));
const precache = [
  '/index.html',
  '/manifest.webmanifest',
  '/favicon.svg',
  ...files.filter((f) => f.startsWith('/_expo/static/') && /\.(js|css)$/.test(f)),
  ...files.filter((f) => f.startsWith('/icons/')),
].filter((f, i, a) => a.indexOf(f) === i);

const hash = createHash('sha256');
for (const f of files.sort()) {
  if (f === '/sw.js') continue;
  hash.update(f);
  hash.update(String(statSync(path.join(dist, f)).size));
}
hash.update(readFileSync(path.join(dist, 'index.html')));
const version = hash.digest('hex').slice(0, 12);

const template = readFileSync(path.join(root, 'pwa', 'sw.template.js'), 'utf8');
const sw = template.replace('__VERSION__', version).replace('__PRECACHE__', JSON.stringify(precache, null, 2));
writeFileSync(path.join(dist, 'sw.js'), sw);
writeFileSync(path.join(dist, 'version.json'), JSON.stringify({ version, builtAt: new Date().toISOString() }));
console.log(`PWA ready: sw.js version ${version}, ${precache.length} precached files`);
