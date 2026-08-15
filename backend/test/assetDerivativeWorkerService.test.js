import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { processAssetDerivativeJob } from "../src/lib/assetDerivativeWorkerService.js";

const sourceBody = Buffer.from("source-glb-body");
const outputBody = Buffer.from("smaller-derived-glb");
const sourceSha256 = createHash("sha256").update(sourceBody).digest("hex");
const outputSha256 = createHash("sha256").update(outputBody).digest("hex");

test("worker processing publishes only a content-addressed derivative and activates its fenced artifact", async () => {
  let published = null;
  let activated = null;
  const storage = {
    resolvePublicUrl(key) { return `https://cdn.example/${key}`; },
    async downloadToFile(key, destinationPath) {
      const body = key === "models/source.glb" ? sourceBody : published.body;
      await writeFile(destinationPath, body);
      return {
        sizeBytes: body.length,
        sha256: createHash("sha256").update(body).digest("hex"),
        metadata: key === "models/source.glb" ? {} : published.metadata,
      };
    },
    async hashObject() { return { sizeBytes: sourceBody.length, sha256: sourceSha256 }; },
    async putFile(key, filePath, _contentType, options) {
      published = { key, body: await readFile(filePath), metadata: options.metadata };
      return { key, sizeBytes: published.body.length };
    },
  };
  const result = await processAssetDerivativeJob({
    id: "job-1",
    claimToken: "claim-1",
    tier: "BALANCED",
    recipeVersion: 1,
    sourceFingerprint: sourceSha256,
    sourceAsset: {
      id: "asset-1",
      key: "models/source.glb",
      sizeBytes: BigInt(sourceBody.length),
      contentSha256: sourceSha256,
    },
  }, {
    storage,
    verifyPublic: async ({ expectedSha256 }) => ({ sha256: expectedSha256 }),
    transform: async ({ outputPath }) => {
      await writeFile(outputPath, outputBody);
      return {
        recipe: { recipeVersion: 1, maxTextureDimension: 2048 },
        before: { totalTexturePixels: 100 },
        after: { totalTexturePixels: 25 },
      };
    },
    inspectCandidate: async () => ({
      errors: [],
      mimeType: "model/gltf-binary",
      sizeBytes: outputBody.length,
      contentSha256: outputSha256,
      checksum: null,
      metadata: { modelComplexity: { schemaVersion: 1 } },
    }),
    heartbeat: async () => true,
    createArtifact: async ({ artifact }) => ({ id: "output-1", ...artifact }),
    recordInspection: async () => true,
    markReady: async (args) => { activated = args; return true; },
    heartbeatIntervalMs: 0,
    maxInputBytes: 1024,
    maxOutputBytes: 1024,
  });

  assert.equal(published.body.equals(outputBody), true);
  assert.match(published.key, new RegExp(`^models/derived/asset-1/balanced-r1-${sourceSha256.slice(0, 12)}-${outputSha256.slice(0, 12)}-v1\\.glb$`));
  assert.notEqual(published.key, "models/source.glb");
  assert.equal(published.metadata.outputsha256, outputSha256);
  assert.equal(activated.outputAssetId, "output-1");
  assert.equal(result.outputSha256, outputSha256);
});
