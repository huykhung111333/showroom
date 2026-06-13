// 24 h max-age with a 7-day stale-while-revalidate window for most assets.
// Versioned keys (e.g. model-v1.glb, env-v2.hdr) get a 1-year immutable TTL
// because content at a versioned path never changes.
const PUBLIC_CACHE_CONTROL = "public, max-age=86400, stale-while-revalidate=604800";
const IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable";

function isVersionedKey(key) {
  return /-v\d+\.[a-z0-9]+$/i.test(key.split("/").pop());
}
const ALLOWED_METHODS = "GET, HEAD, OPTIONS";
const ALLOWED_HEADERS = "Range, If-None-Match";
const EXPOSED_HEADERS = "Accept-Ranges, Content-Length, Content-Range, ETag";
const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

// Exact segment prefixes that must never be served publicly.
// A key is blocked when it equals the prefix exactly or starts with "<prefix>/".
const PRIVATE_PREFIXES = ["uploads", "private", "temp", "backups", "showroom-assets/private"];

function isPrivateKey(key) {
  for (const prefix of PRIVATE_PREFIXES) {
    if (key === prefix || key.startsWith(prefix + "/")) return true;
  }
  return false;
}

export default {
  fetch(request, env) {
    return handleRequest(request, env);
  },
};

export async function handleRequest(request, env) {
  const url = new URL(request.url);

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: createCorsHeaders(),
    });
  }

  if (!["GET", "HEAD"].includes(request.method)) {
    return jsonResponse({ message: "Method not allowed" }, 405, {
      Allow: ALLOWED_METHODS,
    });
  }

  if (url.pathname === "/healthz") {
    return jsonResponse({ success: true, service: "showroom-asset-proxy" });
  }

  let key;
  try {
    key = parsePublicAssetKey(url.pathname);
  } catch {
    return jsonResponse({ message: "Invalid asset path" }, 400);
  }

  if (!key) {
    return jsonResponse({ message: "Asset path is required" }, 404);
  }

  if (isPrivateKey(key)) {
    return jsonResponse({ message: "Not found" }, 404);
  }

  // Only request a partial response from R2 when the client actually sent a Range header
  // on a GET. HEAD requests ignore Range per HTTP semantics, and object.range must not
  // be used to infer whether the original request was a range request.
  const rangeHeader = request.headers.get("Range");
  const isRangeRequest = request.method === "GET" && rangeHeader !== null;

  const getOptions = { onlyIf: request.headers };
  if (isRangeRequest) {
    getOptions.range = request.headers;
  }

  const object = await env.ASSET_BUCKET.get(key, getOptions);

  if (!object) {
    return jsonResponse({ message: "Not found" }, 404);
  }

  if (!("body" in object)) {
    return new Response(null, {
      status: 304,
      headers: createAssetHeaders(object, key, false),
    });
  }

  const headers = createAssetHeaders(object, key, isRangeRequest);
  const isPartialResponse = isRangeRequest && Boolean(object.range);

  return new Response(request.method === "HEAD" ? null : object.body, {
    status: isPartialResponse ? 206 : 200,
    headers,
  });
}

export function parsePublicAssetKey(pathname) {
  const encodedSegments = pathname.replace(/^\/+/, "").split("/");
  if (encodedSegments.length === 1 && encodedSegments[0] === "") return "";

  const segments = encodedSegments.map((segment) => decodeURIComponent(segment));
  if (
    segments.some(
      (segment) =>
        segment.length === 0 ||
        segment === "." ||
        segment === ".." ||
        segment.includes("\\") ||
        !SAFE_SEGMENT.test(segment),
    )
  ) {
    throw new Error("Unsafe asset path");
  }

  return segments.join("/");
}

function createAssetHeaders(object, key, isRangeRequest) {
  const headers = createCorsHeaders();
  object.writeHttpMetadata?.(headers);
  headers.set("Accept-Ranges", "bytes");
  headers.set("Cache-Control", isVersionedKey(key) ? IMMUTABLE_CACHE_CONTROL : PUBLIC_CACHE_CONTROL);
  headers.set("Cross-Origin-Resource-Policy", "cross-origin");
  if (object.httpEtag) {
    headers.set("ETag", object.httpEtag);
  }

  if (isRangeRequest && object.range) {
    const offset = object.range.offset ?? 0;
    const length = object.range.length ?? object.size;
    headers.set("Content-Range", `bytes ${offset}-${offset + length - 1}/${object.size}`);
    headers.set("Content-Length", String(length));
  } else if (Number.isFinite(object.size)) {
    headers.set("Content-Length", String(object.size));
  }

  return headers;
}

function createCorsHeaders() {
  return new Headers({
    "Access-Control-Allow-Headers": ALLOWED_HEADERS,
    "Access-Control-Allow-Methods": ALLOWED_METHODS,
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Expose-Headers": EXPOSED_HEADERS,
    "Timing-Allow-Origin": "*",
  });
}

function jsonResponse(body, status = 200, extraHeaders = {}) {
  const headers = createCorsHeaders();
  headers.set("Cache-Control", "no-store");
  headers.set("Content-Type", "application/json; charset=utf-8");
  for (const [name, value] of Object.entries(extraHeaders)) {
    headers.set(name, value);
  }
  return new Response(JSON.stringify(body), { status, headers });
}
