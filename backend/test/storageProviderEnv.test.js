import assert from "node:assert/strict";
import test from "node:test";
import { assertNoLocalR2CredentialConflict } from "../src/lib/storageProvider.js";

test("local R2 credential conflict fails before a worker makes storage requests", () => {
  const originalProvider = process.env.STORAGE_PROVIDER;
  const originalAccessKey = process.env.R2_ACCESS_KEY_ID;
  const originalNodeEnv = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "development";
    process.env.STORAGE_PROVIDER = "r2";
    process.env.R2_ACCESS_KEY_ID = "stale-shell-key";
    assert.throws(
      () => assertNoLocalR2CredentialConflict({ R2_ACCESS_KEY_ID: "rotated-file-key" }),
      (error) => error?.code === "R2_CREDENTIAL_ENV_CONFLICT",
    );
  } finally {
    if (originalProvider === undefined) delete process.env.STORAGE_PROVIDER;
    else process.env.STORAGE_PROVIDER = originalProvider;
    if (originalAccessKey === undefined) delete process.env.R2_ACCESS_KEY_ID;
    else process.env.R2_ACCESS_KEY_ID = originalAccessKey;
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
  }
});
