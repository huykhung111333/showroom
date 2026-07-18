const TRANSITIONS = Object.freeze({
  PENDING: new Set(["PROCESSING", "EXPIRED", "CANCELED"]),
  PROCESSING: new Set(["COMPLETED", "FAILED"]),
  COMPLETED: new Set(),
  FAILED: new Set(),
  EXPIRED: new Set(),
  CANCELED: new Set(),
});

export const PROFILE_AVATAR_UPLOAD_TTL_MS = 15 * 60 * 1000;
export const PROFILE_AVATAR_STAGING_CLEANUP_AGE_MS = 24 * 60 * 60 * 1000;

export function canTransitionProfileAvatarUpload(from, to) {
  return TRANSITIONS[from]?.has(to) ?? false;
}

export function assertProfileAvatarUploadTransition(from, to) {
  if (!canTransitionProfileAvatarUpload(from, to)) {
    throw new Error(`Illegal profile avatar upload transition: ${from} -> ${to}`);
  }
}
