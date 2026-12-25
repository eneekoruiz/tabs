import { defineConfig, devices } from '@playwright/test';

const isCI = Boolean(process.env.CI);
const port = Number(process.env.PLAYWRIGHT_PORT || (process.env.PLAYWRIGHT_BASE_URL ? new URL(process.env.PLAYWRIGHT_BASE_URL).port : 4173) || 4173);
const baseURL = process.env.PLAYWRIGHT_BASE_URL || `http://127.0.0.1:${port}`;

/** La bienvenida del micrófono tapa la app la primera vez: en las pruebas ya se ha visto. */
const seen = { cookies: [], origins: [{ origin: new URL(baseURL).origin, localStorage: [{ name: 'tc_mic_welcome', value: '1' }] }] };
/** Lo que se comprueba en todos los navegadores, y no solo en Chromium. */
const everywhere = /(screens|update)\.spec\.js$/;

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  workers: isCI ? 2 : 1,
  reporter: 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    viewport: { width: 1280, height: 800 },
    headless: true,
    serviceWorkers: 'block',
    storageState: seen,
  },
  webServer: {
    command: `node scripts/serve.mjs ${port}`,
    url: baseURL,
    reuseExistingServer: Boolean(process.env.PLAYWRIGHT_BASE_URL),
    timeout: 120000,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    { name: 'iphone', testMatch: everywhere, use: { ...devices['iPhone 15 Pro'] } },
    { name: 'safari', testMatch: everywhere, use: { ...devices['Desktop Safari'] } },
    { name: 'firefox', testMatch: everywhere, use: { ...devices['Desktop Firefox'] } },
    { name: 'android', testMatch: everywhere, use: { ...devices['Pixel 7'] } },
  ],
});
