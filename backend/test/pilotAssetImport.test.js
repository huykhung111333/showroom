import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { inspectPilotFile, main, PILOT_KEY } from "../scripts/pilotAssetImport.js";

let directory;

before(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), "showroom-pilot-"));
});

after(async () => {
  await rm(directory, { recursive: true, force: true });
});

test("pilot inspection validates GLB header, version, declared length, and key", async () => {
  const file = path.join(directory, "valid.glb");
  await writeFile(file, glbBuffer());
  const result = await inspectPilotFile(file);
  assert.equal(result.dryRun, true);
  assert.equal(result.key, PILOT_KEY);
  assert.equal(result.gltfVersion, 2);
  assert.equal(result.sizeBytes, 12);
});

test("pilot inspection rejects invalid GLB and declared length mismatch", async () => {
  const invalid = path.join(directory, "invalid.glb");
  await writeFile(invalid, Buffer.from("not glb"));
  await assert.rejects(() => inspectPilotFile(invalid), /magic header/i);

  const mismatch = path.join(directory, "mismatch.glb");
  await writeFile(mismatch, glbBuffer(100));
  await assert.rejects(() => inspectPilotFile(mismatch), /does not match actual/i);

  const unsupported = path.join(directory, "unsupported.glb");
  await writeFile(unsupported, glbBuffer(12, 1));
  await assert.rejects(() => inspectPilotFile(unsupported), /version 2/i);
});

test("pilot command defaults to dry-run and requires both execute flags", async () => {
  const file = path.join(directory, "command.glb");
  await writeFile(file, glbBuffer());
  const result = await main(["--file", file], {});
  assert.equal(result.dryRun, true);
  await assert.rejects(() => main(["--file", file, "--execute"], {}), /requires both/i);
  await assert.rejects(() => main(["--file", file, "--confirm-r2-upload"], {}), /requires both/i);
});

function glbBuffer(declaredLength = 12, version = 2) {
  const buffer = Buffer.alloc(12);
  buffer.write("glTF", 0, "ascii");
  buffer.writeUInt32LE(version, 4);
  buffer.writeUInt32LE(declaredLength, 8);
  return buffer;
}
