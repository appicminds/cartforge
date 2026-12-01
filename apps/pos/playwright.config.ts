import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.POS_PORT ?? 3200);

/** The register app on its own (no API needed until a device is paired). */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: { baseURL: `http://localhost:${PORT}`, trace: "off" },
  projects: [{ name: "tablet", use: { ...devices["Galaxy Tab S4"] } }],
  webServer: {
    command: `npx next start --port ${PORT}`,
    url: `http://localhost:${PORT}/pos`,
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
