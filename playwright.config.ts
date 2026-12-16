import { defineConfig } from '@playwright/test';

// End-to-end tests drive the built app (run `npm run build` first) through Electron's
// remote debugging protocol. No separate browser download is needed.
export default defineConfig({
  testDir: './tests/e2e',
  timeout: 60_000,
  // CI runners start Electron more slowly than a desktop does.
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: [['list']],
});
