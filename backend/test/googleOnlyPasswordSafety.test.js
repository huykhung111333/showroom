import assert from "node:assert/strict";
import { test } from "node:test";

import { verifyPassword } from "../src/lib/authService.js";
import { changeOwnPassword } from "../src/lib/passwordService.js";

test("Google-only Customers cannot use local password login or change confirmation", async () => {
  assert.equal(await verifyPassword("any-password", { passwordHash: null }), false);

  let mutated = false;
  const customer = { id: "google-customer", passwordHash: null, status: "ACTIVE", accountType: "CUSTOMER", email: "person@example.com" };
  const client = {
    user: {
      findUnique: async () => customer,
      update: async () => { mutated = true; },
    },
    $transaction: async () => { mutated = true; },
  };

  await assert.rejects(
    changeOwnPassword({ userId: customer.id, currentSessionId: "session", currentPassword: "any-password", newPassword: "new-password-value" }, client),
    /Current password is incorrect/,
  );
  assert.equal(mutated, false);
});
