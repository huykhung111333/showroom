// Adapted from Shopify/screenshot-glb 4.1.0's FileServer (MIT; see NOTICE.md).
// Unlike upstream, this is a strict localhost-only static server: decoded URL
// paths may never escape its generated workspace and it does not resolve any
// remote URL.
import { createServer } from "node:http";
import { stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import path from "node:path";

const MIME_TYPES = Object.freeze({
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".bin": "application/octet-stream",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".hdr": "image/vnd.radiance",
});

export async function startRestrictedFileServer(workspace) {
  const root = path.resolve(workspace);
  const server = createServer(async (request, response) => {
    try {
      if (!request.url || request.method !== "GET") return respond(response, 405);
      const pathname = new URL(request.url, "http://127.0.0.1").pathname;
      const relative = decodeURIComponent(pathname).replace(/^\/+/, "");
      if (!relative || relative.includes("\\") || relative.split("/").includes("..")) return respond(response, 400);
      const filename = path.resolve(root, ...relative.split("/"));
      const inside = path.relative(root, filename);
      if (inside.startsWith("..") || path.isAbsolute(inside)) return respond(response, 403);
      const details = await stat(filename);
      if (!details.isFile()) return respond(response, 404);
      response.writeHead(200, {
        "Content-Type": MIME_TYPES[path.extname(filename).toLowerCase()] ?? "application/octet-stream",
        "Content-Length": details.size,
        "Cache-Control": "no-store",
        "Access-Control-Allow-Origin": "*",
      });
      createReadStream(filename).pipe(response);
    } catch (error) {
      respond(response, error?.code === "ENOENT" ? 404 : 500);
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address();
  return {
    origin: `http://127.0.0.1:${port}`,
    async close() { await new Promise((resolve) => server.close(resolve)); },
  };
}

function respond(response, status) {
  response.writeHead(status, { "Cache-Control": "no-store" });
  response.end();
}
