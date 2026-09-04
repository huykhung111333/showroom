import { afterEach, describe, expect, test } from "vitest";
import {
  clearAdminListCache,
  invalidateAdminListCache,
  readAdminListCache,
  writeAdminListCache,
} from "../../src/admin/primitives/adminListCache.js";

afterEach(() => {
  clearAdminListCache();
});

describe("admin list cache", () => {
  test("keeps a list response isolated by signed-in operator and list route", () => {
    const products = { data: [{ id: "chair" }], total: 1 };
    writeAdminListCache({ scope: "staff-a", list: "products", search: "?status=DRAFT", value: products });

    expect(readAdminListCache({ scope: "staff-a", list: "products", search: "?status=DRAFT" })).toEqual(products);
    expect(readAdminListCache({ scope: "staff-b", list: "products", search: "?status=DRAFT" })).toBeNull();
    expect(readAdminListCache({ scope: "staff-a", list: "showrooms", search: "?status=DRAFT" })).toBeNull();
  });

  test("invalidates every cached query for one resource without affecting another operator or resource", () => {
    writeAdminListCache({ scope: "staff-a", list: "products", search: "", value: { data: [{ id: "chair" }], total: 1 } });
    writeAdminListCache({ scope: "staff-a", list: "products", search: "?status=DRAFT", value: { data: [{ id: "table" }], total: 1 } });
    writeAdminListCache({ scope: "staff-a", list: "showrooms", search: "", value: { data: [{ id: "studio" }], total: 1 } });
    writeAdminListCache({ scope: "staff-b", list: "products", search: "", value: { data: [{ id: "lamp" }], total: 1 } });

    invalidateAdminListCache({ scope: "staff-a", list: "products" });

    expect(readAdminListCache({ scope: "staff-a", list: "products", search: "" })).toBeNull();
    expect(readAdminListCache({ scope: "staff-a", list: "products", search: "?status=DRAFT" })).toBeNull();
    expect(readAdminListCache({ scope: "staff-a", list: "showrooms", search: "" })).toEqual({ data: [{ id: "studio" }], total: 1 });
    expect(readAdminListCache({ scope: "staff-b", list: "products", search: "" })).toEqual({ data: [{ id: "lamp" }], total: 1 });
  });
});
