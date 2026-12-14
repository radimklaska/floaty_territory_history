// Browser tests of the stats page on a local server with the repo's stats.json:
// npm run test:page. Apart from playwright.config.mjs, which compares the deployed map
// of a pull request with production. See tests/stats.page.mjs.
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  testMatch: 'stats.page.mjs',
  fullyParallel: true,
  reporter: [['list']],
  outputDir: 'test-results',
  use: { viewport: { width: 1200, height: 900 }, actionTimeout: 10_000 },
});
