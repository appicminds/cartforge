import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.POS_PORT ?? 3200);

/**
 * offline.spec runs against the register app alone. register.spec needs the whole stack
 * (API, and the admin built with POS_ORIGIN so /pos and /api share its origin, as behind
 * Caddy): start it with `pnpm dev`, or let webServer start the built apps.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: { baseURL: `http://localhost:${PORT}`, trace: "off" },
  projects: [{ name: "tablet", use: { ...devices["Galaxy Tab S4"] } }],
  webServer: [
    {
      command: `npx next start --port ${PORT}`,
      url: `http://localhost:${PORT}/pos`,
      reuseExistingServer: true,
      timeout: 60_000,
    },
    {
      command: "node --env-file-if-exists=../../.env ../api/dist/main.js",
      url: "http://localhost:4000/api/v1/health/ready",
      reuseExistingServer: true,
      timeout: 60_000,
    },
    {
      command: "npx next start --port 3000",
      cwd: "../admin",
      url: "http://localhost:3000/login",
      reuseExistingServer: true,
      timeout: 60_000,
    },
  ],
});
