import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import dotenv from "dotenv";
import helmet from "helmet";
import { pathToFileURL } from "node:url";
import prisma from "./lib/prisma.js";
import { logger } from "./lib/logger.js";
import {
  flushBackendMonitoring,
  initBackendMonitoring,
} from "./lib/monitoring.js";
import { ensureStorageReady, STORAGE_DIRECTORY } from "./lib/storage.js";
import { storageConfig, storageProvider } from "./lib/storageProvider.js";
import { parseAccountFeatureConfig } from "./lib/accountFeatureConfig.js";
import { parseGoogleOAuthConfig } from "./lib/googleOAuthConfig.js";
import { requestLogger } from "./middleware/requestLogger.js";
import productRoutes from "./routes/productRoutes.js";
import adminProductRoutes from "./routes/adminProductRoutes.js";
import adminProductEditorRoutes from "./routes/adminProductEditorRoutes.js";
import adminProductPresetRoutes from "./routes/adminProductPresetRoutes.js";
import adminAssetRoutes from "./routes/adminAssetRoutes.js";
import adminUploadRoutes from "./routes/adminUploadRoutes.js";
import adminAuditRoutes from "./routes/adminAuditRoutes.js";
import adminAuthRoutes from "./routes/adminAuthRoutes.js";
import adminOrganizationRoutes from "./routes/adminOrganizationRoutes.js";
import adminUserRoutes from "./routes/adminUserRoutes.js";
import adminEnvironmentRoutes from "./routes/adminEnvironmentRoutes.js";
import adminShowroomRoutes from "./routes/adminShowroomRoutes.js";
import adminShowroomTemplateRoutes from "./routes/adminShowroomTemplateRoutes.js";
import adminPublishReviewRoutes from "./routes/adminPublishReviewRoutes.js";
import adminReleaseNoteRoutes from "./routes/adminReleaseNoteRoutes.js";
import adminCommunityRoutes from "./routes/adminCommunityRoutes.js";
import releaseNoteRoutes from "./routes/releaseNoteRoutes.js";
import showroomRoutes from "./routes/showroomRoutes.js";
import { createAccountCapabilitiesRouter } from "./routes/accountCapabilitiesRoutes.js";
import { createAccountAuthRouter } from "./routes/accountAuthRoutes.js";
import { createGoogleOAuthProfileRouter, createGoogleOAuthRouter } from "./routes/googleOAuthRoutes.js";
import { createAccountLibraryRouter } from "./routes/accountLibraryRoutes.js";
import { createAccountCommunityRouter, createPublicCommunityRouter } from "./routes/communityRoutes.js";
import rateLimit from "express-rate-limit";
import { errorHandler, notFoundHandler } from "./middleware/errors.js";
import { requestIdMiddleware } from "./middleware/requestId.js";
import { auditAdminMutation, auditSelfServiceMutation } from "./middleware/audit.js";
import { requireCustomer } from "./middleware/auth.js";
import { buildCsrfCookieOptions, CSRF_COOKIE_NAME, csrfProtection } from "./lib/csrf.js";
import { buildSessionCookieOptions, SESSION_COOKIE_NAME } from "./lib/sessionCookie.js";
import { createProfileRouter } from "./routes/profileRoutes.js";
import { createProfileAvatarRouter } from "./routes/profileAvatarRoutes.js";
import { createProfileSessionRouter } from "./routes/profileSessionRoutes.js";
import { profileMediaStorage } from "./lib/profileMediaStorage.js";

dotenv.config();
initBackendMonitoring();

export const app = express();
export const accountFeatureConfig = parseAccountFeatureConfig(
  process.env,
  storageProvider.capabilities,
);
export const googleOAuthConfig = parseGoogleOAuthConfig(process.env);
const trustProxySetting = parseTrustProxySetting(process.env.TRUST_PROXY);
let shutdownState = null;

app.set("trust proxy", trustProxySetting);
app.use(requestIdMiddleware);
app.use(
  helmet({
    // This API serves JSON almost exclusively; the only HTML-ish surface is
    // the plaintext "/" route, so a document-oriented CSP has no real
    // protective value here yet. Revisit if this server ever serves the SPA.
    contentSecurityPolicy: false,
    // /storage/* (STORAGE_PROVIDER=local) is fetched cross-origin by the
    // separately-hosted frontend; helmet's default same-origin CORP would
    // silently block the browser from loading those bytes.
    crossOriginResourcePolicy: { policy: "cross-origin" },
  }),
);
app.use(requestLogger);

const allowedOrigins = new Set(
  (process.env.CORS_ORIGIN || [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:5174",
    "http://127.0.0.1:5174",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
  ].join(","))
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
);

app.use(
  cors({
    origin(origin, callback) {
      // Allow requests with no Origin header (server-to-server, curl, health probes)
      if (!origin || allowedOrigins.has(origin)) {
        callback(null, true);
      } else {
        callback(new Error("CORS: origin not allowed"));
      }
    },
    credentials: true,
    exposedHeaders: ["x-request-id"],
  }),
);

// A full Showroom draft is intentionally sent as one versioned snapshot. The
// Express default (100 KB) rejects a valid 500-placement operational scene;
// keep the ceiling bounded at 1 MiB so JSON endpoints do not become an upload
// channel while supporting the documented heavy-scene editor harness.
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());
if (storageConfig.provider === "local") {
  app.use("/storage", express.static(STORAGE_DIRECTORY));
}

const isTest = process.env.NODE_ENV === "test";
const apiRateLimit = parsePositiveInteger(process.env.API_RATE_LIMIT_PER_MINUTE, 180);
const adminRateLimit = parsePositiveInteger(process.env.ADMIN_RATE_LIMIT_PER_MINUTE, 60);
const rateLimitHandler = (req, res) => {
  res.status(429).json({ message: "Too many requests, please try again later." });
};
// Uptime monitors poll these on a fixed schedule independent of real user
// traffic; counting them against the shared API quota would either starve
// real requests or make probes flaky under load (REL-001).
const PROBE_PATHS = new Set(["/live", "/ready", "/health"]);
const apiLimiter = rateLimit({
  windowMs: 60_000,
  limit: apiRateLimit,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => isTest || PROBE_PATHS.has(req.path),
  handler: rateLimitHandler,
});
const adminLimiter = rateLimit({
  windowMs: 60_000,
  limit: adminRateLimit,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => isTest,
  handler: rateLimitHandler,
});

app.use("/api/", apiLimiter);
app.use(
  "/api/account/capabilities",
  createAccountCapabilitiesRouter(accountFeatureConfig),
);
app.use("/api/account/auth", csrfProtection, createAccountAuthRouter(accountFeatureConfig));
app.use(
  "/api/account/auth",
  createGoogleOAuthRouter({ config: googleOAuthConfig, accountFeatureConfig, client: prisma }),
);
app.use(
  "/api/account",
  createAccountLibraryRouter(accountFeatureConfig, {
    client: prisma,
    csrfMiddleware: csrfProtection,
    requireCustomerMiddleware: requireCustomer,
  }),
);
app.use("/api/profile", auditSelfServiceMutation);
app.use(
  "/api/profile/google",
  createGoogleOAuthProfileRouter({
    config: googleOAuthConfig,
    accountFeatureConfig,
    client: prisma,
    csrfMiddleware: csrfProtection,
    requireCustomerMiddleware: requireCustomer,
  }),
);
app.use(
  "/api/account/community",
  createAccountCommunityRouter(accountFeatureConfig, {
    client: prisma,
    csrfMiddleware: csrfProtection,
    requireCustomerMiddleware: requireCustomer,
  }),
);
app.use(
  "/api/profile",
  createProfileRouter(accountFeatureConfig, {
    client: prisma,
    googleOAuthConfig,
    csrfMiddleware: csrfProtection,
    requireCustomerMiddleware: requireCustomer,
  }),
);
app.use(
  "/api/profile",
  createProfileSessionRouter(accountFeatureConfig, {
    client: prisma,
    csrfMiddleware: csrfProtection,
    requireCustomerMiddleware: requireCustomer,
    sessionCookieName: SESSION_COOKIE_NAME,
    csrfCookieName: CSRF_COOKIE_NAME,
    sessionCookieOptions: buildSessionCookieOptions,
    csrfCookieOptions: buildCsrfCookieOptions,
  }),
);
app.use(
  "/api/profile",
  createProfileAvatarRouter(accountFeatureConfig, {
    client: prisma,
    storage: profileMediaStorage,
    csrfMiddleware: csrfProtection,
    requireCustomerMiddleware: requireCustomer,
  }),
);
app.use("/api/admin", adminLimiter);
app.use("/api/admin", csrfProtection);
app.use("/api/admin/auth", adminAuthRoutes);
app.use("/api/admin", auditAdminMutation);

app.get("/", (req, res) => {
  res.send("Showroom Backend Running");
});
app.use("/api/products", auditAdminMutation);
app.use("/api/products", productRoutes);
app.use("/api/showrooms", showroomRoutes);
app.use(
  "/api/community",
  createPublicCommunityRouter(accountFeatureConfig, {
    client: prisma,
    csrfMiddleware: csrfProtection,
    requireCustomerMiddleware: requireCustomer,
  }),
);
app.use("/api/release-notes", releaseNoteRoutes);
app.use("/api/admin/organizations", adminOrganizationRoutes);
app.use("/api/admin/users", adminUserRoutes);
app.use("/api/admin/products", adminProductRoutes);
app.use("/api/admin/products", adminProductEditorRoutes);
app.use("/api/admin/product-presets", adminProductPresetRoutes);
app.use("/api/admin/assets", adminAssetRoutes);
app.use("/api/admin/uploads", adminUploadRoutes);
app.use("/api/admin/environments", adminEnvironmentRoutes);
app.use("/api/admin/showrooms", adminShowroomRoutes);
app.use("/api/admin/showroom-templates", adminShowroomTemplateRoutes);
app.use("/api/admin/audit-events", adminAuditRoutes);
app.use("/api/admin/publish-reviews", adminPublishReviewRoutes);
app.use("/api/admin/release-notes", adminReleaseNoteRoutes);
app.use("/api/admin/community", adminCommunityRoutes);

// Test-only diagnostic: exposes what the EMAIL_PROVIDER=log adapter has
// "sent" in-process, so E2E tests can retrieve a real verification/reset
// link without a real email provider. Mirrors the existing test-only
// x-admin-api-key pattern; never mounted outside NODE_ENV=test.
if (isTest) {
  app.get("/api/__test__/last-email", async (req, res) => {
    const { getSentEmailLogForTests } = await import("./lib/emailService.js");
    const to = String(req.query.to ?? "");
    const match = getSentEmailLogForTests().filter((entry) => entry.to === to).at(-1);
    if (!match) return res.status(404).json({ message: "No email captured for this address" });
    res.json(match);
  });
}
// Liveness — is the process up and its event loop responsive? Depends on NO
// external service, so a transient database/storage blip can never make the
// orchestrator kill and restart an otherwise-healthy instance.
app.get("/api/live", (req, res) => {
  res.status(200).json({ status: "live", uptimeSeconds: Math.round(process.uptime()) });
});

// Readiness — may this instance receive traffic? Gated on REQUIRED dependencies
// only: the database. Storage (R2) degrades asset delivery but the API can still
// serve metadata, auth, and catalog reads, so a storage blip is a degraded
// capability (reported by /api/health) — not a reason to pull the instance out
// of rotation.
app.get("/api/ready", async (req, res) => {
  const [dbCheck] = await Promise.allSettled([timedCheck(() => prisma.$queryRaw`SELECT 1`)]);
  const dbOk = dbCheck.status === "fulfilled";
  res.status(dbOk ? 200 : 503).json({
    status: dbOk ? "ready" : "not-ready",
    checks: {
      database: { status: dbOk ? "ok" : "error", responseTimeMs: dbOk ? dbCheck.value.ms : null },
    },
  });
});

// Operator detail — full dependency snapshot (database + storage). Non-gating
// for the orchestrator; deployment probes should target /api/live (liveness)
// and /api/ready (readiness) instead.
app.get("/api/health", async (req, res) => {
  const requestStart = Date.now();
  const [dbCheck, storageCheck] = await Promise.allSettled([
    timedCheck(() => prisma.$queryRaw`SELECT 1`),
    timedCheck(() => ensureStorageReady()),
  ]);

  const dbOk = dbCheck.status === "fulfilled";
  const storageOk = storageCheck.status === "fulfilled";
  const isHealthy = dbOk && storageOk;

  res.status(isHealthy ? 200 : 503).json({
    success: isHealthy,
    message: isHealthy ? "Backend ready" : "Backend dependency check failed",
    checks: {
      api: { status: "ok" },
      database: {
        status: dbOk ? "ok" : "error",
        responseTimeMs: dbOk ? dbCheck.value.ms : null,
      },
      storage: {
        status: storageOk ? "ok" : "error",
        provider: storageConfig.provider,
        responseTimeMs: storageOk ? storageCheck.value.ms : null,
      },
    },
    responseTimeMs: Date.now() - requestStart,
  });
});

const HEALTH_CHECK_TIMEOUT_MS = parsePositiveInteger(process.env.HEALTH_CHECK_TIMEOUT_MS, 2000);

// Races the dependency check against a deadline so a hung database/storage
// call can never hold /api/ready or /api/health open indefinitely — a slow
// dependency must fail closed (503) within a bounded time, not hang
// (REL-001). The underlying call may keep running after it loses the race;
// this only bounds how long the HTTP response waits for it.
async function timedCheck(fn, timeoutMs = HEALTH_CHECK_TIMEOUT_MS) {
  const start = Date.now();
  let timer;
  try {
    await Promise.race([
      fn(),
      new Promise((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error(`Health check exceeded ${timeoutMs}ms deadline`)),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
  return { ms: Date.now() - start };
}
app.use(notFoundHandler);
app.use(errorHandler);

export function startServer(port = process.env.PORT || 4000) {
  const server = app.listen(port, () => {
    logger.info(`Backend running at http://localhost:${server.address().port}`);
  });

  server.on("error", (error) => {
    if (error.code === "EADDRINUSE") {
      logger.error(
        `Port ${port} is already in use. Stop the existing backend process and try again.`,
      );
      return;
    }

    logger.error({ err: error }, "Failed to start backend");
  });

  registerShutdownHandlers(server);

  return server;
}

export async function shutdownServer(server) {
  if (!server) {
    await prisma.$disconnect();
    return;
  }

  if (shutdownState) {
    return shutdownState;
  }

  shutdownState = (async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    await prisma.$disconnect();
    await flushBackendMonitoring();
  })().finally(() => {
    shutdownState = null;
  });

  return shutdownState;
}

function registerShutdownHandlers(server) {
  const handleSignal = (signal) => {
    void shutdownServer(server)
      .then(() => {
        process.exit(0);
      })
      .catch((error) => {
        logger.error({ err: error, signal }, "Failed to shut down cleanly");
        process.exit(1);
      });
  };

  process.once("SIGINT", () => handleSignal("SIGINT"));
  process.once("SIGTERM", () => handleSignal("SIGTERM"));
}

function parseTrustProxySetting(value) {
  if (value == null || value === "") {
    return 1;
  }

  if (value === "true") {
    return true;
  }

  if (value === "false") {
    return false;
  }

  const numericValue = Number(value);

  if (Number.isInteger(numericValue) && numericValue >= 0) {
    return numericValue;
  }

  return value;
}

function parsePositiveInteger(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer();
}
