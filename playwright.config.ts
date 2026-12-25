import { defineConfig } from '@playwright/test';

const ipad = { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, hasTouch: true };

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: true,
  retries: 0,
  workers: 6,
  reporter: 'list',
  use: { baseURL: 'http://localhost:4173/chip-table/', ...ipad },
  projects: [
    { name: 'webkit-ipad', use: { browserName: 'webkit' }, testIgnore: 'offline.spec.ts' },
    { name: 'chromium-offline', use: { browserName: 'chromium' }, testMatch: 'offline.spec.ts' },
    { name: 'webkit-offline', use: { browserName: 'webkit' }, testMatch: 'offline.spec.ts' },
  ],
  webServer: { command: 'npm run preview', url: 'http://localhost:4173/chip-table/', reuseExistingServer: false },
});
