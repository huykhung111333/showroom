import assert from "node:assert/strict";
import { test } from "node:test";
import { AUDIT_ACTIONS } from "../src/lib/audit.js";

// T12: the Audit API's `action` filter validates against AUDIT_ACTIONS, so any
// action string the middleware emits that is missing from the registry becomes
// silently un-filterable. This enumerates every action src/middleware/audit.js
// and the auth routes can emit (dynamic templates expanded to their concrete
// values) and asserts the registry covers all of them. It would have caught the
// publish_review.* / showroom.status.* drift this task fixed.
const EMITTED_ACTIONS = [
  // adminAuthRoutes.js
  "auth.login",
  "auth.change_password",
  // self-service profile routes
  "profile.update",
  "profile.history.disable",
  "profile.session.revoke",
  "profile.session.revoke_others",
  "profile.avatar.replace",
  "profile.avatar.delete",
  // uploads
  "upload.create",
  "upload.complete",
  "upload.cancel",
  // asset preview + lifecycle
  "asset.preview-regenerate",
  "asset.preview-image-set",
  "asset.preview-backfill",
  "asset.derivative-job-state-change",
  "asset.delete",
  "asset.replace",
  // product.${publish|unpublish|archive} + POST publish + duplicate
  "product.publish",
  "product.unpublish",
  "product.archive",
  "product.duplicate",
  "product.preview-rotate",
  // publish_review.${action} for Product and Showroom review routes
  "publish_review.submit",
  "publish_review.approve",
  "publish_review.reject",
  "publish_review.cancel",
  "publish_review.override_publish",
  // environment
  "environment.default-change",
  // showroom lifecycle
  "showroom.save",
  "showroom.working-copy.create",
  "showroom.working-copy.discard",
  "showroom.publish",
  "showroom.publish-changes",
  "showroom.preview-rotate",
  // showroom.status.${status.toLowerCase()} for each SHOWROOM_STATUSES value
  "showroom.status.draft",
  "showroom.status.published",
  "showroom.status.unlisted",
  "showroom.status.archived",
  // users
  "user.create",
  "user.update",
  "user.disable",
  "user.enable",
  "user.logout-all",
  // organizations
  "organization.create",
  "organization.update",
  "organization.disable",
  "organization.enable",
  // community moderation status transitions for reviews and showroom comments
  "community.review.published",
  "community.review.hidden",
  "community.review.removed",
  "community.review.moderate",
  "community.comment.published",
  "community.comment.hidden",
  "community.comment.removed",
  "community.comment.moderate",
];

test("every emitted audit action is filterable via the registry", () => {
  const registry = new Set(AUDIT_ACTIONS);
  const missing = EMITTED_ACTIONS.filter((action) => !registry.has(action));
  assert.deepEqual(missing, [], `AUDIT_ACTIONS is missing emitted action(s): ${missing.join(", ")}`);
});

test("audit registry has no duplicate entries", () => {
  assert.equal(new Set(AUDIT_ACTIONS).size, AUDIT_ACTIONS.length);
});

test("arbitrary/unknown actions are not silently in the registry", () => {
  // Guards the inverse: the filter must still reject unbounded input.
  assert.equal(AUDIT_ACTIONS.includes("totally.made.up"), false);
  assert.equal(AUDIT_ACTIONS.includes(""), false);
});
