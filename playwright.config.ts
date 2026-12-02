import { defineConfig } from '@playwright/test';

/** End-to-end tests drive the real Tauri app over WebView2's DevTools protocol (Windows). */
export default defineConfig({
  testDir: 'tests/e2e',
  workers: 1,
  fullyParallel: false,
  timeout: 300_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  globalSetup: './tests/e2e/global-setup.ts',
  use: { trace: 'retain-on-failure', actionTimeout: 15_000 },
});
