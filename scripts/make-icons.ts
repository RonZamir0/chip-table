/** Draws the app icons. Run `node scripts/make-icons.ts` after changing the design, and commit the result. */
import { chromium } from '@playwright/test';

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100%" height="100%">
  <rect width="100" height="100" fill="#0d1114"/>
  <circle cx="50" cy="50" r="33" fill="none" stroke="#f3b94d" stroke-width="10"/>
  <circle cx="50" cy="50" r="33" fill="none" stroke="#0d1114" stroke-width="10" stroke-dasharray="11.52 23.04" stroke-dashoffset="5.76"/>
  <circle cx="50" cy="50" r="23" fill="#f3b94d"/>
  <path d="M50 38v24M38 50h24" stroke="#0d1114" stroke-width="6" stroke-linecap="round"/>
</svg>`;

const browser = await chromium.launch();
for (const size of [180, 192, 512]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body{margin:0}svg{display:block}</style>${svg}`);
  await page.screenshot({ path: `public/icon-${size}.png` });
}
await browser.close();
