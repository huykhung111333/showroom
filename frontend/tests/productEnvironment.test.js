import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// ProductEnvironment is an R3F/drei component (no DOM renderer under
// node --test), so structural invariants are asserted against its source
// the same way frontend/tests/hotspotPin.test.js does. Full timing/promise
// behavior is covered at the framework-free controller layer
// (productSceneLifecycle.test.js) and, for real browser suspense/GPU
// behavior, the E2E layer per T3/T7 of
// tasks/product-scene-lifecycle-architecture-plan.md.
const source = readFileSync(new URL("../src/canvas/ProductEnvironment.jsx", import.meta.url), "utf8");

describe("ProductEnvironment resource-local isolation (T3)", () => {
  it("wraps the suspending <Environment> in its own local Suspense boundary", () => {
    const suspenseIndex = source.indexOf("<Suspense");
    const environmentIndex = source.indexOf("<Environment");
    assert.ok(suspenseIndex >= 0, "must render a local <Suspense>");
    assert.ok(environmentIndex > suspenseIndex, "<Environment> must be inside the local Suspense");
  });

  it("falls back to DefaultStudioEnvironment, never to the caller's outer fallback", () => {
    assert.match(source, /fallback=\{<DefaultStudioEnvironment\s*\/>\}/);
  });

  it("a controller-driven timedOut prop stops rendering the suspending subtree unconditionally", () => {
    assert.match(source, /timedOut/);
    assert.match(source, /if \(!url \|\| timedOut\) return <DefaultStudioEnvironment/);
  });

  it("clears the HDR loader cache on error so a same-URL retry cannot reuse a broken entry", () => {
    assert.match(source, /clearProductEnvironmentCache/);
    assert.match(source, /useEnvironment\.clear/);
    // must be invoked from the error boundary, not just defined
    const boundaryBody = source.slice(source.indexOf("componentDidCatch"), source.indexOf("render()"));
    assert.match(boundaryBody, /clearProductEnvironmentCache/);
  });

  it("keys the retryable subtree on url + retryToken so retrying the same URL forces a fresh mount", () => {
    assert.match(source, /key=\{`\$\{url\}:\$\{retryToken\}`\}/);
  });
});
