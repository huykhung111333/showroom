const PUBLIC_ENTRY = "src/public/PublicWebsite.jsx";
export const INITIAL_PUBLIC_JS_GZIP_LIMIT_BYTES = 250 * 1024;
const VIEWER_ENTRIES = [
  {
    source: "src/viewer/ProductViewerExperience.jsx",
    name: "ProductViewerExperience",
  },
  {
    source: "src/showroom-v2/viewer/ShowroomV2Viewer.jsx",
    name: "ShowroomV2Viewer",
  },
];

export function collectStaticImports(manifest, entryKeys) {
  const visited = new Set();
  const pending = [...entryKeys];

  while (pending.length > 0) {
    const key = pending.shift();
    if (visited.has(key)) continue;
    visited.add(key);
    const chunk = manifest[key];
    if (!chunk) continue;
    for (const importedKey of chunk.imports ?? []) {
      if (!visited.has(importedKey)) pending.push(importedKey);
    }
  }

  return visited;
}

export function validatePublicRouteIsolation(manifest) {
  const errors = [];
  const publicKey = findSourceKey(manifest, PUBLIC_ENTRY);
  if (!publicKey) {
    return [`Build manifest is missing ${PUBLIC_ENTRY}`];
  }
  const entryKeys = Object.entries(manifest)
    .filter(([, chunk]) => chunk.isEntry)
    .map(([key]) => key);
  const staticGraph = collectStaticImports(manifest, [
    ...entryKeys,
    publicKey,
  ]);

  for (const key of staticGraph) {
    const chunk = manifest[key];
    if (isThreeChunk(key, chunk)) {
      errors.push(
        `Public catalog static graph eagerly includes ${chunk?.name ?? chunk?.file ?? key}`,
      );
    }
  }

  const publicChunk = manifest[publicKey];
  for (const viewer of VIEWER_ENTRIES) {
    const viewerKey = findChunkKey(manifest, viewer);
    if (!viewerKey) {
      errors.push(`Build manifest is missing ${viewer.source}`);
      continue;
    }
    if (!(publicChunk.dynamicImports ?? []).includes(viewerKey)) {
      errors.push(`${viewer.source} must be a direct PublicWebsite dynamic import`);
    }
    if (staticGraph.has(viewerKey)) {
      errors.push(`${viewer.source} leaked into the public catalog static graph`);
    }
  }

  const viewerFiles = VIEWER_ENTRIES
    .map((viewer) => findChunkKey(manifest, viewer))
    .filter(Boolean)
    .map((key) => manifest[key]?.file);
  if (
    viewerFiles.length === VIEWER_ENTRIES.length &&
    new Set(viewerFiles).size !== VIEWER_ENTRIES.length
  ) {
    errors.push("Product and showroom viewers must use separate lazy chunks");
  }

  return errors;
}

export function validateProductViewerPostProcessingIsolation(manifest) {
  const productViewer = VIEWER_ENTRIES[0];
  const viewerKey = findChunkKey(manifest, productViewer);
  if (!viewerKey) return [`Build manifest is missing ${productViewer.source}`];
  const staticGraph = collectStaticImports(manifest, [viewerKey]);
  return [...staticGraph].flatMap((key) => {
    const chunk = manifest[key] ?? {};
    const identity = [key, chunk.file, chunk.name, chunk.src]
      .filter(Boolean)
      .join(" ");
    return /showroom-postprocessing|ShowroomPostProcessingPipeline/i.test(identity)
      ? [`Product viewer static graph includes showroom post-processing chunk ${chunk.file ?? key}`]
      : [];
  });
}

export function validateShowroomProductModalIsolation(manifest) {
  const showroomViewer = VIEWER_ENTRIES[1];
  const viewerKey = findChunkKey(manifest, showroomViewer);
  if (!viewerKey) return [`Build manifest is missing ${showroomViewer.source}`];
  const staticGraph = collectStaticImports(manifest, [viewerKey]);
  return [...staticGraph].flatMap((key) => {
    const chunk = manifest[key] ?? {};
    const identity = [key, chunk.file, chunk.name, chunk.src]
      .filter(Boolean)
      .join(" ");
    return /(?:^|[/_-])ProductViewerExperience(?:[./_-]|$)/i.test(identity)
      ? [`Showroom viewer static graph includes product modal renderer ${chunk.file ?? key}`]
      : [];
  });
}

export function measureInitialPublicJavaScript(manifest, gzipSizesByFile) {
  const publicKey = findSourceKey(manifest, PUBLIC_ENTRY);
  if (!publicKey) {
    return {
      totalBytes: 0,
      files: [],
      errors: [`Build manifest is missing ${PUBLIC_ENTRY}`],
    };
  }

  const entryKeys = Object.entries(manifest)
    .filter(([, chunk]) => chunk.isEntry)
    .map(([key]) => key);
  const staticGraph = collectStaticImports(manifest, [...entryKeys, publicKey]);
  const files = [...staticGraph]
    .map((key) => manifest[key]?.file)
    .filter((file) => file?.endsWith(".js"));
  const uniqueFiles = [...new Set(files)];
  const errors = uniqueFiles
    .filter((file) => !Number.isFinite(gzipSizesByFile[file]))
    .map((file) => `Missing gzip measurement for ${file}`);
  const totalBytes = uniqueFiles.reduce(
    (total, file) => total + (gzipSizesByFile[file] ?? 0),
    0,
  );

  return { totalBytes, files: uniqueFiles, errors };
}

export function validateInitialPublicJavaScript(
  manifest,
  gzipSizesByFile,
  limitBytes = INITIAL_PUBLIC_JS_GZIP_LIMIT_BYTES,
) {
  const measurement = measureInitialPublicJavaScript(manifest, gzipSizesByFile);
  const errors = [...measurement.errors];
  if (measurement.totalBytes > limitBytes) {
    errors.push(
      `Initial public JavaScript is ${formatKiB(measurement.totalBytes)} gzip; budget is ${formatKiB(limitBytes)}`,
    );
  }
  return { ...measurement, errors };
}

function findSourceKey(manifest, source) {
  const normalizedSource = normalizePath(source);
  return Object.entries(manifest).find(
    ([key, chunk]) =>
      normalizePath(key) === normalizedSource ||
      normalizePath(chunk.src) === normalizedSource,
  )?.[0];
}

function findChunkKey(manifest, { source, name }) {
  return (
    findSourceKey(manifest, source) ??
    Object.entries(manifest).find(([, chunk]) => chunk.name === name)?.[0]
  );
}

function isThreeChunk(key, chunk = {}) {
  const identity = [key, chunk.file, chunk.name, chunk.src]
    .filter(Boolean)
    .map(normalizePath)
    .join(" ");
  return /(?:^|[/_-])three(?:-vendor|[/_-])|@react-three/.test(identity);
}

function normalizePath(value = "") {
  return value.replaceAll("\\", "/");
}

function formatKiB(bytes) {
  return `${(bytes / 1024).toFixed(1)} KiB`;
}
