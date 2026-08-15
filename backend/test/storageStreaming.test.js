import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import { Readable } from "node:stream";
import { test } from "node:test";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { streamToFileWithSha256, streamToSha256 } from "../src/lib/storageStream.js";
import { localStorageProvider } from "../src/lib/storageProviders/localStorageProvider.js";

function temporaryPath() {
  return path.join(tmpdir(), `showroom-storage-stream-${randomUUID()}.bin`);
}

test("streamToFileWithSha256 writes incrementally and returns the authoritative digest", async () => {
  const destinationPath = temporaryPath();
  const chunks = [Buffer.from("adaptive-"), Buffer.from("quality")];
  try {
    const result = await streamToFileWithSha256(Readable.from(chunks), destinationPath, {
      maxBytes: 1024,
      expectedSizeBytes: 16,
    });

    assert.equal(result.sizeBytes, 16);
    assert.equal(
      result.sha256,
      createHash("sha256").update(Buffer.concat(chunks)).digest("hex"),
    );
    assert.equal((await readFile(destinationPath)).toString("utf8"), "adaptive-quality");
  } finally {
    await rm(destinationPath, { force: true });
  }
});

test("streamToSha256 hashes without buffering and enforces the declared length", async () => {
  const chunks = [Buffer.alloc(4, 1), Buffer.alloc(6, 2)];
  const result = await streamToSha256(Readable.from(chunks), {
    maxBytes: 12,
    expectedSizeBytes: 10,
  });
  assert.equal(result.sizeBytes, 10);
  assert.equal(result.sha256, createHash("sha256").update(Buffer.concat(chunks)).digest("hex"));
  await assert.rejects(
    () => streamToSha256(Readable.from([Buffer.alloc(11)]), { maxBytes: 10 }),
    (error) => error.code === "STORAGE_OPERATION_FAILED",
  );
});

test("streamToFileWithSha256 aborts and removes a partial file when the byte budget is exceeded", async () => {
  const destinationPath = temporaryPath();
  await assert.rejects(
    () => streamToFileWithSha256(Readable.from([Buffer.alloc(8), Buffer.alloc(8)]), destinationPath, {
      maxBytes: 12,
    }),
    (error) => error.code === "STORAGE_OPERATION_FAILED",
  );
  await assert.rejects(() => readFile(destinationPath), (error) => error.code === "ENOENT");
});

test("streamToFileWithSha256 rejects a truncated object and removes the partial file", async () => {
  const destinationPath = temporaryPath();
  await assert.rejects(
    () => streamToFileWithSha256(Readable.from([Buffer.alloc(7)]), destinationPath, {
      maxBytes: 20,
      expectedSizeBytes: 10,
    }),
    (error) => error.code === "STORAGE_OBJECT_GENERATION_CHANGED",
  );
  await assert.rejects(() => readFile(destinationPath), (error) => error.code === "ENOENT");
});

test("local provider streams derivative files larger than the profile-media read limit", async () => {
  const sourcePath = temporaryPath();
  const destinationPath = temporaryPath();
  const key = `models/derived/storage-test/${randomUUID()}-v1.glb`;
  const body = Buffer.alloc(6 * 1024 * 1024, 3);
  try {
    await writeFile(sourcePath, body);
    await localStorageProvider.putFile(key, sourcePath, "model/gltf-binary", {
      ifNoneMatch: true,
      metadata: { outputSha256: createHash("sha256").update(body).digest("hex") },
    });
    const result = await localStorageProvider.downloadToFile(key, destinationPath, {
      maxBytes: 8 * 1024 * 1024,
      expectedSizeBytes: body.length,
    });
    assert.equal(result.sizeBytes, body.length);
    assert.equal(result.sha256, createHash("sha256").update(body).digest("hex"));
    assert.deepEqual(await localStorageProvider.hashObject(key, {
      maxBytes: 8 * 1024 * 1024,
      expectedSizeBytes: body.length,
    }), {
      sizeBytes: body.length,
      sha256: createHash("sha256").update(body).digest("hex"),
    });
  } finally {
    await localStorageProvider.deleteObject(key);
    await rm(sourcePath, { force: true });
    await rm(destinationPath, { force: true });
  }
});
