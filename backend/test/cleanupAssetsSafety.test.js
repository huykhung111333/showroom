import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

test("legacy cleanup script refuses execute mode before any provider or database work", () => {
  const result = spawnSync(
    process.execPath,
    ["scripts/cleanup-assets.js", "--execute", "--confirm-delete"],
    {
      cwd: new URL("..", import.meta.url),
      encoding: "utf8",
      env: {
        ...process.env,
        NODE_ENV: "test",
        STORAGE_PROVIDER: "local",
        TARGET_ENVIRONMENT: "local",
        DATABASE_URL: "postgresql://localhost/showroom_test_not_contacted",
      },
    },
  );

  assert.notEqual(result.status, 0);
  assert.match(`${result.stdout}\n${result.stderr}`, /legacy cleanup execution is disabled/i);
});
