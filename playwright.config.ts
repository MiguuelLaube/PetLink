import { defineConfig, devices } from '@playwright/test';

/**
 * E2E contra a API + Vite, com o Postgres local. Antes de rodar:
 *   npm run db:migrate && npm run seed   (reseta e popula os dados)
 *   npm run e2e
 */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5173',
    locale: 'pt-BR',
    viewport: { width: 1280, height: 900 },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } } }],
  webServer: [
    { command: 'npx tsx server/dev.ts', url: 'http://127.0.0.1:8787/api/content/partners', reuseExistingServer: true },
    { command: 'npx vite --port 5173 --host 127.0.0.1', url: 'http://127.0.0.1:5173', reuseExistingServer: true },
  ],
});
