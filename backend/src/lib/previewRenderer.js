import { createServer } from "node:http";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createAssetPreviewRenderProfile } from "./assetPreviewComposition.js";

const BACKEND_ROOT = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const THREE_ROOT = path.join(BACKEND_ROOT, "node_modules", "three");
const VIEWPORT = { width: 768, height: 768 };
export const MAX_SHOWROOM_PREVIEW_MODELS = 2;

let rendererServerPromise = null;

export async function renderPreviewPng({ assetKind, assetUrl, renderProfile, timeoutMs = 45_000 }) {
  return captureRenderer({
    mode: "asset",
    params: {
      kind: assetKind,
      url: assetUrl,
      profile: JSON.stringify(createAssetPreviewRenderProfile(renderProfile)),
    },
    viewport: VIEWPORT,
    timeoutMs,
  });
}

/**
 * Captures an assembled Showroom from only loopback URLs materialized by the
 * worker. The renderer never receives a public R2 URL or browser credentials.
 */
export async function renderShowroomPreviewPng({ scene, timeoutMs = 90_000 }) {
  const normalizedScene = {
    ...(scene && typeof scene === "object" ? scene : {}),
    placements: selectShowroomPreviewPlacements(scene?.placements),
  };
  return captureRenderer({
    mode: "showroom",
    params: { scene: JSON.stringify(normalizedScene) },
    viewport: { width: 960, height: 540 },
    timeoutMs,
  });
}

// Card artwork is an asynchronous enrichment, not an alternate public Viewer.
// Bound GPU/decoder work so a dense published showroom cannot monopolize the
// single production renderer or leave the event loop unable to report a result.
export function selectShowroomPreviewPlacements(placements, limit = MAX_SHOWROOM_PREVIEW_MODELS) {
  const boundedLimit = Math.max(1, Math.min(MAX_SHOWROOM_PREVIEW_MODELS, Number(limit) || MAX_SHOWROOM_PREVIEW_MODELS));
  return (Array.isArray(placements) ? placements : [])
    .filter((placement) => (
      placement?.visible !== false
      && typeof (placement?.url ?? placement?.assetId) === "string"
      && (placement.url ?? placement.assetId)
    ))
    .sort((left, right) => (
      Number(left.displayOrder ?? 0) - Number(right.displayOrder ?? 0)
      || String(left.id ?? left.assetId ?? left.url).localeCompare(String(right.id ?? right.assetId ?? right.url))
    ))
    .slice(0, boundedLimit);
}

async function captureRenderer({ mode, params, viewport, timeoutMs }) {
  const renderServer = await getRendererServer();
  const browser = await chromium.launch({
    headless: true,
    args: ["--allow-file-access-from-files", "--use-angle=swiftshader", "--disable-dev-shm-usage"],
  });

  try {
    const page = await browser.newPage({ viewport });
    const url = new URL("/render", renderServer.origin);
    url.searchParams.set("mode", mode);
    url.searchParams.set("width", String(viewport.width));
    url.searchParams.set("height", String(viewport.height));
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    // "load" instead of "networkidle": resolves once the page HTML + JS modules
    // are parsed; large asset files are fetched dynamically inside the script and
    // must complete within the waitForFunction timeout below, not here.
    await page.goto(url.toString(), { waitUntil: "load", timeout: timeoutMs });
    // Third argument is options — the second argument is the optional page-function
    // arg (unused here).  Passing timeout as the second arg was a pre-existing bug
    // that made Playwright use its 30 s default instead of our configured timeout.
    try {
      await page.waitForFunction(
        () => window.__previewState === "ready" || window.__previewState === "error",
        undefined,
        { timeout: timeoutMs },
      );
    } catch (error) {
      if (mode === "showroom" && error?.name === "TimeoutError") error.code = "SHOWROOM_PREVIEW_TIMEOUT";
      throw error;
    }
    const previewState = await page.evaluate(() => ({
      state: window.__previewState,
      error: window.__previewError ?? null,
    }));
    if (previewState.state !== "ready") {
      const error = new Error(previewState.error?.message ?? "Preview renderer failed");
      error.code = previewState.error?.code ?? "PREVIEW_RENDER_FAILED";
      throw error;
    }
    return await page.screenshot({ type: "png", timeout: timeoutMs });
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
  // The renderer is reused by long-lived workers, but pure test/process
  // callers must still be able to exit after their browser closes.
  server.unref();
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
      const mode = params.get("mode") || "asset";
      const kind = params.get("kind");
      const assetUrl = params.get("url");
      const width = Math.max(320, Math.min(1920, Number(params.get("width")) || 768));
      const height = Math.max(320, Math.min(1920, Number(params.get("height")) || 768));

      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
      renderer.setPixelRatio(1);
      renderer.setSize(width, height, false);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 0.95;
      document.body.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color("#0b0d12");
      const camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 100);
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

      function parseAssetPreviewProfile(value) {
        try {
          const parsed = JSON.parse(value || "{}");
          if (parsed?.version === "asset-preview-composition-v1"
            && ["AUTO_BOUNDS", "THREE_QUARTER_LEFT", "THREE_QUARTER_RIGHT"].includes(parsed?.camera?.mode)
            && ["AUTO_CONTRAST", "STUDIO_LIGHT", "STUDIO_NEUTRAL", "STUDIO_DARK"].includes(parsed?.background?.mode)) {
            return parsed;
          }
        } catch {
          // The worker validates profile data before it reaches this page.
        }
        throw new Error("Preview composition profile is invalid");
      }

      function frameObject(root, profile) {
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
        const xDominant = size.x >= size.z;
        const cameraMode = profile.camera.mode;
        const horizontalDirection = cameraMode === "THREE_QUARTER_LEFT" ? -1 : 1;
        const cameraX = cameraMode === "AUTO_BOUNDS"
          ? distance * (xDominant ? 0.55 : 0.85)
          : distance * 0.72 * horizontalDirection;
        const cameraZ = cameraMode === "AUTO_BOUNDS"
          ? distance * (xDominant ? 0.85 : 0.55)
          : distance * 0.72;
        camera.position.set(
          cameraX,
          distance * 0.4,
          cameraZ,
        );
        camera.lookAt(0, 0, 0);
        camera.updateProjectionMatrix();
        keyLight.position.set(distance * 0.5, distance * 0.8, distance * 0.6);
      }

      function estimateModelLuminance(root) {
        let weightedLuminance = 0;
        let weight = 0;
        root.traverse((node) => {
          if (!node.isMesh) return;
          const materials = Array.isArray(node.material) ? node.material : [node.material];
          const vertices = Math.max(1, node.geometry?.attributes?.position?.count || 1);
          for (const material of materials) {
            if (!material?.color) continue;
            const color = material.color;
            const luminance = color.r * 0.2126 + color.g * 0.7152 + color.b * 0.0722;
            const materialWeight = vertices * Math.max(0.05, Number.isFinite(material.opacity) ? material.opacity : 1);
            weightedLuminance += luminance * materialWeight;
            weight += materialWeight;
          }
        });
        return weight > 0 ? weightedLuminance / weight : 0.5;
      }

      function applyModelBackground(root, profile) {
        const luminance = estimateModelLuminance(root);
        // Choose only from versioned studio presets. This is deterministic and
        // keeps very dark or very bright models legible without a remote AI/CV dependency.
        const backgroundMode = profile.background.mode;
        const color = backgroundMode === "STUDIO_LIGHT"
          ? "#eef1f5"
          : backgroundMode === "STUDIO_NEUTRAL"
            ? "#b8c1cd"
            : backgroundMode === "STUDIO_DARK"
              ? "#19212c"
              : luminance < 0.38 ? "#eef1f5" : luminance > 0.7 ? "#19212c" : "#b8c1cd";
        scene.background = new THREE.Color(color);
      }

      async function renderModel() {
        const profile = parseAssetPreviewProfile(params.get("profile"));
        // Image-based lighting: without an environment map, metallic/dark
        // materials (e.g. a glossy black speaker body) render near-black and
        // vanish against the background. RoomEnvironment gives neutral studio
        // IBL that mirrors what the live viewer's drei <Environment> provides.
        const pmrem = new THREE.PMREMGenerator(renderer);
        scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
        const loader = new GLTFLoader();
        return new Promise((resolve, reject) => {
          loader.load(
            assetUrl,
            (gltf) => {
              try {
                const root = gltf.scene ?? gltf.scenes?.[0];
                if (!root) throw new Error("GLTF scene missing");
                scene.add(root);
                frameObject(root, profile);
                applyModelBackground(root, profile);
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

      function vector(value, fallback) {
        return Array.isArray(value) && value.length === 3 && value.every(Number.isFinite) ? value : fallback;
      }

      function addShowroomFloor(sceneConfig) {
        const room = sceneConfig.roomConfig || {};
        const width = Number.isFinite(room.width) ? Math.max(4, Math.min(80, room.width)) : 14;
        const depth = Number.isFinite(room.depth) ? Math.max(4, Math.min(80, room.depth)) : 14;
        const floor = new THREE.Mesh(
          new THREE.PlaneGeometry(width, depth),
          new THREE.MeshStandardMaterial({ color: sceneConfig.floorConfig?.color || room.floorColor || "#e7e9ed", roughness: 0.82, metalness: 0 }),
        );
        floor.rotation.x = -Math.PI / 2;
        floor.receiveShadow = true;
        scene.add(floor);
      }

      async function loadShowroomModel(loader, placement) {
        const gltf = await loader.loadAsync(placement.url);
        const root = gltf.scene ?? gltf.scenes?.[0];
        if (!root) throw new Error("Showroom model scene missing");
        root.position.fromArray(vector(placement.position, [0, 0, 0]));
        root.rotation.fromArray(vector(placement.rotation, [0, 0, 0]));
        root.scale.fromArray(vector(placement.scale, [1, 1, 1]));
        root.traverse((node) => { if (node.isMesh) { node.castShadow = false; node.receiveShadow = false; } });
        scene.add(root);
        return root;
      }

      async function renderShowroom() {
        let sceneConfig;
        try { sceneConfig = JSON.parse(params.get("scene") || "{}"); } catch { throw new Error("Showroom scene input is invalid"); }
        const placements = Array.isArray(sceneConfig.placements) ? sceneConfig.placements.filter((placement) => placement?.visible !== false && placement?.url) : [];
        if (sceneConfig.templateUrl) placements.unshift({ url: sceneConfig.templateUrl, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] });
        if (placements.length === 0) throw new Error("Showroom has no renderable models");

        scene.background = new THREE.Color(sceneConfig.backgroundConfig?.color || "#dfe5ed");
        addShowroomFloor(sceneConfig);
        // Preview artwork uses a deliberately cheaper lighting profile than the
        // interactive visitor scene. Shadow maps for every mesh can stall
        // headless SwiftShader before it gets a chance to signal completion.
        renderer.shadowMap.enabled = false;
        keyLight.castShadow = false;
        const loader = new GLTFLoader();
        const roots = [];
        for (const placement of placements) roots.push(await loadShowroomModel(loader, placement));
        if (sceneConfig.environmentUrl) {
          const hdrTexture = await new RGBELoader().loadAsync(sceneConfig.environmentUrl);
          hdrTexture.mapping = THREE.EquirectangularReflectionMapping;
          scene.environment = hdrTexture;
        } else {
          const pmrem = new THREE.PMREMGenerator(renderer);
          scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
        }

        // A viewer's saved camera may legitimately face an empty part of a
        // room. Cover artwork always frames its selected geometry instead.
        const bounds = new THREE.Box3();
        for (const root of roots) bounds.expandByObject(root);
        if (bounds.isEmpty()) throw new Error("Showroom has no visible bounds");
        const size = bounds.getSize(new THREE.Vector3());
        const center = bounds.getCenter(new THREE.Vector3());
        const distance = Math.max(6, size.length() * 1.15);
        camera.fov = 48;
        camera.position.set(center.x + distance * 0.75, center.y + distance * 0.48, center.z + distance * 0.82);
        camera.lookAt(center.x, center.y + Math.max(0.5, size.y * 0.18), center.z);
        camera.near = Math.max(0.05, distance / 80);
        camera.far = distance * 20;
        camera.updateProjectionMatrix();
      }

      (async () => {
        try {
          if (mode === "showroom") await renderShowroom();
          else if (!assetUrl || !kind) throw new Error("Missing asset URL or kind");
          else if (kind === "MODEL") await renderModel();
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
