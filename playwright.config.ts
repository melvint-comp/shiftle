import { defineConfig, devices } from '@playwright/test';

// The site's port, with the stand-in backend on the next one. Set TEST_PORT if 4800 is taken.
const port = Number(process.env.TEST_PORT ?? 4800);
const site = `http://127.0.0.1:${port}`;
const backend = `http://127.0.0.1:${port + 1}`;
const env = { AMPLIFY_BACKEND_URL: backend, AMPLIFY_BACKEND_PUBLISHABLE_KEY: 'test-key' };

// Set CHROMIUM_PATH to use a Chromium you already have instead of `npx playwright install chromium`.
const chromium = { launchOptions: { executablePath: process.env.CHROMIUM_PATH } };

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '*.e2e.ts',
  fullyParallel: true,
  workers: 3,
  timeout: 25_000,
  reporter: 'list',
  use: { baseURL: site, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], ...chromium, viewport: { width: 1360, height: 860 } } },
    { name: 'phone', use: { ...devices['Pixel 7'], ...chromium } },
    // Run with --project. WebKit is close to Safari, but it isn't a real iPhone.
    { name: 'firefox', use: { ...devices['Desktop Firefox'], viewport: { width: 1360, height: 860 } } },
    { name: 'iphone', use: { ...devices['iPhone 15'] } },
  ],
  webServer: [
    { command: 'node tests/e2e/backend.mjs', url: `${backend}/health`, timeout: 30_000 },
    { command: `npx vite build --outDir dist-e2e && npx vite preview --outDir dist-e2e --host 127.0.0.1 --port ${port} --strictPort`, url: site, env, timeout: 40_000 },
  ],
});
