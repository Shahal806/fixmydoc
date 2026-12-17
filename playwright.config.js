// @ts-check
const { defineConfig } = require('@playwright/test');
module.exports = defineConfig({
  testDir: './tests',
  timeout: 120000,
  expect: { timeout: 20000 },
  fullyParallel: true,
  workers: 2,
  reporter: [['list']],
  globalSetup: require.resolve('./tests/fixtures.js'),
  use: { baseURL: 'http://localhost:8123', acceptDownloads: true, launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}, viewport: { width: 1280, height: 900 } },
  webServer: { command: 'node tests/serve.js 8123', url: 'http://localhost:8123', reuseExistingServer: true }
});
