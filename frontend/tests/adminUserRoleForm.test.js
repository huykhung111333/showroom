import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";

const source = readFileSync(new URL("../src/admin/AccountPages.jsx", import.meta.url), "utf8");

it("keeps the create-user form on exactly one effective role path", () => {
  assert.match(source, /systemRoles: \["SYSTEM_EDITOR"\]/);
  assert.match(source, /organizationId: nextOrganizationId,[\s\S]*systemRoles: nextOrganizationId \? \[\] : \["SYSTEM_EDITOR"\]/);
  assert.match(source, /organizationId: nextRoles\.length \? "" : prev\.organizationId/);
});
