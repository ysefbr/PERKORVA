#!/usr/bin/env node
/**
 * Generates crisp favicon, Apple touch icon, and PWA icon assets for every frontend app from the
 * canonical two-path PERKORVA ribbon "P" monogram (`packages/ui/src/brand.tsx`).
 *
 * Usage: node scripts/generate-icons.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const RIBBON_PATHS = `
  <path d="M22 10h19c10.5 0 18 7.2 18 17s-7.5 17-18 17H28.5c-4.2 0-7.5 2.7-8.7 6.5L17 58H9v-9.5c0-8.6 6.7-15.5 15.5-15.5H40c5.5 0 9.5-3.4 9.5-8S45.5 17 40 17H29v11.5h-9V10z" fill="#00F5D4"/>
  <path d="M20 34.5c-6.2 2.2-11 8-11 15V58h8.5c5.8 0 10.5-4.7 10.5-10.5V43h-8v4.5c0 1.4-1.1 2.5-2.5 2.5H16v-.5c0-3.5 2.2-6.6 5.5-7.8l-1.5-7.2z" fill="#00F5D4" opacity="0.82"/>
`.trim();

function buildBadgeSvg({ rounded = true, markScale = 0.72 } = {}) {
  const rx = rounded ? ' rx="15"' : '';
  const clip = rounded ? ' clip-path="url(#p-clip)"' : '';
  const defs = `
    <defs>
      <linearGradient id="p-bg" x1="8" y1="6" x2="58" y2="60" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#171B24"/>
        <stop offset="100%" stop-color="#090A0E"/>
      </linearGradient>
      <radialGradient id="p-glow" cx="30%" cy="22%" r="72%">
        <stop offset="0%" stop-color="#00F5D4" stop-opacity="0.16"/>
        <stop offset="100%" stop-color="#00F5D4" stop-opacity="0"/>
      </radialGradient>
      ${rounded ? '<clipPath id="p-clip"><rect width="64" height="64" rx="15"/></clipPath>' : ''}
    </defs>`.trim();

  const innerBorder = rounded
    ? '<rect x="0.75" y="0.75" width="62.5" height="62.5" rx="14.25" fill="none" stroke="#FFFFFF" stroke-opacity="0.09" stroke-width="1.5"/>'
    : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  ${defs}
  <g${clip}>
    <rect width="64" height="64"${rx} fill="url(#p-bg)"/>
    <rect width="64" height="64"${rx} fill="url(#p-glow)"/>
    ${innerBorder}
    <g transform="translate(32 32) scale(${markScale}) translate(-34 -34)">
      ${RIBBON_PATHS}
    </g>
  </g>
</svg>
`;
}

/** Encodes PNG images into a single multi-size ICO container (standard Vista+ PNG-in-ICO). */
function buildIco(entries) {
  const count = entries.length;
  const headerSize = 6 + count * 16;
  const parts = [Buffer.alloc(headerSize)];
  parts[0].writeUInt16LE(0, 0); // reserved
  parts[0].writeUInt16LE(1, 2); // type: 1 = icon
  parts[0].writeUInt16LE(count, 4);

  let offset = headerSize;
  entries.forEach(({ size, png }, i) => {
    const dirOffset = 6 + i * 16;
    parts[0].writeUInt8(size >= 256 ? 0 : size, dirOffset);
    parts[0].writeUInt8(size >= 256 ? 0 : size, dirOffset + 1);
    parts[0].writeUInt8(0, dirOffset + 2); // palette
    parts[0].writeUInt8(0, dirOffset + 3); // reserved
    parts[0].writeUInt16LE(1, dirOffset + 4); // color planes
    parts[0].writeUInt16LE(32, dirOffset + 6); // bits per pixel
    parts[0].writeUInt32LE(png.length, dirOffset + 8);
    parts[0].writeUInt32LE(offset, dirOffset + 12);
    parts.push(png);
    offset += png.length;
  });

  return Buffer.concat(parts);
}

async function renderPng(page, svg, size) {
  await page.setViewportSize({ width: size, height: size });
  const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
  await page.setContent(
    `<!doctype html><html><body style="margin:0;padding:0;background:transparent;overflow:hidden"><img src="${dataUrl}" width="${size}" height="${size}" style="display:block"/></body></html>`,
    { waitUntil: 'load' },
  );
  return await page.screenshot({ type: 'png', omitBackground: true });
}

function writeOut(relPath, content) {
  const full = join(root, relPath);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

const faviconSvg = buildBadgeSvg({ rounded: true, markScale: 0.74 });
const squareOpaqueSvg = buildBadgeSvg({ rounded: false, markScale: 0.72 });
const maskableSvg = buildBadgeSvg({ rounded: false, markScale: 0.56 });

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const png16 = await renderPng(page, faviconSvg, 16);
  const png32 = await renderPng(page, faviconSvg, 32);
  const ico = buildIco([
    { size: 16, png: png16 },
    { size: 32, png: png32 },
  ]);
  // iOS home screen icons apply their own rounded-rect mask and expect an opaque square image.
  const appleTouchIcon = await renderPng(page, squareOpaqueSvg, 180);
  const icon192 = await renderPng(page, faviconSvg, 192);
  const icon512 = await renderPng(page, faviconSvg, 512);
  const iconMaskable512 = await renderPng(page, maskableSvg, 512);

  for (const app of ['apps/web', 'apps/admin', 'apps/site', 'apps/card']) {
    writeOut(`${app}/public/favicon.svg`, faviconSvg);
    writeOut(`${app}/public/favicon.ico`, ico);
    writeOut(`${app}/public/apple-touch-icon.png`, appleTouchIcon);
  }
  writeOut('apps/card/public/icons/icon-192.png', icon192);
  writeOut('apps/card/public/icons/icon-512.png', icon512);
  writeOut('apps/card/public/icons/icon-maskable-512.png', iconMaskable512);

  console.log('Generated favicon.svg, favicon.ico, apple-touch-icon.png for web, admin, site, card + PWA icons for card.');
} finally {
  await browser.close();
}
