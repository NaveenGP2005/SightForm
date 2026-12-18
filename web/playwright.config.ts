import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 240_000,
  expect: { timeout: 60_000 },
  fullyParallel: true,
  workers: 2,
  reporter: 'list',
  use: {
    channel: 'chrome',
    viewport: { width: 412, height: 915 }, // phone-sized
    launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] },
    actionTimeout: 30_000,
  },
});
