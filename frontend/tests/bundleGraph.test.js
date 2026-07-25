import assert from "node:assert/strict";
import test from "node:test";
import {
  collectStaticImports,
  validatePublicRouteIsolation,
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
