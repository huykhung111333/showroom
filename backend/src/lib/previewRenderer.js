import { createServer } from "node:http";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const BACKEND_ROOT = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const THREE_ROOT = path.join(BACKEND_ROOT, "node_modules", "three");
const VIEWPORT = { width: 768, height: 768 };

let rendererServerPromise = null;

export async function renderPreviewPng({ assetKind, assetUrl, timeoutMs = 45_000 }) {
  const renderServer = await getRendererServer();
  const browser = await chromium.launch({
    headless: true,
    args: ["--allow-file-access-from-files", "--use-angle=swiftshader", "--disable-dev-shm-usage"],
  });

  try {
    const page = await browser.newPage({ viewport: VIEWPORT });
    const url = new URL("/render", renderServer.origin);
    url.searchParams.set("kind", assetKind);
    url.searchParams.set("url", assetUrl);
    // "load" instead of "networkidle": resolves once the page HTML + JS modules
    // are parsed; large asset files are fetched dynamically inside the script and
    // must complete within the waitForFunction timeout below, not here.
    await page.goto(url.toString(), { waitUntil: "load", timeout: timeoutMs });
    // Third argument is options — the second argument is the optional page-function
    // arg (unused here).  Passing timeout as the second arg was a pre-existing bug
    // that made Playwright use its 30 s default instead of our configured timeout.
    await page.waitForFunction(
      () => window.__previewState === "ready" || window.__previewState === "error",
      undefined,
      { timeout: timeoutMs },
    );
    const previewState = await page.evaluate(() => ({
      state: window.__previewState,
      error: window.__previewError ?? null,
    }));
    if (previewState.state !== "ready") {
      const error = new Error(previewState.error?.message ?? "Preview renderer failed");
      error.code = previewState.error?.code ?? "PREVIEW_RENDER_FAILED";
      throw error;
    }
    return await page.screenshot({ type: "png" });
  } finally {
    await browser.close();
  }
}

async function getRendererServer() {
  if (!rendererServerPromise) rendererServerPromise = startRendererServer();
  return rendererServerPromise;
}

async function startRendererServer() {
  const server = createServer(async (req, res) => {
    try {
      const requestUrl = new URL(req.url ?? "/", "http://127.0.0.1");
      if (requestUrl.pathname === "/render") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
        res.end(RENDER_PAGE_HTML);
        return;
      }
      // Serve all files from three/build/ — three.module.js internally imports
      // three.core.js and potentially other build artefacts in newer versions.
      if (requestUrl.pathname.startsWith("/modules/") && !requestUrl.pathname.startsWith("/modules/examples/")) {
        const filename = requestUrl.pathname.slice("/modules/".length);
        await sendFile(res, path.join(THREE_ROOT, "build", filename), "text/javascript; charset=utf-8");
        return;
      }
      if (requestUrl.pathname.startsWith("/modules/examples/jsm/")) {
        const relativePath = requestUrl.pathname.replace("/modules/examples/jsm/", "");
        await sendFile(
          res,
          path.join(THREE_ROOT, "examples", "jsm", relativePath),
          "text/javascript; charset=utf-8",
        );
        return;
      }
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
    } catch (error) {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end(error?.message ?? "Renderer server error");
    }
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  return {
    server,
    origin: `http://127.0.0.1:${address.port}`,
  };
}

async function sendFile(res, filePath, contentType) {
  const body = await readFile(filePath);
  res.writeHead(200, { "Content-Type": contentType, "Cache-Control": "public, max-age=3600" });
  res.end(body);
}

const RENDER_PAGE_HTML = String.raw`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Asset Preview Renderer</title>
    <style>
      html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; background: #0b0d12; }
      canvas { display: block; width: 100%; height: 100%; }
    </style>
    <script type="importmap">
      {
        "imports": {
          "three": "/modules/three.module.js",
          "three/addons/": "/modules/examples/jsm/"
        }
      }
    </script>
  </head>
  <body>
    <script type="module">
      import * as THREE from "three";
      import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
      import { RGBELoader } from "three/addons/loaders/RGBELoader.js";
      import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

      window.__previewState = "loading";
      window.__previewError = null;

      const params = new URLSearchParams(location.search);
      const kind = params.get("kind");
      const assetUrl = params.get("url");

      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
      renderer.setPixelRatio(1);
      renderer.setSize(768, 768, false);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 0.95;
      document.body.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color("#0b0d12");
      const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
      camera.position.set(0, 1.1, 4.5);
      camera.lookAt(0, 0.75, 0);

      const keyLight = new THREE.DirectionalLight("#ffffff", 3.4);
      keyLight.position.set(4, 6, 4);
      scene.add(keyLight);
      scene.add(new THREE.AmbientLight("#d7e2ff", 1.4));

      const floor = new THREE.Mesh(
        new THREE.CircleGeometry(3.4, 64),
        new THREE.ShadowMaterial({ opacity: 0.16 })
      );
      floor.rotation.x = -Math.PI / 2;
      floor.position.y = -0.001;
      scene.add(floor);

      function fail(code, message) {
        window.__previewState = "error";
        window.__previewError = { code, message };
      }

      function complete() {
        // Render twice to flush the pipeline (first draw may miss late mesh updates).
        // Do NOT use requestAnimationFrame — it does not fire reliably in headless
        // Chromium, which would cause waitForFunction to time out waiting for "ready".
        renderer.render(scene, camera);
        renderer.render(scene, camera);
        window.__previewState = "ready";
      }

      function frameObject(root) {
        const box = new THREE.Box3().setFromObject(root);
        if (box.isEmpty()) {
          throw new Error("Model has no visible bounds");
        }
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        root.position.sub(center);
        // Frame on the true bounding sphere so wide/flat models (e.g. a boombox
        // that is much wider than tall) aren't cropped. Use a gentle 3/4 view
        // from slightly above and to the side rather than a steep top-down angle.
        const radius = size.length() * 0.5 || 1;
        const fov = THREE.MathUtils.degToRad(camera.fov);
        const distance = (radius / Math.tan(fov / 2)) * 1.35;
        camera.near = Math.max(0.05, distance / 50);
        camera.far = distance * 20;
        camera.position.set(distance * 0.55, distance * 0.4, distance * 0.85);
        camera.lookAt(0, 0, 0);
        camera.updateProjectionMatrix();
        keyLight.position.set(distance * 0.5, distance * 0.8, distance * 0.6);
      }

      async function renderModel() {
        // Image-based lighting: without an environment map, metallic/dark
        // materials (e.g. a glossy black speaker body) render near-black and
        // vanish against the background. RoomEnvironment gives neutral studio
        // IBL that mirrors what the live viewer's drei <Environment> provides.
        const pmrem = new THREE.PMREMGenerator(renderer);
        scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
        // A light neutral backdrop reads better as a catalog thumbnail and keeps
        // dark products legible.
        scene.background = new THREE.Color("#eef1f5");

        const loader = new GLTFLoader();
        return new Promise((resolve, reject) => {
          loader.load(
            assetUrl,
            (gltf) => {
              try {
                const root = gltf.scene ?? gltf.scenes?.[0];
                if (!root) throw new Error("GLTF scene missing");
                scene.add(root);
                frameObject(root);
                resolve();
              } catch (error) {
                reject(error);
              }
            },
            undefined,
            reject,
          );
        });
      }

      async function renderHdr() {
        const rgbeLoader = new RGBELoader();
        const hdrTexture = await rgbeLoader.loadAsync(assetUrl);
        hdrTexture.mapping = THREE.EquirectangularReflectionMapping;
        scene.background = hdrTexture;
        scene.environment = hdrTexture;

        const orb = new THREE.Mesh(
          new THREE.SphereGeometry(0.75, 64, 64),
          new THREE.MeshStandardMaterial({
            color: "#ffffff",
            metalness: 1,
            roughness: 0.08,
          }),
        );
        orb.position.set(0, 0.8, 0);
        scene.add(orb);

        const base = new THREE.Mesh(
          new THREE.CylinderGeometry(0.95, 1.2, 0.25, 48),
          new THREE.MeshStandardMaterial({ color: "#e7edf6", roughness: 0.65, metalness: 0.05 }),
        );
        base.position.set(0, 0.12, 0);
        scene.add(base);

        camera.position.set(0, 0.9, 3.2);
        camera.lookAt(0, 0.65, 0);
      }

      (async () => {
        if (!assetUrl || !kind) {
          fail("PREVIEW_INPUT_INVALID", "Missing asset URL or kind");
          return;
        }
        try {
          if (kind === "MODEL") await renderModel();
          else if (kind === "HDR") await renderHdr();
          else throw new Error("Unsupported preview kind");
          complete();
        } catch (error) {
          fail("PREVIEW_RENDER_FAILED", error?.message ?? "Preview renderer failed");
        }
      })();
    </script>
  </body>
</html>`;
