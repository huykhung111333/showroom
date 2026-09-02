import { createHmac } from "node:crypto";

import { ApiError } from "../middleware/errors.js";

export const GOOGLE_IDENTITY_TOMBSTONE_TTL_MS = 90 * 24 * 60 * 60 * 1000;

export function hashGoogleSubject(subject, secret) {
  return createHmac("sha256", secret).update(subject).digest("base64url");
}

export async function assertGoogleSubjectAvailable(subject, config, client, now = new Date()) {
  const hashes = tombstoneKeys(config).map(({ keyVersion, secret }) => ({
    keyVersion,
    subjectHash: hashGoogleSubject(subject, secret),
  }));
  await client.closedGoogleIdentityTombstone.deleteMany({ where: { expiresAt: { lte: now } } });
  const tombstone = await client.closedGoogleIdentityTombstone.findFirst({
    where: { OR: hashes },
  });
  if (tombstone?.expiresAt > now) {
    throw new ApiError(409, "This Google account was recently closed. Please try again later.");
  }
}

export function googleSubjectTombstoneData(subject, config, now = new Date()) {
  const [{ keyVersion, secret }] = tombstoneKeys(config);
  return {
    keyVersion,
    subjectHash: hashGoogleSubject(subject, secret),
    expiresAt: new Date(now.getTime() + GOOGLE_IDENTITY_TOMBSTONE_TTL_MS),
  };
}

function tombstoneKeys(config) {
  if (Array.isArray(config?.tombstoneKeys) && config.tombstoneKeys.length) return config.tombstoneKeys;
  return [{ keyVersion: "legacy", secret: config.tombstoneSecret }];
}
