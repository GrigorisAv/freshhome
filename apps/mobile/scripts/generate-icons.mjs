#!/usr/bin/env node
/**
 * Renders all PWA / favicon / touch icons from one vector mark.
 *   node scripts/generate-icons.mjs
 * Output: public/icons/* and public/favicon.svg (committed).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'public', 'icons');
mkdirSync(out, { recursive: true });

const GREEN = '#16A34A';
const DARK = '#14532D';

/** Leaf mark drawn in a 512 box; `scale` shrinks it toward the centre (maskable safe zone). */
const leaf = (scale = 1) => {
  const t = (1 - scale) * 256;
  return `<g transform="translate(${t} ${t}) scale(${scale})">
    <path d="M372 120c-150 0-240 86-240 214 0 26 5 49 14 69l-36 36 26 26 36-36c20 9 43 14 69 14 128 0 214-90 214-240V120h-83z" fill="#fff"/>
    <path d="M176 382c48-74 112-140 190-196" stroke="${GREEN}" stroke-width="22" stroke-linecap="round" fill="none"/>
  </g>`;
};

const svg = ({ rounded, scale, size = 512 }) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${GREEN}"/><stop offset="1" stop-color="#15803D"/></linearGradient></defs>
  <rect width="512" height="512" rx="${rounded ? 112 : 0}" fill="url(#g)"/>
  ${leaf(scale)}
</svg>`;

const jobs = [
  ['icon-192.png', 192, { rounded: true, scale: 0.86 }],
  ['icon-512.png', 512, { rounded: true, scale: 0.86 }],
  // Maskable: full-bleed background, mark inside the 80% safe zone.
  ['maskable-192.png', 192, { rounded: false, scale: 0.62 }],
  ['maskable-512.png', 512, { rounded: false, scale: 0.62 }],
  // iOS ignores transparency and applies its own mask: opaque, square.
  ['apple-touch-icon.png', 180, { rounded: false, scale: 0.72 }],
  ['favicon-32.png', 32, { rounded: true, scale: 0.9 }],
];

for (const [name, size, opts] of jobs) {
  await sharp(Buffer.from(svg(opts))).resize(size, size).png({ compressionLevel: 9 }).toFile(path.join(out, name));
}
writeFileSync(path.join(root, 'public', 'favicon.svg'), svg({ rounded: true, scale: 0.9, size: 32 }));
// Monochrome badge for notifications (Android uses alpha only).
await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 512 512">${leaf(0.9).replace(/stroke="#16A34A"/, 'stroke="transparent"')}</svg>`))
  .png()
  .toFile(path.join(out, 'badge-96.png'));
console.log(`Icons written to ${out} (theme ${GREEN} / ${DARK})`);
