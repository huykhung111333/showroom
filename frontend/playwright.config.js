import { defineConfig, devices } from "@playwright/test";
import { env } from "node:process";

export default defineConfig({
  testDir: "./tests",
  timeout: 45_000,
  use: {
    baseURL: "http://localhost:4173",
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        launchOptions: {
          args: env.PERF_DEBUG === "1" ? [] : ["--use-angle=swiftshader"],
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
        CORS_ORIGIN: "http://localhost:4173",
        PORT: "4100",
      },
      url: "http://localhost:4100/api/health",
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: "npm run dev -- --host localhost --port 4173",
      cwd: ".",
      env: {
        ...env,
        VITE_API_BASE_URL: "http://localhost:4100",
      },
      url: "http://localhost:4173",
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
});
