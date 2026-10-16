import { defineConfig, devices } from '@playwright/test';

// Only Chromium is available in this environment; WebKit device descriptors (iPhone 13)
// are emulated in Chromium by overriding defaultBrowserType.
const executablePath = process.env.CHROMIUM_PATH ?? '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
const common = { launchOptions: { executablePath }, locale: 'ar-LY', timezoneId: 'Africa/Tripoli' } as const;

export default defineConfig({
  testDir: './tests/e2e',
  // The backend rate-limits per IP (300 req/min global, 10/min on auth routes): run serially.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    actionTimeout: 15_000,
  },
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts/, use: { ...common } },
    { name: 'iphone-13', dependencies: ['setup'], use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium', ...common } },
    { name: 'pixel-7', dependencies: ['setup'], use: { ...devices['Pixel 7'], ...common } },
  ],
  webServer: process.env.E2E_BASE_URL ? undefined : {
    command: 'npm run start',
    url: 'http://localhost:3000/login',
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
