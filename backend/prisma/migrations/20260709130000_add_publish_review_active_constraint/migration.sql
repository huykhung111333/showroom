-- Enforce "at most one active SUBMITTED review per target" at the database
-- level, not just in publishReviewService.js's read-then-write pre-check —
-- closes a TOCTOU race between two concurrent submissions for the same
-- target (docs/10_PUBLISH_APPROVAL_SPEC.md Data Model Draft § Constraints).
-- Partial/filtered unique indexes aren't expressible in the Prisma schema
-- DSL, so this constraint is hand-written here and does not appear in
-- schema.prisma beyond an explanatory comment.
CREATE UNIQUE INDEX "PublishReview_one_active_per_target" ON "PublishReview"("targetType", "targetId") WHERE "status" = 'SUBMITTED';
