import { defineConfig, devices } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { env } from "node:process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const frontendPort = env.E2E_FRONTEND_PORT ?? "4173";
const backendPort = env.E2E_BACKEND_PORT ?? "4100";
const frontendUrl = `http://localhost:${frontendPort}`;
const backendUrl = `http://localhost:${backendPort}`;
// setupE2EDatabase.js writes browser-test assets here. The backend must use
// the same isolated root or seeded asset records resolve to missing files.
const e2eStorageDirectory = env.TEST_LOCAL_STORAGE_DIRECTORY?.trim()
  ? path.resolve(env.TEST_LOCAL_STORAGE_DIRECTORY)
  : path.resolve(__dirname, "../backend/.e2e-storage");

// Derive the isolated E2E database URL from DATABASE_URL.
// Falls back to reading backend/.env when DATABASE_URL is not in the shell environment.
function getE2EDatabaseUrl() {
  let base = env.DATABASE_URL;
  if (!base) {
    try {
      const envFile = readFileSync(path.resolve(__dirname, "../backend/.env"), "utf8");
      const match = envFile.match(/^DATABASE_URL\s*=\s*(.+)$/m);
      if (match) base = match[1].trim().replace(/^["']|["']$/g, "");
    } catch {
      // .env not present — DATABASE_URL must be set in the environment
    }
  }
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
// The CI 3D suite opts into the production server independently of PERF_DEBUG.
// This preserves its software-renderer coverage while avoiding Vite's on-demand
// source transformations competing with long R3F interaction flows.
const useProductionServer = performanceRun || env.E2E_PRODUCTION_SERVER === "1";
// The normal E2E default stays deterministic across local machines. The
// dedicated GitHub 3D suite can opt into Chromium's renderer selection to
// avoid starving R3F interaction flows on a forced SwiftShader backend.
const useSwiftShader = !performanceRun && env.E2E_CHROMIUM_RENDERER !== "browser-default";

export default defineConfig({
  testDir: "./tests",
  // CI runs Chromium under software rendering (swiftshader) ~5x slower than a
  // local GPU, and several specs are heavy multi-step flows (R3F 3D editor,
  // publish-review login+password-change+submit+approve). The 45s default was
  // enough locally but repeatedly tripped the per-test cap in CI mid-flow
  // (e.g. page.goto ERR_ABORTED when the timeout fired). Give them real
  // headroom; fast tests still finish fast so this does not slow green runs.
  timeout: 120_000,
  // The frontend runs under the Vite dev server, so a route chunk compiles on
  // first navigation and data-driven assertions (toHaveCount / toHaveURL) can
  // race the default 5s expect window on a loaded machine — the source of the
  // public-routes smoke flakiness. Give assertions more headroom and allow a
  // single retry so a cold-start miss self-heals against the warm server
  // instead of failing the whole gate.
  expect: { timeout: 15_000 },
  retries: env.CI ? 2 : 1,
  workers: 1,
  reporter: env.CI ? [["line"], ["html", { open: "never" }]] : "list",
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
          args: useSwiftShader ? ["--use-angle=swiftshader"] : [],
        },
      },
    },
  ],
  webServer: [
    {
      command: "npm run start:e2e",
      cwd: "../backend",
      env: {
        ...env,
        NODE_ENV: "test",
        ADMIN_API_KEY: "test-admin-key",
        ADMIN_USERNAME: "testadmin",
        ADMIN_PASSWORD_HASH: "$2b$10$GTCnkeOAgfypCljlrE/3F.KjUKTf9nKQxwt3DpR9uF9tjKGJrekP6",
        CORS_ORIGIN: frontendUrl,
        PORT: backendPort,
        ...(E2E_DATABASE_URL ? { DATABASE_URL: E2E_DATABASE_URL } : {}),
        STORAGE_PROVIDER: "local",
        TEST_LOCAL_STORAGE_DIRECTORY: e2eStorageDirectory,
        PUBLIC_STORAGE_BASE_URL: `${backendUrl}/storage`,
        // Used to build the verify-email/reset-password links the
        // EMAIL_PROVIDER=log adapter captures (ACC-002, ACC-003) — must
        // match the actual E2E frontend origin, not the module's
        // localhost:5173 default, since E2E runs on a dynamic port.
        FRONTEND_BASE_URL: frontendUrl,
        CUSTOMER_REGISTRATION_ENABLED: "true",
        ACCOUNT_PROFILE_ENABLED: "true",
        PROFILE_AVATAR_ENABLED: "true",
        ACCOUNT_LIBRARY_ENABLED: "true",
        ACCOUNT_HISTORY_ENABLED: "true",
        // Keep this suite's public pages free of customer-session probes. The
        // community feature has dedicated coverage and an enabled value in a
        // developer's backend/.env must not leak into these anonymous tests.
        CUSTOMER_COMMUNITY_ENABLED: "false",
        // The asset-admin smoke suite verifies the V1 guard that rejects
        // composition overrides. Do not inherit a locally enabled V2 worker.
        PREVIEW_V2_ENABLED: "false",
      },
      url: `${backendUrl}/api/health`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: useProductionServer
        ? "npm run build && npm run serve:production"
        : `npm run dev -- --host localhost --port ${frontendPort}`,
      cwd: ".",
      env: {
        ...env,
        VITE_API_BASE_URL: backendUrl,
        VITE_E2E: "true",
        // The adaptive-quality spec supplies a complete manifest and
        // derivatives itself; enable its rollout explicitly instead of
        // inheriting the developer shell's production flag.
        VITE_ADAPTIVE_SHOWROOM_QUALITY_ENABLED: "true",
      },
      url: frontendUrl,
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
});
