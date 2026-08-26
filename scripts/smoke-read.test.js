import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

function run(args = [], env = {}) {
  return spawnSync(process.execPath, ["scripts/smoke-read.js", ...args], {
    cwd: new URL("..", import.meta.url),
    encoding: "utf8",
    env: { ...process.env, ...env },
    timeout: 2_000,
  });
}

test("staging read rejects a production backend before making a network request", () => {
  const result = run(["--environment=staging"], {
    BACKEND_URL: "https://showroom-api-gzdy.onrender.com",
    WORKER_URL: "https://assets-staging.example",
  });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /non-production staging origin/);
});

test("staging read rejects a production Worker before making a network request", () => {
  const result = run(["--environment=staging"], {
    BACKEND_URL: "https://api-staging.example",
    WORKER_URL: "https://showroom-production-assets.huykhug98.workers.dev",
  });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /non-production staging origin/);
});

test("staging read requires an origin with an explicit staging label", () => {
  const result = run(["--environment=staging"], {
    BACKEND_URL: "https://api.example",
    WORKER_URL: "https://assets-staging.example",
  });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /explicit staging hostname label/);
});
