import { defineConfig } from '@playwright/test'
const port = Number(process.env.PORT || 5173)
const baseURL = 'http://127.0.0.1:' + port
export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  use: { baseURL, channel: 'chrome', headless: true },
  webServer: { command: 'npm start', url: baseURL, reuseExistingServer: true },
  reporter: 'list',
  timeout: 60000,
})
