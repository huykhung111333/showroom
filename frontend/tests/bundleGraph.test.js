import assert from "node:assert/strict";
import test from "node:test";
import {
  INITIAL_PUBLIC_JS_GZIP_LIMIT_BYTES,
  collectStaticImports,
  measureInitialPublicJavaScript,
  validateInitialPublicJavaScript,
  validateProductViewerPostProcessingIsolation,
  validatePublicRouteIsolation,
  validateShowroomProductModalIsolation,
} from "../scripts/bundleGraph.js";

const healthyManifest = {
  "index.html": {
    file: "assets/index.js",
    isEntry: true,
    imports: ["_react.js"],
    dynamicImports: ["src/public/PublicWebsite.jsx"],
  },
  "_react.js": {
    file: "assets/react-vendor.js",
    name: "react-vendor",
  },
  "_three.js": {
    file: "assets/three-vendor.js",
    name: "three-vendor",
  },
  "src/public/PublicWebsite.jsx": {
    file: "assets/PublicWebsite.js",
    src: "src/public/PublicWebsite.jsx",
    isDynamicEntry: true,
    imports: ["_react.js"],
    dynamicImports: [
      "src/viewer/ProductViewerExperience.jsx",
      "src/showroom-v2/viewer/ShowroomV2Viewer.jsx",
    ],
  },
  "src/viewer/ProductViewerExperience.jsx": {
    file: "assets/ProductViewerExperience.js",
    src: "src/viewer/ProductViewerExperience.jsx",
    isDynamicEntry: true,
    imports: ["_three.js"],
  },
  "src/showroom-v2/viewer/ShowroomV2Viewer.jsx": {
    file: "assets/ShowroomV2Viewer.js",
    src: "src/showroom-v2/viewer/ShowroomV2Viewer.jsx",
    isDynamicEntry: true,
    imports: ["_three.js"],
  },
};

test("static graph traversal excludes dependencies behind dynamic imports", () => {
  assert.deepEqual(
    [...collectStaticImports(healthyManifest, ["src/public/PublicWebsite.jsx"])],
    ["src/public/PublicWebsite.jsx", "_react.js"],
  );
});

test("public catalog graph keeps both viewers in separate lazy boundaries", () => {
  assert.deepEqual(validatePublicRouteIsolation(healthyManifest), []);
  assert.deepEqual(validateProductViewerPostProcessingIsolation(healthyManifest), []);
});

test("product viewer rejects an eager showroom post-processing edge", () => {
  const manifest = structuredClone(healthyManifest);
  manifest["_post.js"] = {
    file: "assets/ShowroomPostProcessingPipeline.js",
    name: "ShowroomPostProcessingPipeline",
  };
  manifest["src/viewer/ProductViewerExperience.jsx"].imports.push("_post.js");
  assert.ok(validateProductViewerPostProcessingIsolation(manifest).length > 0);
});

test("showroom viewer defers the product modal renderer until a visitor opens a product", () => {
  const manifest = structuredClone(healthyManifest);
  manifest["src/showroom-v2/viewer/ShowroomV2Viewer.jsx"].imports.push("src/viewer/ProductViewerExperience.jsx");

  assert.ok(validateShowroomProductModalIsolation(manifest).length > 0);
});

test("viewer lookup supports generated shared chunks without a source field", () => {
  const manifest = structuredClone(healthyManifest);
  const productViewer = manifest["src/viewer/ProductViewerExperience.jsx"];
  delete manifest["src/viewer/ProductViewerExperience.jsx"];
  manifest["_ProductViewerExperience.js"] = {
    ...productViewer,
    name: "ProductViewerExperience",
    src: undefined,
  };
  manifest["src/public/PublicWebsite.jsx"].dynamicImports[0] =
    "_ProductViewerExperience.js";

  assert.deepEqual(validatePublicRouteIsolation(manifest), []);
});

test("public catalog graph rejects an eager Three.js vendor edge", () => {
  const manifest = structuredClone(healthyManifest);
  manifest["src/public/PublicWebsite.jsx"].imports.push("_three.js");

  assert.ok(
    validatePublicRouteIsolation(manifest).some((error) =>
      error.includes("three-vendor"),
    ),
  );
});

test("public catalog graph rejects a missing viewer lazy boundary", () => {
  const manifest = structuredClone(healthyManifest);
  manifest["src/public/PublicWebsite.jsx"].dynamicImports =
    manifest["src/public/PublicWebsite.jsx"].dynamicImports.filter(
      (key) => !key.includes("ShowroomV2Viewer"),
    );

  assert.ok(
    validatePublicRouteIsolation(manifest).some((error) =>
      error.includes("ShowroomV2Viewer"),
    ),
  );
});

test("initial public JavaScript totals each static asset exactly once", () => {
  const sizes = {
    "assets/index.js": 40_000,
    "assets/react-vendor.js": 60_000,
    "assets/PublicWebsite.js": 20_000,
  };

  const measurement = measureInitialPublicJavaScript(healthyManifest, sizes);
  assert.equal(measurement.totalBytes, 120_000);
  assert.deepEqual(measurement.errors, []);
  assert.deepEqual(
    new Set(measurement.files),
    new Set([
      "assets/index.js",
      "assets/react-vendor.js",
      "assets/PublicWebsite.js",
    ]),
  );
});

test("initial public JavaScript fails closed on missing measurements", () => {
  const result = validateInitialPublicJavaScript(healthyManifest, {
    "assets/index.js": 40_000,
  });

  assert.ok(result.errors.some((error) => error.includes("react-vendor.js")));
  assert.ok(result.errors.some((error) => error.includes("PublicWebsite.js")));
});

test("initial public JavaScript enforces the 250 KiB gzip budget", () => {
  const result = validateInitialPublicJavaScript(healthyManifest, {
    "assets/index.js": INITIAL_PUBLIC_JS_GZIP_LIMIT_BYTES,
    "assets/react-vendor.js": 1,
    "assets/PublicWebsite.js": 0,
  });

  assert.ok(result.errors.some((error) => error.includes("budget is 250.0 KiB")));
});
