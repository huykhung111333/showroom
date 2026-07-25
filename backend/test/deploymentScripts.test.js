import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const packageJson = JSON.parse(
  await readFile(new URL("../package.json", import.meta.url), "utf8"),
);

test("backend startup is schema-read-only and migrations remain an explicit command", () => {
  assert.equal(packageJson.scripts.start, "node src/server.js");
  assert.equal(packageJson.scripts["prisma:migrate:deploy"], "prisma migrate deploy");
  assert.equal(packageJson.scripts["start:staging"], "npm run start");
});
