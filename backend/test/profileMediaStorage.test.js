import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createProfileMediaStorage, PROFILE_MEDIA_MAX_BYTES } from "../src/lib/profileMediaStorage.js";
import { localStorageProvider } from "../src/lib/storageProviders/localStorageProvider.js";
import { createPublicR2StorageProvider } from "../src/lib/storageProviders/publicR2StorageProvider.js";
import { createR2StorageProvider } from "../src/lib/storageProviders/r2StorageProvider.js";

const r2Config = {
  accountId: "account-id",
  bucketName: "private-profile-media",
  accessKeyId: "placeholder",
  secretAccessKey: "placeholder",
  publicBaseUrl: "https://public-assets.example.com",
};

test("R2 profile media exposes private capabilities and signs GET for exactly 300 seconds", async () => {
  const commands = [];
  const provider = createR2StorageProvider({
    config: r2Config,
    client: { send: async (command) => { commands.push(command); return {}; } },
    getSignedUrl: async (_client, command, options) => {
      assert.equal(command.constructor.name, "GetObjectCommand");
      assert.deepEqual(command.input, {
        Bucket: "private-profile-media",
        Key: "user-content/avatars/user-1/current.webp",
      });
      assert.equal(options.expiresIn, 300);
      return "https://private-r2.example/presigned-get";
    },
  });
  const storage = createProfileMediaStorage(provider);

  assert.deepEqual(storage.capabilities, {
    profileMediaWrite: true,
    signedRead: true,
    authenticatedRead: false,
    safeProfileMediaDelete: false,
  });
  assert.deepEqual(
    await storage.createPresignedRead("user-content/avatars/user-1/current.webp"),
    {
      url: "https://private-r2.example/presigned-get",
      method: "GET",
      headers: {},
      expiresIn: 300,
    },
  );
  assert.equal(commands.length, 0, "presigning must not fetch the object or expose a public URL");
  await assert.rejects(
    () => storage.deleteObject("user-content/avatars/user-1/current.webp"),
    /not available/i,
  );
  assert.equal(commands.length, 0, "unsafe R2 cleanup must fail before DeleteObject");
  assert.equal("resolvePublicUrl" in storage, false);
});

test("R2 profile media rejects an object above the 5 MiB bound before GET", async () => {
  const commands = [];
  const provider = createR2StorageProvider({
    config: r2Config,
    client: {
      async send(command) {
        commands.push(command);
        if (command.constructor.name === "HeadObjectCommand") {
          return { ContentLength: PROFILE_MEDIA_MAX_BYTES + 1, ContentType: "image/png" };
        }
        throw new Error("GET must not run for an oversized object");
      },
    },
  });

  await assert.rejects(
    () => createProfileMediaStorage(provider).readObject("user-content/avatar-uploads/user-1/upload/source.png"),
    (error) => error.code === "STORAGE_OPERATION_FAILED" && !error.message.includes("source.png"),
  );
  assert.deepEqual(commands.map((command) => command.constructor.name), ["HeadObjectCommand"]);
});

test("R2 profile media reads bounded bytes and promotes without exposing an unsafe delete", async () => {
  const commands = [];
  const provider = createR2StorageProvider({
    config: r2Config,
    client: {
      async send(command) {
        commands.push(command);
        if (command.constructor.name === "HeadObjectCommand") {
          if (command.input.Key === "user-content/avatars/user-1/version.webp") {
            const error = new Error("missing");
            error.name = "NotFound";
            throw error;
          }
          return { ContentLength: 4, ContentType: "image/png" };
        }
        if (command.constructor.name === "GetObjectCommand") {
          return {
            Body: { transformToByteArray: async () => new Uint8Array([1, 2, 3, 4]) },
            ContentLength: 4,
            ContentType: "image/png",
          };
        }
        return {};
      },
    },
  });
  const storage = createProfileMediaStorage(provider);
  const staged = "user-content/avatar-uploads/user-1/upload/source.png";
  const final = "user-content/avatars/user-1/version.webp";

  assert.deepEqual(await storage.putObject(staged, Buffer.from([1, 2, 3, 4]), "image/png"), {
    key: staged,
    contentType: "image/png",
    sizeBytes: 4,
  });
  assert.deepEqual(await storage.readObject(staged), {
    key: staged,
    body: Buffer.from([1, 2, 3, 4]),
    contentType: "image/png",
    sizeBytes: 4,
  });
  await storage.promoteObject(staged, final, {
    sourceIdentity: { etag: "source-etag", sizeBytes: 4 },
    deleteSource: false,
  });
  await assert.rejects(() => storage.deleteObject(final), /not available/i);
  assert.deepEqual(commands.map((command) => command.constructor.name), [
    "PutObjectCommand",
    "HeadObjectCommand",
    "GetObjectCommand",
    "GetObjectCommand",
    "PutObjectCommand",
  ]);
});

test("local profile media uses authenticated reads and supports stage, promote, and delete", async (t) => {
  const id = randomUUID();
  const staged = `user-content/avatar-uploads/test/${id}/source.png`;
  const final = `user-content/avatars/test/${id}.webp`;
  t.after(async () => {
    await localStorageProvider.deleteObject(staged);
    await localStorageProvider.deleteObject(final);
  });
  const storage = createProfileMediaStorage(localStorageProvider);

  assert.deepEqual(storage.capabilities, {
    profileMediaWrite: true,
    signedRead: false,
    authenticatedRead: true,
    safeProfileMediaDelete: true,
  });
  await storage.putObject(staged, Buffer.from("avatar"), "image/png");
  assert.equal((await storage.readObject(staged)).body.toString(), "avatar");
  await storage.promoteObject(staged, final);
  assert.equal(await localStorageProvider.exists(staged), false);
  assert.equal((await storage.readObject(final)).body.toString(), "avatar");
  await storage.deleteObject(final);
  await storage.deleteObject(final);
  assert.equal(await localStorageProvider.exists(final), false);
  await assert.rejects(() => storage.createPresignedRead(final), /not available/i);
  assert.equal("resolvePublicUrl" in storage, false);
});

test("local profile media rejects files above 5 MiB before returning bytes", async (t) => {
  const key = `user-content/avatar-uploads/test/${randomUUID()}/oversized.png`;
  t.after(() => localStorageProvider.deleteObject(key));
  await localStorageProvider.putObject(key, Buffer.alloc(PROFILE_MEDIA_MAX_BYTES + 1), "image/png");

  await assert.rejects(
    () => createProfileMediaStorage(localStorageProvider).readObject(key),
    (error) => error.code === "STORAGE_OPERATION_FAILED" && !error.message.includes(key),
  );
});

test("public-read-only R2 fails closed for profile media and never resolves a public avatar URL", async () => {
  let fetchCalls = 0;
  const provider = createPublicR2StorageProvider({
    config: { publicBaseUrl: "https://public-assets.example.com" },
    fetchImpl: async () => {
      fetchCalls += 1;
      throw new Error("profile media must not call the public R2 origin");
    },
  });
  const storage = createProfileMediaStorage(provider);

  assert.deepEqual(storage.capabilities, {
    profileMediaWrite: false,
    signedRead: false,
    authenticatedRead: false,
    safeProfileMediaDelete: false,
  });
  await assert.rejects(() => storage.putObject("user-content/avatar.webp", Buffer.from("x")), /not available/i);
  await assert.rejects(() => storage.createPresignedRead("user-content/avatar.webp"), /not available/i);
  assert.equal(fetchCalls, 0);
  assert.equal("resolvePublicUrl" in storage, false);
});
