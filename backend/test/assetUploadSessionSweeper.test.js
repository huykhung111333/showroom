import assert from "node:assert/strict";
import test from "node:test";

const {
  computeUploadSessionCleanupDeadline,
  reconcileTerminalUploadSession,
  runAssetUploadSessionSweep,
} = await import("../src/lib/assetUploadSessionSweeper.js");

const NOW = new Date("2027-01-01T00:00:00.000Z");
const minute = (value) => new Date(NOW.getTime() + value * 60_000);

function session(overrides = {}) {
  return {
    id: "session-1",
    status: "EXPIRED",
    stagingKey: "uploads/sessions/session-1/models/chair.glb",
    assetId: null,
    expiresAt: minute(-60),
    capabilityExpiresAt: minute(-30),
    cleanupHold: false,
    recoveryRequired: false,
    stagingAbsentAt: null,
    resurrectionCheckDueAt: null,
    resurrectionCheckedAt: null,
    ...overrides,
  };
}

function clientFor(row) {
  return {
    assetUploadSession: {
      updateMany: async ({ where, data }) => {
        if (where.id !== row.id) return { count: 0 };
        if (where.updatedAt && row.updatedAt?.getTime() !== where.updatedAt.getTime()) return { count: 0 };
        Object.assign(row, data, { updatedAt: new Date((row.updatedAt?.getTime() ?? NOW.getTime()) + 1) });
        return { count: 1 };
      },
    },
  };
}

test("cleanup deadline waits for the latest session/capability expiry plus grace", () => {
  assert.equal(
    computeUploadSessionCleanupDeadline(session(), 5 * 60_000).toISOString(),
    minute(-25).toISOString(),
  );
  assert.equal(
    computeUploadSessionCleanupDeadline(session({ capabilityExpiresAt: minute(10) }), 5 * 60_000).toISOString(),
    minute(15).toISOString(),
  );
});

test("terminal reconciliation never deletes when the provider lacks conditional delete", async () => {
  const row = session({ updatedAt: minute(-1) });
  let deleted = false;
  const result = await reconcileTerminalUploadSession(row, {
    client: clientFor(row),
    storage: {
      inspect: async () => ({ etag: "etag-1", sizeBytes: 12 }),
      deleteObject: async () => { deleted = true; },
    },
    now: NOW,
    dryRun: false,
  });

  assert.equal(result.action, "blocked");
  assert.equal(result.reason, "CONDITIONAL_DELETE_UNAVAILABLE");
  assert.equal(deleted, false);
});

test("conditional cleanup records absence and schedules a delayed resurrection check", async () => {
  const row = session({ updatedAt: minute(-1) });
  let exists = true;
  const result = await reconcileTerminalUploadSession(row, {
    client: clientFor(row),
    storage: {
      inspect: async () => {
        if (!exists) {
          const error = new Error("missing");
          error.code = "STORAGE_OBJECT_MISSING";
          throw error;
        }
        return { etag: "etag-1", sizeBytes: 12 };
      },
      deleteObjectIfMatch: async (_key, identity) => {
        assert.deepEqual(identity, { etag: "etag-1", sizeBytes: 12 });
        exists = false;
        return { deleted: true };
      },
    },
    now: NOW,
    dryRun: false,
  });

  assert.equal(result.action, "deleted");
  assert.equal(row.stagingAbsentAt.toISOString(), NOW.toISOString());
  assert.equal(row.resurrectionCheckDueAt.toISOString(), minute(15).toISOString());
});

test("a staging object seen after recorded absence enters recovery instead of being deleted", async () => {
  const row = session({
    updatedAt: minute(-1),
    stagingAbsentAt: minute(-20),
    resurrectionCheckDueAt: minute(-5),
  });
  let deleteCalls = 0;
  const result = await reconcileTerminalUploadSession(row, {
    client: clientFor(row),
    storage: {
      inspect: async () => ({ etag: "late-etag", sizeBytes: 15 }),
      deleteObjectIfMatch: async () => { deleteCalls += 1; return { deleted: true }; },
    },
    now: NOW,
    dryRun: false,
  });

  assert.equal(result.action, "recovery-required");
  assert.equal(result.reason, "LATE_STAGING_OBJECT_RESURRECTED");
  assert.equal(row.recoveryRequired, true);
  assert.equal(deleteCalls, 0);
});

test("a failed cleanup claim prevents HEAD and delete", async () => {
  const row = session({ updatedAt: minute(-1) });
  let inspected = false;
  let deleted = false;
  const result = await reconcileTerminalUploadSession(row, {
    client: {
      assetUploadSession: { updateMany: async () => ({ count: 0 }) },
    },
    storage: {
      inspect: async () => { inspected = true; return { etag: "etag-1", sizeBytes: 12 }; },
      deleteObjectIfMatch: async () => { deleted = true; return { deleted: true }; },
    },
    now: NOW,
    dryRun: false,
  });

  assert.equal(result.action, "stale-skip");
  assert.equal(inspected, false);
  assert.equal(deleted, false);
});

test("a transient HEAD failure releases the cleanup claim so the session can be retried", async () => {
  const row = session({ updatedAt: minute(-1), cleanupClaimToken: null, cleanupClaimedAt: null });
  const transient = new Error("temporary provider failure");
  transient.code = "STORAGE_OPERATION_FAILED";

  await assert.rejects(
    reconcileTerminalUploadSession(row, {
      client: clientFor(row),
      storage: { inspect: async () => { throw transient; } },
      now: NOW,
      dryRun: false,
    }),
    (error) => error === transient,
  );
  assert.equal(row.cleanupClaimToken, null);
  assert.equal(row.cleanupClaimedAt, null);
});

test("the sweep limit is global across expiry and reconciliation", async () => {
  const expiryRows = [
    session({ id: "pending-1", status: "UPLOADING" }),
    session({ id: "pending-2", status: "UPLOADING" }),
  ];
  let terminalTake = null;
  const terminalRows = [session({ id: "expired-1" }), session({ id: "expired-2" })];
  let terminalWhere = null;
  const client = {
    assetUploadSession: {
      findMany: async ({ where, take }) => {
        if (where.status?.in?.includes("PENDING")) return expiryRows.slice(0, take);
        terminalWhere = where;
        terminalTake = take;
        return terminalRows.slice(0, take);
      },
    },
  };
  const storage = {
    inspect: async () => {
      const error = new Error("missing");
      error.code = "STORAGE_OBJECT_MISSING";
      throw error;
    },
  };

  const result = await runAssetUploadSessionSweep({ client, storage, now: NOW, limit: 3, dryRun: true });

  assert.equal(terminalTake, 1);
  assert.equal(result.scanned, 3);
  assert.equal(terminalWhere.resurrectionCheckedAt, null);
  assert.equal(terminalWhere.cleanupClaimToken, null);
  assert.deepEqual(terminalWhere.AND[2].OR[0], { stagingAbsentAt: null });
});

test("database candidate queries exclude capability grace that is not due", async () => {
  const whereClauses = [];
  const client = {
    assetUploadSession: {
      findMany: async ({ where }) => { whereClauses.push(where); return []; },
    },
  };
  await runAssetUploadSessionSweep({ client, storage: {}, now: NOW, limit: 3, dryRun: true });

  assert.equal(whereClauses.length, 2);
  assert.equal(whereClauses[0].expiresAt.lte.toISOString(), minute(-5).toISOString());
  assert.equal(whereClauses[0].OR[1].capabilityExpiresAt.lte.toISOString(), minute(-5).toISOString());
  assert.equal(whereClauses[1].expiresAt.lte.toISOString(), minute(-5).toISOString());
  assert.equal(whereClauses[1].AND[1].OR[1].capabilityExpiresAt.lte.toISOString(), minute(-5).toISOString());
});

test("completed sessions reconcile only their staging key after capability drain", async () => {
  const row = session({ status: "COMPLETED", assetId: "asset-1" });
  const storage = {
    inspect: async () => {
      const error = new Error("missing");
      error.code = "STORAGE_OBJECT_MISSING";
      throw error;
    },
  };
  const result = await reconcileTerminalUploadSession(row, {
    client: clientFor(row),
    storage,
    now: NOW,
    dryRun: true,
  });
  assert.equal(result.action, "would-record-absence");
});

test("the configured sweep limit cannot exceed the global maximum of 50", async () => {
  await assert.rejects(
    runAssetUploadSessionSweep({ client: {}, storage: {}, limit: 51 }),
    /1 to 50/,
  );
});

test("a lost durable-state write after conditional delete throws instead of reporting success", async () => {
  const row = session({ updatedAt: minute(-1) });
  let updateCall = 0;
  let exists = true;
  const client = {
    assetUploadSession: {
      updateMany: async () => ({ count: ++updateCall === 1 ? 1 : 0 }),
    },
  };
  const storage = {
    inspect: async () => {
      if (!exists) {
        const error = new Error("missing");
        error.code = "STORAGE_OBJECT_MISSING";
        throw error;
      }
      return { etag: "etag-1", sizeBytes: 12 };
    },
    deleteObjectIfMatch: async () => { exists = false; return { deleted: true }; },
  };

  await assert.rejects(
    reconcileTerminalUploadSession(row, { client, storage, now: NOW, dryRun: false }),
    (error) => error.code === "UPLOAD_SESSION_SWEEP_STATE_CONFLICT",
  );
});
