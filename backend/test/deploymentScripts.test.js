import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const packageJson = JSON.parse(
  await readFile(new URL("../package.json", import.meta.url), "utf8"),
);
const renderBlueprint = await readFile(
  new URL("../../render.yaml", import.meta.url),
  "utf8",
);
const ciWorkflow = await readFile(
  new URL("../../.github/workflows/ci.yml", import.meta.url),
  "utf8",
);
const prismaSchema = await readFile(
  new URL("../prisma/schema.prisma", import.meta.url),
  "utf8",
);
const productionCompose = await readFile(
  new URL("../../compose.production.yaml", import.meta.url),
  "utf8",
).catch(() => "");
const backendDockerfile = await readFile(
  new URL("../Dockerfile", import.meta.url),
  "utf8",
).catch(() => "");
const frontendDockerfile = await readFile(
  new URL("../../frontend/Dockerfile", import.meta.url),
  "utf8",
).catch(() => "");
const previewWorkerDockerfile = await readFile(
  new URL("../Dockerfile.preview-worker", import.meta.url),
  "utf8",
).catch(() => "");
const vpsDeployScript = await readFile(
  new URL("../../deploy/production/deploy.sh", import.meta.url),
  "utf8",
).catch(() => "");
const vpsRollbackScript = await readFile(
  new URL("../../deploy/production/rollback.sh", import.meta.url),
  "utf8",
).catch(() => "");
const vpsBackupScript = await readFile(
  new URL("../../deploy/production/backup-db.sh", import.meta.url),
  "utf8",
).catch(() => "");
const vpsPruneBackupsScript = await readFile(
  new URL("../../deploy/production/prune-backups.sh", import.meta.url),
  "utf8",
).catch(() => "");
const vpsRestoreVerificationScript = await readFile(
  new URL("../../deploy/production/verify-backup-restore.sh", import.meta.url),
  "utf8",
).catch(() => "");
const vpsNginxConfig = await readFile(
  new URL("../../deploy/nginx/vuherastudio.cloud.conf", import.meta.url),
  "utf8",
).catch(() => "");
const cloudflareRealIpConfig = await readFile(
  new URL("../../deploy/nginx/cloudflare-realip.conf", import.meta.url),
  "utf8",
).catch(() => "");
const vpsBackupService = await readFile(
  new URL("../../deploy/systemd/vuhera-backup.service", import.meta.url),
  "utf8",
).catch(() => "");
const vpsBackupTimer = await readFile(
  new URL("../../deploy/systemd/vuhera-backup.timer", import.meta.url),
  "utf8",
).catch(() => "");
const vpsMaintenanceService = await readFile(
  new URL("../../deploy/systemd/vuhera-docker-maintenance.service", import.meta.url),
  "utf8",
).catch(() => "");

test("backend startup is schema-read-only and migrations remain an explicit command", () => {
  assert.equal(packageJson.scripts.start, "node src/server.js");
  assert.equal(packageJson.scripts["prisma:migrate:deploy"], "prisma migrate deploy");
  assert.equal(
    packageJson.scripts["asset-cleanup:migration-preflight"],
    "node scripts/checkAssetCleanupMigrationState.js",
  );
  assert.equal(packageJson.scripts["start:staging"], "npm run start");
});

test("Render API deployment gates migrations on the cleanup schema preflight", () => {
  const apiService = renderBlueprint.match(
    /  - type: web[\s\S]*?(?=\n  - type: worker|\ndatabases:)/,
  )?.[0];

  assert.ok(apiService, "showroom-api service must exist in render.yaml");
  assert.match(
    apiService,
    /^\s+preDeployCommand: npm run asset-cleanup:migration-preflight && npm run prisma:migrate:deploy$/m,
  );
  assert.match(apiService, /^\s+- key: ASSET_DATABASE_GENERATION\s+sync: false$/m);
  assert.match(apiService, /^\s+startCommand: npm run start$/m);
});

test("the non-browser release gate installs Chromium for backend renderer tests", () => {
  const verifyJob = ciWorkflow.match(/  verify:[\s\S]*?(?=\n  e2e:)/)?.[0] ?? "";
  assert.match(verifyJob, /npx playwright install --with-deps chromium/);
  assert.match(verifyJob, /working-directory: backend/);
});

test("the Prisma schema declares cleanup maintenance delegates used at runtime", () => {
  assert.match(prismaSchema, /enum AssetCleanupOperationStatus\s*\{/);
  assert.match(prismaSchema, /model AssetCleanupOperation\s*\{/);
  assert.match(prismaSchema, /model AssetPresignLease\s*\{/);
  assert.match(prismaSchema, /model AssetCleanupBarrier\s*\{/);
  assert.match(prismaSchema, /model AssetRuntimeIdentity\s*\{/);
});

test("VPS production Compose keeps public traffic behind host Nginx", () => {
  assert.match(productionCompose, /127\.0\.0\.1:4000:4000/);
  assert.match(productionCompose, /127\.0\.0\.1:8080:80/);
  assert.doesNotMatch(productionCompose, /5432:5432/);
  assert.match(productionCompose, /RELEASE_TAG:\?Production release tag is required/);
});

test("VPS production Compose separates migration and readiness from API startup", () => {
  assert.match(productionCompose, /migrate:[\s\S]*?prisma:migrate:deploy/);
  assert.match(productionCompose, /api:[\s\S]*?\/api\/ready/);
  assert.match(productionCompose, /postgres:[\s\S]*?pg_isready/);
  assert.doesNotMatch(
    productionCompose.match(/api:[\s\S]*?(?=\n  [a-z-]+:|\nvolumes:)/)?.[0] ?? "",
    /prisma:migrate:deploy/,
  );
});

test("VPS images use production builds instead of development servers", () => {
  assert.match(backendDockerfile, /FROM node:24-bookworm-slim AS build/);
  assert.match(
    backendDockerfile,
    /DATABASE_URL=postgresql:\/\/prisma:prisma@127\.0\.0\.1:5432\/prisma_build npm run prisma:generate/,
  );
  assert.equal(
    (backendDockerfile.match(/apt-get install -y --no-install-recommends openssl/g) ?? []).length,
    2,
    "Prisma build and runtime stages both require OpenSSL",
  );
  assert.match(backendDockerfile, /CMD \["node", "src\/server\.js"\]/);
  assert.doesNotMatch(backendDockerfile, /npm run dev/);
  assert.match(
    backendDockerfile,
    /COPY --chown=app:app backend\/scripts \.\/scripts/,
    "the API image must include its controlled maintenance commands",
  );
  assert.match(frontendDockerfile, /RUN npm run build/);
  assert.match(frontendDockerfile, /FROM nginx:/);
  assert.doesNotMatch(frontendDockerfile, /vite preview|npm run dev/);
  assert.match(previewWorkerDockerfile, /FROM node:24-bookworm-slim/);
  assert.match(previewWorkerDockerfile, /npm run prisma:generate/);
  assert.match(previewWorkerDockerfile, /npm prune --omit=dev/);
});

test("VPS deploy backs up before migration and verifies both app health checks", () => {
  assert.match(vpsDeployScript, /^set -euo pipefail$/m);
  assert.match(vpsDeployScript, /backup-db\.sh/);
  assert.ok(
    vpsDeployScript.indexOf("backup-db.sh") <
      vpsDeployScript.indexOf("prisma:migrate:deploy"),
    "database backup must happen before migration",
  );
  assert.match(vpsDeployScript, /\/api\/ready/);
  assert.match(vpsDeployScript, /127\.0\.0\.1:8080\/healthz/);
  assert.match(vpsDeployScript, /preview-worker/);
  assert.match(vpsDeployScript, /RestartCount/);
  assert.ok(
    vpsDeployScript.indexOf("prisma:migrate:deploy") <
      vpsDeployScript.indexOf("seed:admin"),
    "system admin must be seeded only after migrations",
  );
  assert.ok(
    vpsDeployScript.indexOf("seed:admin") <
      vpsDeployScript.indexOf('up -d api frontend preview-worker'),
    "API must start only after the system admin is seeded",
  );
});

test("VPS rollback selects a prior immutable tag without deleting volumes", () => {
  assert.match(vpsRollbackScript, /^set -euo pipefail$/m);
  assert.match(vpsRollbackScript, /RELEASE_TAG/);
  assert.doesNotMatch(vpsRollbackScript, /down\s+-v|volume\s+rm|prune\s+--volumes/);
});

test("VPS backup is checksummed and Nginx keeps API behind the canonical domain", () => {
  assert.match(vpsBackupScript, /pg_dump/);
  assert.match(vpsBackupScript, /sha256sum/);
  assert.match(vpsNginxConfig, /server_name vuherastudio\.cloud/);
  assert.match(vpsNginxConfig, /server_name www\.vuherastudio\.cloud/);
  assert.match(vpsNginxConfig, /return 301 https:\/\/vuherastudio\.cloud\$request_uri/);
  assert.match(vpsNginxConfig, /proxy_pass http:\/\/127\.0\.0\.1:4000/);
  assert.match(vpsNginxConfig, /listen 443 ssl http2/);
  assert.doesNotMatch(vpsNginxConfig, /^\s*http2 on;/m);
  assert.match(vpsNginxConfig, /script-src[^;]*https:\/\/static\.cloudflareinsights\.com/);
  assert.match(vpsNginxConfig, /connect-src[^;]*https:\/\/cloudflareinsights\.com/);
  assert.match(cloudflareRealIpConfig, /real_ip_header CF-Connecting-IP/);
  assert.match(cloudflareRealIpConfig, /real_ip_recursive on/);
  assert.match(cloudflareRealIpConfig, /set_real_ip_from 173\.245\.48\.0\/20/);
  assert.match(cloudflareRealIpConfig, /set_real_ip_from 2400:cb00::\/32/);
});

test("scheduled maintenance retains short-lived backups without touching Docker volumes", () => {
  assert.match(vpsBackupService, /backup-db\.sh/);
  assert.match(vpsBackupService, /prune-backups\.sh/);
  assert.match(vpsBackupTimer, /OnCalendar=.*Asia\/Ho_Chi_Minh/);
  assert.match(vpsPruneBackupsScript, /VUHERA_BACKUP_RETENTION_DAYS/);
  assert.doesNotMatch(vpsPruneBackupsScript, /rm\s+-rf/);
  assert.match(vpsMaintenanceService, /docker image prune/);
  assert.match(vpsMaintenanceService, /docker builder prune/);
  assert.doesNotMatch(vpsMaintenanceService, /volume\s+prune|system\s+prune/);
  assert.match(vpsRestoreVerificationScript, /sha256sum --check --status/);
  assert.match(vpsRestoreVerificationScript, /showroom_restore_verify_/);
  assert.match(vpsRestoreVerificationScript, /pg_restore --exit-on-error/);
  assert.match(vpsRestoreVerificationScript, /dropdb --if-exists/);
});
