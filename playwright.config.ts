import { defineConfig, devices } from '@playwright/test';

const env = { AMPLIFY_BACKEND_URL: 'http://127.0.0.1:4801', AMPLIFY_BACKEND_PUBLISHABLE_KEY: 'test-key' };

// Set CHROMIUM_PATH to use a Chromium you already have instead of `npx playwright install chromium`.
const chromium = { launchOptions: { executablePath: process.env.CHROMIUM_PATH } };

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '*.e2e.ts',
  fullyParallel: true,
  workers: 3,
  timeout: 25_000,
  reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:4800', trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], ...chromium, viewport: { width: 1360, height: 860 } } },
    { name: 'phone', use: { ...devices['Pixel 7'], ...chromium } },
    // Run with --project. WebKit is close to Safari, but it isn't a real iPhone.
    { name: 'firefox', use: { ...devices['Desktop Firefox'], viewport: { width: 1360, height: 860 } } },
    { name: 'iphone', use: { ...devices['iPhone 15'] } },
  ],
  webServer: [
    { command: 'node tests/e2e/backend.mjs', url: 'http://127.0.0.1:4801/health', timeout: 30_000 },
    { command: 'npx vite build --outDir dist-e2e && npx vite preview --outDir dist-e2e --host 127.0.0.1 --port 4800 --strictPort', url: 'http://127.0.0.1:4800', env, timeout: 40_000 },
  ],
});
