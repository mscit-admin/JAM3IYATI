import fs from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

// Only Chromium is available in this environment; WebKit device descriptors (iPhone 13)
// are emulated in Chromium by overriding defaultBrowserType.
// The Chromium version folder differs between machines, so pick whichever one is installed.
function findChromium(): string | undefined {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH || '/opt/pw-browsers';
  try {
    for (const d of fs.readdirSync(root).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse()) {
      for (const sub of ['chrome-linux64', 'chrome-linux']) { const p = `${root}/${d}/${sub}/chrome`; if (fs.existsSync(p)) return p; }
    }
  } catch { /* use Playwright's default */ }
  return undefined;
}
const executablePath = findChromium();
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
