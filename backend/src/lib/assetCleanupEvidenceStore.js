import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { lstatSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { canonicalJson } from "./canonicalJson.js";

const REPOSITORY_ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const MAX_RECORD_BYTES = 64 * 1024;
const SENSITIVE_KEY = /authorization|api.?key|cookie|credential|password|presigned|secret|token|url/i;
const appendSchema = z.object({
  operationId: z.string().uuid(),
  recordId: z.string().uuid(),
  recordType: z.enum(["APPROVAL", "JOURNAL_EVENT", "RESULT", "ROLLBACK"]),
  payload: z.unknown(),
}).strict();

export function createLocalCleanupEvidenceStore({
  root,
  environment,
  repositoryRoot = REPOSITORY_ROOT,
} = {}) {
  if (!["development", "local", "staging"].includes(environment)) {
    throw new Error("Local cleanup evidence is not a production authority");
  }
  if (!path.isAbsolute(root ?? "")) throw new Error("Cleanup evidence root must be absolute");
  const requestedRoot = path.resolve(root);
  if (isWithin(path.resolve(repositoryRoot), requestedRoot)) {
    throw new Error("Cleanup evidence must stay outside the repository");
  }
  if (lstatSync(requestedRoot).isSymbolicLink()) {
    throw new Error("Cleanup evidence root cannot be a symbolic link");
  }
  const resolvedRoot = realpathSync(requestedRoot);
  const resolvedRepositoryRoot = realpathSync(path.resolve(repositoryRoot));
  if (isWithin(resolvedRepositoryRoot, resolvedRoot)) {
    throw new Error("Cleanup evidence must stay outside the repository");
  }

  return Object.freeze({
    kind: "local-create-only",
    async append(input) {
      const parsed = appendSchema.parse(input);
      assertNoSensitiveEvidence(parsed.payload);
      const unsigned = {
        schemaVersion: 2,
        environment,
        operationId: parsed.operationId,
        recordId: parsed.recordId,
        recordType: parsed.recordType,
        payload: parsed.payload,
      };
      const unsignedBody = canonicalJson(unsigned);
      if (Buffer.byteLength(unsignedBody) > MAX_RECORD_BYTES) {
        throw new Error("Cleanup evidence record exceeds the size limit");
      }
      const digest = `sha256:${createHash("sha256").update(unsignedBody).digest("hex")}`;
      const body = `${canonicalJson({ ...unsigned, digest })}\n`;
      const directory = path.join(resolvedRoot, parsed.operationId);
      const outputPath = path.join(directory, `${parsed.recordId}.json`);
      await mkdir(directory, { recursive: true, mode: 0o700 });
      await assertPrivateDirectory(directory, resolvedRoot);
      try {
        await writeFile(outputPath, body, { encoding: "utf8", flag: "wx", mode: 0o600 });
      } catch (error) {
        if (error?.code === "EEXIST") {
          return verifyEvidenceRecord(outputPath, unsigned, digest, body);
        }
        throw error;
      }
      return verifyEvidenceRecord(outputPath, unsigned, digest, body);
    },
  });
}

async function verifyEvidenceRecord(outputPath, unsigned, digest, expectedBody) {
  const details = await lstat(outputPath);
  if (!details.isFile() || details.isSymbolicLink()) {
    throw new Error("Cleanup evidence readback verification failed");
  }
  const storedBody = await readFile(outputPath, "utf8");
  if (storedBody !== expectedBody) throw new Error("Cleanup evidence idempotency conflict");
  const readback = JSON.parse(storedBody);
  const readbackDigest = `sha256:${createHash("sha256")
    .update(canonicalJson(unsignedFrom(readback)))
    .digest("hex")}`;
  if (readback.digest !== digest || readbackDigest !== digest
    || canonicalJson(unsignedFrom(readback)) !== canonicalJson(unsigned)) {
    throw new Error("Cleanup evidence readback verification failed");
  }
  return { path: outputPath, digest };
}

async function assertPrivateDirectory(directory, root) {
  const details = await lstat(directory);
  if (!details.isDirectory() || details.isSymbolicLink()) {
    throw new Error("Cleanup evidence directory cannot be a symbolic link");
  }
  const resolvedDirectory = await realpath(directory);
  if (!isWithin(root, resolvedDirectory) || resolvedDirectory !== path.resolve(directory)) {
    throw new Error("Cleanup evidence directory escaped its configured root");
  }
}

function unsignedFrom(value) {
  const { digest: _digest, ...unsigned } = value;
  return unsigned;
}

function assertNoSensitiveEvidence(value, key = "payload") {
  if (SENSITIVE_KEY.test(key)) throw new Error("Cleanup evidence contains a sensitive field");
  if (typeof value === "string" && /https?:\/\//i.test(value)) {
    throw new Error("Cleanup evidence contains a sensitive value");
  }
  if (Array.isArray(value)) {
    value.forEach((item) => assertNoSensitiveEvidence(item));
  } else if (value && typeof value === "object") {
    Object.entries(value).forEach(([childKey, child]) => assertNoSensitiveEvidence(child, childKey));
  }
}

function isWithin(root, candidate) {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}
