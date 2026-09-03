export const ASSET_CLEANUP_CANDIDATE_TYPES = Object.freeze({
  ASSET_ROW: "ASSET_ROW",
  FINAL_OBJECT: "FINAL_OBJECT",
  STAGING_OBJECT: "STAGING_OBJECT",
});

const STEP_SEQUENCES = Object.freeze({
  [ASSET_CLEANUP_CANDIDATE_TYPES.ASSET_ROW]: Object.freeze([
    "REGISTERED",
    "PRECONDITIONS_VERIFIED",
    "DATABASE_DELETE_VERIFIED",
  ]),
  [ASSET_CLEANUP_CANDIDATE_TYPES.FINAL_OBJECT]: Object.freeze([
    "REGISTERED",
    "PRECONDITIONS_VERIFIED",
    "QUARANTINE_VERIFIED",
    "STORAGE_DELETE_VERIFIED",
  ]),
  [ASSET_CLEANUP_CANDIDATE_TYPES.STAGING_OBJECT]: Object.freeze([
    "REGISTERED",
    "PRECONDITIONS_VERIFIED",
    "STORAGE_DELETE_VERIFIED",
  ]),
});

const CONTROL_EVENTS = new Set(["FAILED", "RESUME_REQUESTED", "COMPLETED"]);

export function reduceCleanupJournal(candidateType, events) {
  const steps = STEP_SEQUENCES[candidateType];
  if (!steps) throw new Error("Unknown cleanup candidate type");
  if (!Array.isArray(events)) throw new Error("Cleanup journal events must be an array");

  let stepIndex = -1;
  let failed = false;
  let completed = false;

  for (const event of events) {
    const eventType = event?.eventType;
    if (typeof eventType !== "string") throw new Error("Cleanup journal event type is required");
    if (completed) throw new Error("Completed cleanup journal is terminal");

    if (eventType === "FAILED") {
      if (stepIndex < 0 || failed) throw new Error("FAILED requires an active cleanup candidate");
      failed = true;
      continue;
    }
    if (eventType === "RESUME_REQUESTED") {
      if (!failed) throw new Error("RESUME_REQUESTED requires a failed cleanup candidate");
      failed = false;
      continue;
    }
    if (failed) throw new Error("Failed cleanup candidate requires RESUME_REQUESTED");
    if (eventType === "COMPLETED") {
      if (stepIndex !== steps.length - 1) {
        throw new Error(`COMPLETED requires ${steps.at(-1)}`);
      }
      completed = true;
      continue;
    }
    if (CONTROL_EVENTS.has(eventType)) throw new Error("Invalid cleanup control event");

    const expected = steps[stepIndex + 1];
    if (eventType !== expected) {
      throw new Error(`Cleanup journal expected ${expected ?? "COMPLETED"}`);
    }
    stepIndex += 1;
  }

  const lastVerifiedStep = stepIndex >= 0 ? steps[stepIndex] : null;
  return {
    state: completed ? "COMPLETED" : (lastVerifiedStep ?? "PLANNED"),
    lastVerifiedStep,
    failed,
  };
}
