import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const config = readFileSync(new URL("../playwright.config.js", import.meta.url), "utf8");

test("performance benchmark can explicitly use the software WebGL renderer", () => {
  assert.match(config, /const softwarePerformanceRun = env\.PERF_SOFTWARE_RENDERING === "1";/);
  assert.match(config, /softwarePerformanceRun \? \["--use-angle=swiftshader"\] : performanceRun \? \[\] : \["--use-angle=swiftshader"\]/);
});
