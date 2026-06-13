import { test } from "@playwright/test";
import { env } from "node:process";

const SCENARIOS = [
  { name: "Product View after hotspot optimization" },
  { name: "WASD after hotspot optimization", mode: "WASD Walk" },
];

test.skip(env.PERF_DEBUG !== "1", "Run manually with PERF_DEBUG=1");
test.setTimeout(120_000);

for (const scenario of SCENARIOS) {
  test(`measures ${scenario.name}`, async ({ page }) => {
    await page.goto("/showroom/chair");
    await page.locator(".product-configurator").waitFor({
      state: "visible",
      timeout: 60_000,
    });
    await page.locator(".showroom-loading-overlay").waitFor({
      state: "detached",
      timeout: 60_000,
    });

    if (scenario.mode) {
      await page.getByRole("button", { name: scenario.mode }).click({ force: true });
    }

    await page.waitForTimeout(3000);
    console.log(
      `[performance-result] ${scenario.name}: ${await page.locator(".fps-counter").textContent()}`,
    );
  });
}
