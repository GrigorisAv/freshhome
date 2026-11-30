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

// The FreshHome mark: a white house with a green leaf inside (same shapes as src/components/ui/BrandMark.tsx).
const HOUSE = 'M256 96 L432 240 Q444 250 432 262 L410 262 L410 404 Q410 420 394 420 L118 420 Q102 420 102 404 L102 262 L80 262 Q68 250 80 240 Z';
const LEAF = 'M300 236c-74 0-118 42-118 106 0 13 3 24 7 34l-18 18 13 13 18-18c10 5 21 7 34 7 64 0 106-44 106-118v-42h-42z';
const VEIN = 'M196 384c24-37 56-70 95-98';

/** Mark drawn in a 512 box (optically centred: the house sits slightly high), scaled toward the centre for safe zones. */
const mark = (scale = 1, { leafFill = GREEN, cutOut = false } = {}) => {
  const t = (1 - scale) * 256;
  return `<g transform="translate(${t} ${t + 8 * scale}) scale(${scale})">
    ${cutOut ? `<defs><mask id="m"><rect width="512" height="512" fill="#fff"/><path d="${LEAF}" fill="#000"/></mask></defs>` : ''}
    <path d="${HOUSE}" fill="#fff" stroke="#fff" stroke-width="18" stroke-linejoin="round" ${cutOut ? 'mask="url(#m)"' : ''}/>
    ${cutOut ? '' : `<path d="${LEAF}" fill="${leafFill}"/><path d="${VEIN}" stroke="#fff" stroke-width="11" stroke-linecap="round" fill="none"/>`}
  </g>`;
};

const svg = ({ rounded, scale, size = 512 }) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#22C55E"/><stop offset="1" stop-color="#15803D"/></linearGradient></defs>
  <rect width="512" height="512" rx="${rounded ? 112 : 0}" fill="url(#g)"/>
  ${mark(scale)}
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
// The leaf is cut out of the house so it still reads in a single colour.
await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 512 512">${mark(0.9, { cutOut: true })}</svg>`))
  .png()
  .toFile(path.join(out, 'badge-96.png'));
console.log(`Icons written to ${out} (theme ${GREEN} / ${DARK})`);
