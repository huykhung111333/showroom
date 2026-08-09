import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { test } from "node:test";
import { parseStorageConfig } from "../src/lib/storageConfig.js";
import { createPublicR2StorageProvider } from "../src/lib/storageProviders/publicR2StorageProvider.js";
import { createR2StorageProvider } from "../src/lib/storageProviders/r2StorageProvider.js";

const config = {
  accountId: "account-id",
  bucketName: "bucket",
  accessKeyId: "placeholder",
  secretAccessKey: "placeholder",
  publicBaseUrl: "https://assets.example.com/base",
};

test("storage config defaults to local and R2 fails fast when incomplete", () => {
  const defaults = parseStorageConfig({});
  assert.equal(defaults.provider, "local");
  assert.equal(defaults.publicVerification.verifyOnValidate, false);
  assert.equal(defaults.publicVerification.enforceAtPublish, false);
  assert.equal(defaults.publicVerification.maxAgeMs, 900_000);
  assert.equal(defaults.publicVerification.timeoutMs, 8_000);
  assert.throws(() => parseStorageConfig({ STORAGE_PROVIDER: "r2" }));
  assert.throws(() =>
    parseStorageConfig({
      STORAGE_PROVIDER: "r2",
      R2_ACCOUNT_ID: "account",
      R2_BUCKET_NAME: "bucket",
      R2_ACCESS_KEY_ID: "key",
      R2_SECRET_ACCESS_KEY: "secret",
      R2_PUBLIC_BASE_URL: "not-a-url",
    }),
  );
  assert.throws(() =>
    parseStorageConfig({
      NODE_ENV: "production",
      STORAGE_PROVIDER: "r2",
      R2_PUBLIC_READ_ONLY: "true",
      R2_BUCKET_NAME: "bucket",
      R2_PUBLIC_BASE_URL: "https://assets.example.com",
    }),
  );
  assert.equal(
    parseStorageConfig({
      NODE_ENV: "development",
      STORAGE_PROVIDER: "r2",
      R2_PUBLIC_READ_ONLY: "true",
      R2_BUCKET_NAME: "bucket",
      R2_PUBLIC_BASE_URL: "https://assets.example.com",
    }).r2.publicReadOnly,
    true,
  );
  const verification = parseStorageConfig({
    ASSET_PUBLIC_VERIFY_ON_VALIDATE: "true",
    ASSET_PUBLIC_ENFORCEMENT: "true",
    ASSET_PUBLIC_VERIFICATION_MAX_AGE_SECONDS: "120",
    ASSET_PUBLIC_VERIFICATION_TIMEOUT_MS: "2500",
  }).publicVerification;
  assert.deepEqual(verification, {
    verifyOnValidate: true,
    enforceAtPublish: true,
    maxAgeMs: 120_000,
    timeoutMs: 2_500,
  });
  assert.throws(() => parseStorageConfig({ ASSET_PUBLIC_ENFORCEMENT: "yes" }));
});

test("R2 provider normalizes public URLs, HEAD inspection, Range reads, and presigned PUT", async () => {
  const commands = [];
  const client = {
    async send(command) {
      commands.push(command);
      if (command.constructor.name === "HeadObjectCommand" && command.input.Key === "products/vase/promoted.glb") {
        const error = new Error("missing");
        error.name = "NotFound";
        throw error;
      }
      if (command.constructor.name === "GetObjectCommand") {
        return {
          Body: { transformToByteArray: async () => new Uint8Array([1, 2, 3]) },
          ContentLength: 3,
          ContentType: "model/gltf-binary",
        };
      }
      return {
        ContentLength: 123,
        ContentType: "model/gltf-binary",
        ETag: '"etag-value"',
        ChecksumSHA256: "checksum",
      };
    },
  };
  const provider = createR2StorageProvider({
    config,
    client,
    getSignedUrl: async (_client, command, options) => {
      assert.equal(command.input.IfNoneMatch, "*");
      assert.equal(options.expiresIn, 900);
      return "https://upload.example/presigned";
    },
  });

  assert.equal(provider.resolvePublicUrl("products/vase/model.glb"), "https://assets.example.com/base/products/vase/model.glb");
  assert.equal(await provider.exists("products/vase/model.glb"), true);
  const inspection = await provider.inspect("products/vase/model.glb");
  assert.deepEqual(inspection, {
    key: "products/vase/model.glb",
    extension: ".glb",
    mimeType: "model/gltf-binary",
    sizeBytes: 123,
    lastModified: null,
    etag: "etag-value",
    checksum: "checksum",
  });
  assert.deepEqual(await provider.readHeader("products/vase/model.glb", 3), Buffer.from([1, 2, 3]));
  assert.equal(commands.at(-1).input.Range, "bytes=0-2");
  assert.deepEqual(await provider.readRange("products/vase/model.glb", 20, 3), Buffer.from([1, 2, 3]));
  assert.equal(commands.at(-1).input.Range, "bytes=20-22");
  const upload = await provider.createPresignedUpload({
    key: "products/vase/model.glb",
    contentType: "model/gltf-binary",
    expiresIn: 900,
  });
  assert.equal(upload.headers["If-None-Match"], "*");
  await provider.promoteObject("uploads/asset/source.glb", "products/vase/promoted.glb", {
    sourceIdentity: { etag: "etag-value", sizeBytes: 3 },
    deleteSource: true,
  });
  assert.equal(commands.at(-3).constructor.name, "GetObjectCommand");
  assert.equal(commands.at(-2).constructor.name, "PutObjectCommand");
  assert.equal(commands.at(-2).input.Key, "products/vase/promoted.glb");
  assert.equal(commands.at(-2).input.IfNoneMatch, "*");
  assert.equal(commands.at(-1).constructor.name, "DeleteObjectCommand");
});

test("R2 provider maps missing and SDK failures without leaking raw errors", async () => {
  const missing = createR2StorageProvider({
    config,
    client: { send: async () => { const error = new Error("raw"); error.name = "NotFound"; throw error; } },
  });
  assert.equal(await missing.exists("missing.glb"), false);
  await assert.rejects(() => missing.inspect("missing.glb"), (error) => error.code === "STORAGE_OBJECT_MISSING");

  const failed = createR2StorageProvider({
    config,
    client: { send: async () => { throw new Error("secret raw SDK message"); } },
  });
  await assert.rejects(
    () => failed.inspect("failed.glb"),
    (error) => error.code === "STORAGE_OPERATION_FAILED" && !error.message.includes("secret"),
  );
});

test("R2 server-side writes can atomically refuse an existing destination", async () => {
  let observed;
  const provider = createR2StorageProvider({
    config,
    client: {
      async send(command) {
        observed = command;
        const error = new Error("already exists");
        error.$metadata = { httpStatusCode: 412 };
        throw error;
      },
    },
  });
  await assert.rejects(
    () => provider.putObject("user-content/avatars/user/final.webp", Buffer.from("avatar"), "image/webp", { ifNoneMatch: true }),
    (error) => error.code === "STORAGE_OBJECT_ALREADY_EXISTS",
  );
  assert.equal(observed.input.IfNoneMatch, "*");
});

test("R2 HEAD forwards the caller AbortSignal to the SDK", async () => {
  const controller = new AbortController();
  const provider = createR2StorageProvider({
    config,
    client: {
      async send(command, options) {
        assert.equal(command.constructor.name, "HeadObjectCommand");
        assert.equal(options.abortSignal, controller.signal);
        return { ContentLength: 1, ContentType: "application/octet-stream", ETag: '"etag"' };
      },
    },
  });
  assert.equal((await provider.inspect("models/abort.glb", { signal: controller.signal })).etag, "etag");
});

test("R2 promotion atomically refuses a destination created during promotion", async () => {
  const commands = [];
  const provider = createR2StorageProvider({
    config,
    client: {
      async send(command) {
        commands.push(command);
        if (command.constructor.name === "GetObjectCommand") {
          return { Body: Buffer.from("source"), ContentLength: 6, ContentType: "application/octet-stream" };
        }
        if (command.constructor.name === "PutObjectCommand") {
          assert.equal(command.input.IfNoneMatch, "*");
          const error = new Error("destination appeared after source read");
          error.name = "PreconditionFailed";
          error.$metadata = { httpStatusCode: 412 };
          throw error;
        }
        throw new Error("source delete must not run after collision");
      },
    },
  });

  await assert.rejects(
    () => provider.promoteObject("uploads/source.glb", "models/existing.glb", {
      sourceIdentity: { etag: "source-etag", sizeBytes: 6 },
    }),
    (error) => error.code === "STORAGE_OBJECT_ALREADY_EXISTS",
  );
  assert.deepEqual(commands.map((command) => command.constructor.name), ["GetObjectCommand", "PutObjectCommand"]);
});

test("R2 upload-session promotion fences the source generation and preserves staging", async () => {
  const commands = [];
  const provider = createR2StorageProvider({
    config,
    client: {
      async send(command) {
        commands.push(command);
        if (command.constructor.name === "GetObjectCommand") {
          assert.equal(command.input.IfMatch, '"source-etag"');
          return { Body: Buffer.from("source"), ContentLength: 6, ContentType: "application/octet-stream" };
        }
        if (command.constructor.name === "PutObjectCommand") return {};
        throw new Error("staging delete must be deferred to the post-capability sweeper");
      },
    },
  });

  await provider.promoteObject("uploads/source.glb", "models/final.glb", {
    sourceIdentity: { etag: "source-etag", sizeBytes: 6 },
    deleteSource: false,
  });
  assert.deepEqual(commands.map((command) => command.constructor.name), ["GetObjectCommand", "PutObjectCommand"]);
});

test("R2 upload-session promotion rejects a changed source before writing final", async () => {
  const commands = [];
  const provider = createR2StorageProvider({
    config,
    client: {
      async send(command) {
        commands.push(command);
        const error = new Error("source changed");
        error.name = "PreconditionFailed";
        error.$metadata = { httpStatusCode: 412 };
        throw error;
      },
    },
  });

  await assert.rejects(
    provider.promoteObject("uploads/source.glb", "models/final.glb", {
      sourceIdentity: { etag: "validated-etag", sizeBytes: 6 },
      deleteSource: false,
    }),
    (error) => error.code === "STORAGE_OBJECT_GENERATION_CHANGED",
  );
  assert.deepEqual(commands.map((command) => command.constructor.name), ["GetObjectCommand"]);
});

test("R2 generic write capabilities cannot enter the cleanup quarantine namespace", async () => {
  const provider = createR2StorageProvider({
    config,
    client: { send: async () => { throw new Error("storage must not be called"); } },
    getSignedUrl: async () => { throw new Error("presigner must not be called"); },
  });
  const operationId = randomUUID();
  const quarantineKey = `cleanup-quarantine/${operationId}/models/source.glb`;
  await assert.rejects(
    provider.createPresignedUpload({ key: quarantineKey, contentType: "model/gltf-binary", expiresIn: 60 }),
    /quarantine writes/i,
  );
  await assert.rejects(
    provider.createPresignedRead({ key: quarantineKey, expiresIn: 60 }),
    /quarantine writes/i,
  );
  await assert.rejects(
    provider.promoteObject("uploads/source.glb", quarantineKey, { sourceIdentity: { etag: "etag", sizeBytes: 1 } }),
    /quarantine writes/i,
  );
  assert.throws(() => provider.resolvePublicUrl(`Cleanup-Quarantine/${operationId}/models/source.glb`), /quarantine writes/i);
});

test("R2 cleanup quarantine streams an exact generation and verifies destination bytes", async () => {
  const commands = [];
  const sourceBody = Buffer.from("source bytes");
  let quarantinedBody = null;
  const operationId = randomUUID();
  const sourceKey = "models/source.glb";
  const quarantineKey = `cleanup-quarantine/${operationId}/${sourceKey}`;
  const provider = createR2StorageProvider({
    config,
    client: {
      async send(command) {
        commands.push(command);
        if (command.constructor.name === "GetObjectCommand" && command.input.Key === sourceKey) {
          assert.equal(command.input.IfMatch, '"source-etag"');
          return {
            Body: Readable.from([sourceBody]),
            ContentLength: sourceBody.length,
            ContentType: "model/gltf-binary",
            Metadata: { purpose: "test" },
          };
        }
        if (command.constructor.name === "PutObjectCommand") {
          assert.equal(command.input.Key, quarantineKey);
          assert.equal(command.input.IfNoneMatch, "*");
          const chunks = [];
          for await (const chunk of command.input.Body) chunks.push(Buffer.from(chunk));
          quarantinedBody = Buffer.concat(chunks);
          return { ETag: '"quarantine-etag"' };
        }
        if (command.constructor.name === "GetObjectCommand" && command.input.Key === quarantineKey) {
          assert.equal(command.input.IfMatch, '"quarantine-etag"');
          return { Body: Readable.from([quarantinedBody]), ContentLength: quarantinedBody.length };
        }
        throw new Error("unexpected storage command");
      },
    },
  });

  const result = await provider.quarantineObject(sourceKey, quarantineKey, {
    sourceIdentity: { etag: "source-etag", sizeBytes: sourceBody.length },
  });
  assert.deepEqual(commands.map((command) => command.constructor.name), [
    "GetObjectCommand",
    "PutObjectCommand",
    "GetObjectCommand",
  ]);
  assert.deepEqual(quarantinedBody, sourceBody);
  assert.equal(result.checksum, `sha256:${createHash("sha256").update(sourceBody).digest("hex")}`);
  assert.equal(result.etag, "quarantine-etag");
  assert.equal(provider.capabilities.verifiedQuarantine, true);
});

test("R2 cleanup quarantine requires lowercase exact source-key mapping", async () => {
  const operationId = randomUUID();
  const sourceKey = "models/source.glb";
  const provider = createR2StorageProvider({
    config,
    client: { send: async () => { throw new Error("storage must not be called"); } },
  });
  for (const destinationKey of [
    `Cleanup-Quarantine/${operationId}/${sourceKey}`,
    `cleanup-quarantine/${operationId}/models/wrong.glb`,
  ]) {
    await assert.rejects(
      provider.quarantineObject(sourceKey, destinationKey, { sourceIdentity: { etag: "etag", sizeBytes: 1 } }),
      /quarantine destination/,
    );
  }
});

test("R2 cleanup quarantine reconciles an exact destination after a lost PUT response", async () => {
  const sourceBody = Buffer.from("ambiguous copy");
  let destinationBody;
  let sourceReads = 0;
  const operationId = randomUUID();
  const sourceKey = "models/ambiguous.glb";
  const quarantineKey = `cleanup-quarantine/${operationId}/${sourceKey}`;
  const provider = createR2StorageProvider({
    config,
    client: {
      async send(command) {
        if (command.constructor.name === "GetObjectCommand" && command.input.Key === sourceKey) {
          sourceReads += 1;
          return {
            Body: Readable.from([sourceBody]), ContentLength: sourceBody.length,
            ContentType: "model/gltf-binary", ETag: '"source-etag"',
          };
        }
        if (command.constructor.name === "PutObjectCommand") {
          const chunks = [];
          for await (const chunk of command.input.Body) chunks.push(Buffer.from(chunk));
          destinationBody = Buffer.concat(chunks);
          throw new Error("response lost");
        }
        if (command.constructor.name === "GetObjectCommand" && command.input.Key === quarantineKey) {
          return {
            Body: Readable.from([destinationBody]), ContentLength: destinationBody.length,
            ETag: '"existing-etag"',
          };
        }
        throw new Error("unexpected storage command");
      },
    },
  });

  const result = await provider.quarantineObject(sourceKey, quarantineKey, {
    sourceIdentity: { etag: "source-etag", sizeBytes: sourceBody.length },
  });
  assert.equal(sourceReads, 2);
  assert.equal(result.etag, "existing-etag");
  assert.equal(result.checksum, `sha256:${createHash("sha256").update(sourceBody).digest("hex")}`);
});

test("R2 cleanup quarantine refuses a conflicting destination after a lost PUT response", async () => {
  const sourceBody = Buffer.from("approved bytes");
  const conflictingBody = Buffer.from("changed! bytes");
  const operationId = randomUUID();
  const sourceKey = "models/conflict.glb";
  const quarantineKey = `cleanup-quarantine/${operationId}/${sourceKey}`;
  const provider = createR2StorageProvider({
    config,
    client: {
      async send(command) {
        if (command.constructor.name === "GetObjectCommand" && command.input.Key === sourceKey) {
          return { Body: Readable.from([sourceBody]), ContentLength: sourceBody.length, ETag: '"source-etag"' };
        }
        if (command.constructor.name === "PutObjectCommand") {
          for await (const _chunk of command.input.Body) { /* simulate committed request bytes */ }
          throw new Error("response lost");
        }
        if (command.constructor.name === "GetObjectCommand" && command.input.Key === quarantineKey) {
          return { Body: Readable.from([conflictingBody]), ContentLength: conflictingBody.length, ETag: '"conflict"' };
        }
        throw new Error("unexpected storage command");
      },
    },
  });
  await assert.rejects(
    provider.quarantineObject(sourceKey, quarantineKey, {
      sourceIdentity: { etag: "source-etag", sizeBytes: sourceBody.length },
    }),
    (error) => error.code === "STORAGE_OBJECT_ALREADY_EXISTS",
  );
});

test("R2 provider exposes one bounded listing page with an opaque continuation cursor", async () => {
  const commands = [];
  const responses = [
    {
      Contents: [
        { Key: "uploads/a/one.glb", Size: 10, LastModified: new Date("2026-08-01T00:00:00Z") },
        { Key: "uploads/a/two.glb", Size: 20, LastModified: new Date("2026-08-02T00:00:00Z") },
      ],
      NextContinuationToken: "opaque-next-token",
      IsTruncated: true,
    },
    {
      Contents: [{ Key: "uploads/b/three.glb", Size: 30 }],
      IsTruncated: false,
    },
  ];
  const provider = createR2StorageProvider({
    config,
    client: {
      async send(command) {
        commands.push(command);
        return responses.shift();
      },
    },
  });

  const first = await provider.listObjectsPage("uploads/", { maxKeys: 2 });
  assert.deepEqual(first, {
    objects: [
      { key: "uploads/a/one.glb", size: 10, lastModified: new Date("2026-08-01T00:00:00Z") },
      { key: "uploads/a/two.glb", size: 20, lastModified: new Date("2026-08-02T00:00:00Z") },
    ],
    nextCursor: "opaque-next-token",
    complete: false,
  });
  assert.equal(commands[0].input.MaxKeys, 2);
  assert.equal(commands[0].input.ContinuationToken, undefined);

  const second = await provider.listObjectsPage("uploads/", {
    maxKeys: 2,
    cursor: first.nextCursor,
  });
  assert.equal(commands[1].input.ContinuationToken, "opaque-next-token");
  assert.deepEqual(second.objects.map((object) => object.key), ["uploads/b/three.glb"]);
  assert.equal(second.nextCursor, null);
  assert.equal(second.complete, true);
});

test("development public R2 provider inspects and reads assets without private credentials", async () => {
  const provider = createPublicR2StorageProvider({
    config: { publicBaseUrl: "https://assets.example.com" },
    fetchImpl: async (_url, options = {}) => {
      if (options.method === "HEAD") {
        return new Response(null, {
          status: 200,
          headers: {
            "content-length": "12",
            "content-type": "model/gltf-binary",
            etag: '"etag-value"',
          },
        });
      }
      return new Response(Buffer.from("glTF"), { status: 206 });
    },
  });

  assert.equal(provider.name, "r2");
  assert.equal(provider.capabilities.directUpload, false);
  assert.equal(await provider.exists("public/products/chair/model/original.glb"), true);
  assert.equal(
    (await provider.inspect("public/products/chair/model/original.glb")).sizeBytes,
    12,
  );
  assert.deepEqual(
    await provider.readHeader("public/products/chair/model/original.glb", 4),
    Buffer.from("glTF"),
  );
});
