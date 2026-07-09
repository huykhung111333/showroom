# Publish Approval Spec

Status: Draft, open questions resolved 2026-07-09; still blocked until
Checkpoint F staging smoke passes.
Last revised: 2026-07-09.

## Objective

Phase 7 adds an approval workflow between editor draft changes and public
publication. The goal is to let organization editors submit content for review,
let authorized reviewers approve or reject it, and preserve the current direct
publish path for system/admin users where policy allows it.

This phase must not start implementation until account/session/org scoping has
passed staging with the cookie + CSRF auth flow.

## Assumptions

- Account MVP is deployed and verified on staging.
- `req.actor`, permission derivation, resource scoping, and audit attribution are
  the source of truth.
- Product and showroom publish flows both need approval, but implementation may
  be sliced by resource type.
- Draft snapshots are mutable until submitted; submitted reviews must be tied to
  a stable draft hash/version so stale approvals cannot publish newer edits.
- No email provider exists yet, so notifications are in-app only unless a later
  spec adds email.

## Non-Goals

- Public account signup, public review links, or external client portals.
- Email invite/reset/notification delivery.
- Hard delete of review records.
- Public URL migration.
- Billing/subscription gating.
- **Approval workflow for system/shared content** (`organizationId == null`).
  That content keeps today's direct-publish path unchanged; no `PublishReview`
  row is ever created for it. Phase 7 only governs organization-owned
  product/showroom drafts.
- **Approval workflow for organizations with `publishPolicy = DIRECT`**
  (the default — see Decisions item 7). Only organizations explicitly set to
  `REQUIRE_APPROVAL` enter the workflow; all others keep today's behavior
  unchanged with zero migration effort.

## Roles And Permissions

Permission additions:

| Permission | Meaning |
| --- | --- |
| `org.content.submit_publish` | Submit own-org product/showroom draft for review. |
| `org.content.publish` | Publish own-org content directly, no review required. |
| `org.content.review_publish` | Approve/reject own-org publish reviews (approval auto-publishes). |
| `system.publish.review` | Review/approve any organization's publish reviews (support/escalation). |
| `system.publish.override` | Force-approve-and-publish an org review that is stuck, stale, or rejected. |

Role mapping:

- `SYSTEM_ADMIN`: all proposed permissions; also retains unchanged direct
  publish on system/shared content (outside this workflow entirely).
- `SYSTEM_EDITOR`: `system.publish.review`, `system.publish.override` — for
  cross-org escalation only. Not involved in shared/system content, since that
  content never enters the review workflow.
- `ORG_ADMIN`: `org.content.publish` **and** `org.content.review_publish`,
  unconditional — always direct-publishes regardless of the org's
  `publishPolicy`, and reviews/approves editor submissions when the org uses
  `REQUIRE_APPROVAL`.
- `ORG_EDITOR`: `org.content.submit_publish` always; `org.content.publish` is
  granted **only when the org's `publishPolicy = DIRECT`** (the default).
  When the org is `REQUIRE_APPROVAL`, this role loses direct-publish and must
  submit → approve. This permission is therefore resolved per-request against
  `organization.publishPolicy`, not a static role→permission table entry.
- `ORG_VIEWER`: no publish approval permissions.

**`publishPolicy` is the org-level master switch** (resolved 2026-07-09, see
Decisions item 7): `DIRECT` (default) means no `PublishReview` workflow exists
for that org at all — behavior is unchanged from pre-Phase-7. Only orgs
explicitly set to `REQUIRE_APPROVAL` get the submit/approve workflow, and even
then only `ORG_EDITOR` is affected — `ORG_ADMIN`/`SYSTEM_ADMIN` always keep
direct publish.

**Resolved:** self-approval is not blocked by a dedicated mechanism. It is
structurally moot — `ORG_EDITOR` (the only role forced into the workflow)
lacks `org.content.review_publish`, and `ORG_ADMIN` never needs to submit
their own drafts since they hold `org.content.publish`. A stricter two-person
maker-checker control (e.g. for multi-admin orgs) is a future `dual_control`
permission, out of scope for this phase.

## Workflow

Only organization-owned targets (`organizationId != null`) **whose
organization has `publishPolicy = REQUIRE_APPROVAL`** enter this state
machine. System/shared content, and org content under the default `DIRECT`
policy, never creates a `PublishReview` and keeps today's direct-publish
behavior untouched.

States:

```txt
DRAFT -> SUBMITTED -> PUBLISHED   (approve is atomic: approve == publish)
                  \-> REJECTED
                  \-> CANCELED
SUBMITTED -> STALE when draft hash/version changes before approval
```

Expected behavior:

1. Editor (org admin or org editor) saves a draft.
2. `ORG_EDITOR` submits the draft for review (`ORG_ADMIN` may instead publish
   directly via `org.content.publish` — see Roles).
3. Backend stores review target, actor, organization, draft hash/version,
   snapshot metadata, and checklist result.
4. Review queue shows submitted/stale/rejected/published requests.
5. Reviewer approves (which immediately publishes the exact draft
   hash/version reviewed, in one transaction) or rejects with an optional
   comment. There is no separate manual publish step after approval.
6. Any draft edit after submission marks the active review stale or blocks
   approval until resubmitted.
7. Cancel is allowed for submitter, org admin, or system reviewer.
8. `system.publish.override` force-approves-and-publishes a stuck/stale/
   rejected review for escalation/support cases.

## Data Model Draft

Add `PublishReview`:

- `id`
- `targetType`: `PRODUCT | SHOWROOM`
- `targetId`
- `organizationId` (required — reviews only exist for org-owned content; see
  Non-Goals)
- `submittedByUserId`
- `reviewedByUserId?`
- `status`: `SUBMITTED | REJECTED | CANCELED | STALE | PUBLISHED` (no separate
  `APPROVED` status — approval is atomic with publish)
- `draftHash`
- `draftVersion?`
- `checklistSnapshot`
- `submitComment?`
- `reviewComment?`
- `createdAt`, `updatedAt`, `reviewedAt?`, `publishedAt?`

Indexes:

- `(targetType, targetId, status)`
- `(organizationId, status, createdAt)`
- `(submittedByUserId, createdAt)`

Constraints:

- At most one active `SUBMITTED` review per target.
- Review records are append-only for audit purposes; do not hard delete.

## API Draft

Product endpoints:

- `POST /api/admin/products/:id/reviews`
- `GET /api/admin/products/:id/reviews`
- `POST /api/admin/products/:id/reviews/:reviewId/approve` (validates
  `draftHash`, publishes atomically, sets status `PUBLISHED`)
- `POST /api/admin/products/:id/reviews/:reviewId/reject`
- `POST /api/admin/products/:id/reviews/:reviewId/cancel`
- `POST /api/admin/products/:id/reviews/:reviewId/override-publish`
  (`system.publish.override` only, for stuck/stale/rejected reviews)

Showroom endpoints reuse the same `PublishReview` table/queue and mirror these
routes once the product slice is verified — not a second queue to merge later.

Queue endpoint:

- `GET /api/admin/publish-reviews?status=&targetType=&organizationId=&limit=&cursor=`

Contract requirements:

- All unsafe methods require cookie session + CSRF.
- All responses include request id on error.
- 404 for out-of-scope resources; 403 for known resource without permission.
- Reject approval/publish if `draftHash` no longer matches current draft.
- Sanitize comments and never include secrets in audit metadata.

## Audit Events

Add audit actions:

- `publish_review.submit`
- `publish_review.approve` — the sole event for the approve endpoint.
  `AuditEvent.requestId` is `@unique`
  (docs/08_ACCOUNT_SYSTEM_SPEC.md:556-579): a request can record at most one
  event, so the atomic approve+publish and the draftHash-mismatch→STALE
  outcome are **not** separate `publish_review.publish`/`publish_review.stale`
  actions — they are `metadata.resultStatus` on this same event
  (`PUBLISHED` or `STALE`).
- `publish_review.reject`
- `publish_review.cancel`
- `publish_review.override_publish`

Each event must include target type/id, review id, organization id, actor user,
actor email, request id, IP, user agent, and sanitized metadata.

## Admin UI Draft

Product visual editor:

- `ORG_EDITOR`: direct publish button replaced by submit-for-review.
- `ORG_ADMIN`, `SYSTEM_ADMIN`: keep direct publish (`org.content.publish` /
  system access), unaffected by the review workflow.
- Show current review status, reviewer comment, stale warning, and resubmit
  action.

Publish queue:

- Add `/admin/publish-reviews`.
- Filters: status, target type, organization, submitter.
- Detail panel shows checklist snapshot, draft metadata, comments, request
  history, approve/reject/cancel actions.

Showroom editor should follow the same UI pattern after product approval is
working.

## Testing Strategy

Backend:

- Permission matrix for submit/publish/review/override.
- Cross-org scoping tests.
- Draft hash stale invalidation tests.
- Shared/system content bypass test: no `PublishReview` is ever created for
  `organizationId == null` targets; direct publish there is unaffected.
- Audit attribution/redaction tests.
- Product publish lifecycle integration first, then showroom on the same
  table/endpoints.

Frontend:

- Unit tests for permission-aware publish controls.
- Store tests for stale/submitted/published states.
- Playwright smoke for submit -> approve (auto-publish) using cookie + CSRF.

Gates:

- `cd backend && npm test`
- `cd frontend && npm run test:unit && npm run lint && npm run build`
- `cd frontend && npm run test:e2e:ci`
- `npm run release:verify`
- staging read/write smoke after deployment.

## Decisions (resolved 2026-07-09)

1. **Different user required for approval?** No dedicated maker-checker lock.
   `ORG_EDITOR` (the only role forced through submit-for-review) lacks
   `org.content.review_publish`, so it cannot self-approve. `ORG_ADMIN` never
   submits its own drafts — it publishes directly via `org.content.publish`.
   Self-approval is therefore structurally moot in the MVP role model.
2. **Which roles keep direct publish in production?** The client's org admin
   (`ORG_ADMIN`) and `SYSTEM_ADMIN`, always — regardless of the org's
   `publishPolicy`. `ORG_EDITOR` direct-publish depends on `publishPolicy`
   (see item 7, added 2026-07-09): direct when `DIRECT`, submit-only when
   `REQUIRE_APPROVAL`.
3. **One queue for product and showroom, or separate?** One `PublishReview`
   table and one queue/API surface from day one (already modeled with
   `targetType`). Implementation is sliced — product first, then showroom
   reusing the same table/endpoints — to avoid consolidating two queues later.
4. **Approval for system/shared content or only org content?** Only
   organization-owned content (`organizationId != null`). System/shared
   content keeps its current direct-publish path untouched and never creates
   a `PublishReview` row.
5. **Auto-publish on approval, or a separate publish step?** Auto-publish.
   `approve` is atomic: it validates `draftHash`, publishes, and sets status
   to `PUBLISHED` in one transaction. There is no intermediate `APPROVED`
   status or separate `/publish` call.
6. **Retention/export requirement for review comments/history?** None in this
   phase — mirrors the existing audit-log decision
   (docs/05_DECISIONS.md: "Audit retention/export — ngoài MVP, giữ
   append-only, xét lại sau"). `PublishReview` rows stay append-only, no hard
   delete, no export tooling. Revisit if compliance/ops needs arise later.
7. **What does `Organization.publishPolicy` (`DIRECT | REQUIRE_APPROVAL`,
   already in schema since Phase 1, `docs/08_ACCOUNT_SYSTEM_SPEC.md:385`)
   actually gate?** (resolved 2026-07-09, after the rest of this spec was
   drafted without referencing it) It is the **per-organization master
   switch** for the whole review workflow:
   - `publishPolicy = DIRECT` (default for every existing/new org): no
     `PublishReview` is ever created for this org. `ORG_EDITOR` publishes
     directly, identical to pre-Phase-7 behavior — this org sees **zero**
     behavior change. This is why the field defaults to `DIRECT`: Phase 7 is
     opt-in per organization, not a global cutover.
   - `publishPolicy = REQUIRE_APPROVAL`: the workflow activates for this org.
     `ORG_EDITOR` loses direct-publish and must submit for review.
     `ORG_ADMIN` and `SYSTEM_ADMIN` are unaffected either way — they always
     keep direct publish (item 2).
   - This makes `publishPolicy` the built-in kill switch referenced in
     Success Criteria ("rollback can disable approval requirement... without
     losing direct publish for authorized system actors") — flipping an org
     back to `DIRECT` immediately turns the workflow off for it, no code
     change needed.
   - Consequence for permissions: `org.content.submit_publish` /
     `org.content.publish` are not simply role-assigned constants anymore —
     whether an `ORG_EDITOR` request needs to go through submit-for-review is
     resolved by checking `organization.publishPolicy` at request time, not by
     permission alone. See Roles And Permissions for the updated mapping.

## Success Criteria

- No content can be published from an unreviewed or stale draft when approval is
  required.
- Review permissions respect system/org scoping.
- Audit log identifies the real submitter/reviewer/publisher.
- Existing public product/showroom routes remain unchanged.
- Rollback can disable approval requirement without losing existing direct
  publish behavior for authorized system actors.
