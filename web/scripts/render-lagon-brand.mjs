// Export the app and documentation artwork from the geometry used by React.
// Keep the original Lagon horizon and Sillage lettering as vector artwork.
import { writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { dotifyNotePath, dotifyOrbit } from '../src/shared/branding/dotifyMarkGeometry.ts';

const rose = `<linearGradient id="rose" x2="0" y2="1">
      <stop offset="0" stop-color="#FF9CC6"/>
      <stop offset=".16" stop-color="#FF559C"/>
      <stop offset=".52" stop-color="#FF197E"/>
      <stop offset=".84" stop-color="#EC076C"/>
      <stop offset="1" stop-color="#C3005E"/>
    </linearGradient>`;
const word = `  <!-- Sillage -->
  <g transform="translate(145 18)" fill="#F4FAFF" fill-rule="evenodd">
    <path d="M1 1H29C51 1 66 15 66 36S51 71 29 71H1Z M15 14V58H29C43 58 51 49 51 36S43 14 29 14Z"/>
    <path d="M99 16A28 28 0 1 1 98.99 16Z M99 28.5A15.5 15.5 0 1 0 99.01 28.5Z"/>
    <path d="M137 7L150 2V18H166V30H150V51Q150 64 166 58V70Q137 78 137 52V30H129V18H137Z"/>
    <path d="M176 18H189V71H176Z"/>
    <ellipse cx="182.5" cy="3" rx="8.6" ry="7.1" transform="rotate(-17 182.5 3)" fill="#FF3386"/>
    <path d="M204 71V30H196V18H204C204 0 216 -8 235 -4L234 8C223 6 217 8 217 18H234V30H217V71Z"/>
    <path d="M237 18H252L268 55L282 18H297L274 74C269 87 259 95 241 91C230 88 224 90 216 96C223 81 233 76 246 79Q257 82 261 70Z"/>
  </g>`;
const horizon = `<defs>
<linearGradient id="base" x2="0" y2="1"><stop stop-color="#020615"/><stop offset=".46" stop-color="#020615"/><stop offset="1" stop-color="#00172A"/></linearGradient>
<radialGradient id="sky" cx="0" cy="0" r=".61"><stop stop-color="#530027"/><stop offset="1" stop-color="#530027" stop-opacity="0"/></radialGradient>
<radialGradient id="floor" cx=".49" cy="1.055" r=".69" gradientTransform="translate(0 .52) scale(1 .48)"><stop stop-color="#03E5DD"/><stop offset=".195" stop-color="#03E5DD" stop-opacity=".77"/><stop offset=".58" stop-color="#037388" stop-opacity=".48"/><stop offset="1" stop-color="#037388" stop-opacity="0"/></radialGradient>
<linearGradient id="ray"><stop stop-color="#03E5DD" stop-opacity="0"/><stop offset=".35" stop-color="#03E5DD" stop-opacity=".58"/><stop offset=".75" stop-color="#98FFF7"/><stop offset=".88" stop-color="#22FFE5"/><stop offset="1" stop-color="#03E5DD" stop-opacity="0"/></linearGradient>
<linearGradient id="aura"><stop stop-color="#037388" stop-opacity="0"/><stop offset=".54" stop-color="#03E5DD" stop-opacity=".42"/><stop offset=".82" stop-color="#22FFE5"/><stop offset="1" stop-color="#037388" stop-opacity="0"/></linearGradient>
<filter id="big" x="-.5" y="-.6" width="2" height="2.2" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="42"/></filter>
<filter id="mid" x="-.25" y="-.4" width="1.5" height="1.8" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="11"/></filter>
<filter id="tiny" x="-.2" y="-.2" width="1.4" height="1.4" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="3"/></filter></defs>
<rect width="1024" height="1024" fill="url(#base)"/><rect width="1024" height="1024" fill="url(#sky)"/><rect width="1024" height="1024" fill="url(#floor)"/>
<g fill="none">
<path d="M36 716C228 1039 819 967 992 636" stroke="url(#aura)" stroke-width="70" opacity=".48" filter="url(#big)"/>
<path d="M36 716C228 1039 819 967 992 636" stroke="url(#aura)" stroke-width="17" opacity=".82" filter="url(#mid)"/>
<path d="M36 716C228 1039 819 967 992 636" stroke="url(#aura)" stroke-width="6" filter="url(#tiny)"/>
<path d="M36 716C228 1039 819 967 992 636" stroke="url(#ray)" stroke-width="3.6"/></g>`;

const points = dotifyOrbit
  .map(([x, y, rx, ry, angle]) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" transform="rotate(${angle} ${x} ${y})" fill="url(#rose)"/>`)
  .join('\n    ');
const emblem = `${points}
    <path fill="#F7FBFF" d="${dotifyNotePath}"/>`;

function svg(box, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" role="img" aria-label="Dotify">
  <title>Dotify</title>
  <defs>
    ${rose}
  </defs>
  ${body}
</svg>\n`;
}

const mark = svg('0 0 48 48', emblem);
const lockup = svg(
  '0 -12 448 136',
  `<g transform="translate(0 -5) scale(2.5)">
    ${emblem}
  </g>
${word}`
);
// Avoid the glows and small horizon in a 16-pixel tab.
const favicon = svg(
  '-2 -2 52 52',
  `<rect x="-2" y="-2" width="52" height="52" rx="12" fill="#081321"/>
  ${emblem}`
);
const icon = svg(
  '0 0 1024 1024',
  `${horizon}
  <g transform="translate(512 475) scale(15) translate(-24 -24)">
    ${emblem}
  </g>`
);

const app = new URL('../src/assets/lagon/', import.meta.url);
const docs = new URL('../../docs/images/', import.meta.url);
const browser = await chromium.launch({ channel: 'chromium' });
try {
  const page = await browser.newPage({ viewport: { width: 180, height: 180 }, deviceScaleFactor: 1 });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:100%}</style>${icon}`);
  const touchIcon = await page.screenshot();
  await Promise.all([
    writeFile(new URL('logo.svg', app), mark),
    writeFile(new URL('dotify.svg', app), lockup),
    writeFile(new URL('icon.svg', app), icon),
    writeFile(new URL('favicon.svg', app), favicon),
    writeFile(new URL('apple-touch-icon.png', app), touchIcon),
    writeFile(new URL('lagon.svg', docs), lockup),
    writeFile(new URL('lagon-icon.svg', docs), favicon)
  ]);
} finally {
  await browser.close();
}
