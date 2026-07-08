# Publish Approval Spec

Status: Draft, blocked until Checkpoint F staging smoke passes.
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

## Roles And Permissions

Proposed permission additions:

| Permission | Meaning |
| --- | --- |
| `org.content.submit_publish` | Submit own-org product/showroom draft for review. |
| `org.content.review_publish` | Approve/reject own-org publish reviews. |
| `system.publish.review` | Review publish requests across organizations. |
| `system.publish.override` | Publish directly or override blocked reviews when operationally required. |

Initial role mapping proposal:

- `SYSTEM_ADMIN`: all proposed permissions.
- `SYSTEM_EDITOR`: `system.publish.review`, `system.publish.override` for
  shared/system content only.
- `ORG_ADMIN`: `org.content.submit_publish`, `org.content.review_publish`.
- `ORG_EDITOR`: `org.content.submit_publish`; direct publish removed unless the
  product/showroom does not require approval.
- `ORG_VIEWER`: no publish approval permissions.

Open decision: whether `ORG_ADMIN` may approve their own submission or whether
approval requires a different actor.

## Workflow

States:

```txt
DRAFT -> SUBMITTED -> APPROVED -> PUBLISHED
                  \-> REJECTED
                  \-> CANCELED
SUBMITTED -> STALE when draft hash/version changes before approval
```

Expected behavior:

1. Editor saves a draft.
2. Editor submits draft for review.
3. Backend stores review target, actor, organization, draft hash/version,
   snapshot metadata, and checklist result.
4. Review queue shows submitted/stale/rejected/approved requests.
5. Reviewer approves or rejects with an optional comment.
6. Approved request can publish only the exact draft hash/version that was
   reviewed.
7. Any draft edit after submission marks the active review stale or blocks
   approval until resubmitted.
8. Cancel is allowed for submitter, org admin, or system reviewer.

## Data Model Draft

Add `PublishReview`:

- `id`
- `targetType`: `PRODUCT | SHOWROOM`
- `targetId`
- `organizationId?`
- `submittedByUserId`
- `reviewedByUserId?`
- `status`: `SUBMITTED | APPROVED | REJECTED | CANCELED | STALE | PUBLISHED`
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
- `POST /api/admin/products/:id/reviews/:reviewId/approve`
- `POST /api/admin/products/:id/reviews/:reviewId/reject`
- `POST /api/admin/products/:id/reviews/:reviewId/cancel`
- `POST /api/admin/products/:id/reviews/:reviewId/publish`

Showroom endpoints should mirror product endpoints after the product slice is
stable.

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
- `publish_review.approve`
- `publish_review.reject`
- `publish_review.cancel`
- `publish_review.stale`
- `publish_review.publish`
- `publish_review.override_publish`

Each event must include target type/id, review id, organization id, actor user,
actor email, request id, IP, user agent, and sanitized metadata.

## Admin UI Draft

Product visual editor:

- Replace direct publish button with submit-for-review when approval is required.
- Show current review status, reviewer comment, stale warning, and resubmit
  action.
- Keep direct publish available only to actors with override/direct-publish
  permission.

Publish queue:

- Add `/admin/publish-reviews`.
- Filters: status, target type, organization, submitter.
- Detail panel shows checklist snapshot, draft metadata, comments, request
  history, approve/reject/cancel actions.

Showroom editor should follow the same UI pattern after product approval is
working.

## Testing Strategy

Backend:

- Permission matrix for submit/review/override.
- Cross-org scoping tests.
- Draft hash stale invalidation tests.
- Audit attribution/redaction tests.
- Product publish lifecycle integration first, then showroom.

Frontend:

- Unit tests for permission-aware publish controls.
- Store tests for stale/submitted/approved states.
- Playwright smoke for submit -> approve -> publish using cookie + CSRF.

Gates:

- `cd backend && npm test`
- `cd frontend && npm run test:unit && npm run lint && npm run build`
- `cd frontend && npm run test:e2e:ci`
- `npm run release:verify`
- staging read/write smoke after deployment.

## Open Questions

1. Must approval require a different user than the submitter?
2. Which roles should keep direct publish without approval in production?
3. Should product and showroom approval share one queue from day one?
4. Should approval be required for system/shared content or only org content?
5. Should approved reviews auto-publish, or require a final publish action?
6. What is the retention/export requirement for review comments and history?

## Success Criteria

- No content can be published from an unreviewed or stale draft when approval is
  required.
- Review permissions respect system/org scoping.
- Audit log identifies the real submitter/reviewer/publisher.
- Existing public product/showroom routes remain unchanged.
- Rollback can disable approval requirement without losing existing direct
  publish behavior for authorized system actors.
