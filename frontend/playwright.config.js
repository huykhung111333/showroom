import { defineConfig, devices } from "@playwright/test";
import { env } from "node:process";

const frontendPort = env.E2E_FRONTEND_PORT ?? "4173";
const backendPort = env.E2E_BACKEND_PORT ?? "4100";
const frontendUrl = `http://localhost:${frontendPort}`;
const backendUrl = `http://localhost:${backendPort}`;

// Derive the isolated E2E database URL from the configured DATABASE_URL.
// setupE2EDatabase.js creates this database fresh before each Playwright run.
function getE2EDatabaseUrl() {
  const base = env.DATABASE_URL;
  if (!base) return undefined;
  try {
    const url = new URL(base);
    url.pathname = "/showroom_e2e";
    return url.toString();
  } catch {
    return base;
  }
}
const E2E_DATABASE_URL = getE2EDatabaseUrl();
const performanceRun = env.PERF_DEBUG === "1";

export default defineConfig({
  testDir: "./tests",
  timeout: 45_000,
  retries: env.CI ? 1 : 0,
  workers: env.CI ? 1 : undefined,
  reporter: env.CI ? [["line"], ["html", { open: "never" }]] : "list",
  globalSetup: "./tests/playwright-setup.js",
  globalTeardown: "./tests/playwright-teardown.js",
  use: {
    baseURL: frontendUrl,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        ...(env.PERF_DPR ? { deviceScaleFactor: Number(env.PERF_DPR) } : {}),
        headless: env.PERF_HEADED === "1" ? false : undefined,
        launchOptions: {
          args: performanceRun ? [] : ["--use-angle=swiftshader"],
        },
      },
    },
  ],
  webServer: [
    {
      command: "npm run start",
      cwd: "../backend",
      env: {
        ...env,
        ADMIN_API_KEY: "test-admin-key",
        CORS_ORIGIN: frontendUrl,
        PORT: backendPort,
        ...(E2E_DATABASE_URL ? { DATABASE_URL: E2E_DATABASE_URL } : {}),
        STORAGE_PROVIDER: "local",
        PUBLIC_STORAGE_BASE_URL: `${backendUrl}/storage`,
      },
      url: `${backendUrl}/api/health`,
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: `npm run dev -- --host localhost --port ${frontendPort}`,
      cwd: ".",
      env: {
        ...env,
        VITE_API_BASE_URL: backendUrl,
      },
      url: frontendUrl,
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
});
