import { expect, test } from "./clean-browser.js";
import { env } from "node:process";

const R2_PUBLIC_BASE_URL =
  "https://showroom-production-assets.huykhug98.workers.dev";

test("local showroom loads canonical product and environment assets directly from R2", async ({
  page,
}) => {
  test.skip(env.STORAGE_PROVIDER !== "r2", "R2 smoke: requires STORAGE_PROVIDER=r2");
  test.setTimeout(120_000);
  const runtimeAssetUrls = [];
  const legacyRuntimeUrls = [];

  page.on("request", (request) => {
    const url = request.url();
    if (url.startsWith(R2_PUBLIC_BASE_URL)) runtimeAssetUrls.push(url);
    if (/\/(?:storage|models|hdr)\//.test(new URL(url).pathname)) {
      legacyRuntimeUrls.push(url);
    }
  });

  await page.goto("/showroom/binh-hoa");
  await expect(page.locator(".config-loading")).toHaveCount(0);
  await expect(page.locator(".showroom-loading-overlay")).toHaveCount(0, {
    timeout: 90_000,
  });
  await expect(page.locator("canvas")).toBeVisible();

  await expect
    .poll(() =>
      runtimeAssetUrls.some((url) =>
        url.endsWith("/public/products/binh-hoa/model/original.glb"),
      ),
    )
    .toBe(true);
  await expect
    .poll(() =>
      runtimeAssetUrls.some((url) =>
        url.endsWith("/environments/brown_photostudio_01_2k.hdr"),
      ),
    )
    .toBe(true);
  expect(legacyRuntimeUrls).toEqual([]);
});
