import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

function run(args = [], env = {}) {
  return spawnSync(process.execPath, ["scripts/smoke-write.js", ...args], {
    cwd: new URL("..", import.meta.url),
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
}

test("staging write smoke fails before network when the explicit flag is absent", () => {
  const result = run([], {
    TARGET_ENVIRONMENT: "staging",
    BACKEND_URL: "https://api-staging.example",
    WORKER_URL: "https://assets-staging.example",
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /allow-staging-write/);
});

test("staging write smoke rejects production-like origins", () => {
  const result = run(["--allow-staging-write"], {
    TARGET_ENVIRONMENT: "staging",
    BACKEND_URL: "https://showroom-api-gzdy.onrender.com",
    WORKER_URL: "https://assets-staging.example",
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /non-production staging origin/);
});

test("even valid staging inputs stay fail-closed until the safe replacement exists", () => {
  const result = run(["--allow-staging-write"], {
    TARGET_ENVIRONMENT: "staging",
    BACKEND_URL: "https://api-staging.example",
    WORKER_URL: "https://assets-staging.example",
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /STAGING_WRITE_SMOKE_BLOCKED/);
});
