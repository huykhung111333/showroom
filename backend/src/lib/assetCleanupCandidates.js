import { createHash } from "node:crypto";
import { canonicalJson } from "./canonicalJson.js";

export function buildCleanupJournalCandidates(candidates) {
  return [
    ...candidates.assetRows.map((item) => ({
      candidateType: "ASSET_ROW",
      candidateIdentity: item.assetId,
      cleanupUnitIdentity: `asset:${item.assetId}`,
    })),
    ...candidates.finalObjects.map((item) => ({
      candidateType: "FINAL_OBJECT",
      candidateIdentity: item.key,
      cleanupUnitIdentity: item.assetId ? `asset:${item.assetId}` : `final:${item.key}`,
    })),
    ...candidates.stagingObjects.map((item) => ({
      candidateType: "STAGING_OBJECT",
      candidateIdentity: item.key,
      cleanupUnitIdentity: item.assetId
        ? `asset:${item.assetId}`
        : item.uploadSessionId
          ? `session:${item.uploadSessionId}`
          : `staging:${item.key}`,
    })),
  ];
}

export function digestCleanupJournalCandidates(candidates) {
  const canonicalCandidates = candidates
    .map(({ candidateType, candidateIdentity, cleanupUnitIdentity }) => ({
      candidateType,
      candidateIdentity,
      cleanupUnitIdentity,
    }))
    .sort((left, right) => compareCodeUnits(candidateKey(left), candidateKey(right)));
  return `sha256:${createHash("sha256").update(canonicalJson(canonicalCandidates)).digest("hex")}`;
}

export function countCleanupUnits(candidates) {
  return new Set(candidates.map(({ cleanupUnitIdentity }) => cleanupUnitIdentity)).size;
}

function candidateKey(candidate) {
  return `${candidate.candidateType}\u0000${candidate.candidateIdentity}\u0000${candidate.cleanupUnitIdentity}`;
}

function compareCodeUnits(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}
