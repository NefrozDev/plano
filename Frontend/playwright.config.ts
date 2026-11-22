import { defineConfig, devices } from '@playwright/test';

const PORT = 4330;
const ci = !!process.env['CI'];

/**
 * Browser tests, mostly accessibility (WCAG 2.2 AA). They run against the production build,
 * served by e2e/static-server.mjs, with every /api call mocked: no backend or database.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  reporter: ci ? [['github'], ['list']] : [['list']],
  outputDir: './dist/.playwright/results',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    locale: 'fr-BE',
    timezoneId: 'Europe/Brussels',
    trace: 'retain-on-failure',
    // The tests mock /api in the page; a service worker would fetch around those mocks.
    serviceWorkers: 'block',
  },
  // Keyboard on a computer; reflow, text spacing and the other languages at phone width; axe on both.
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'] },
      testMatch: /(axe|keyboard|pwa|desktop)\.spec\.ts/,
    },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testMatch: /(axe|layout|languages)\.spec\.ts/ },
  ],
  webServer: {
    command: `node e2e/static-server.mjs ${PORT}`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !ci,
  },
});
