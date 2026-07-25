#!/usr/bin/env node

import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import process from "node:process";
import { pipeline } from "node:stream/promises";
import { pathToFileURL } from "node:url";
import { createGzip } from "node:zlib";

const DIST_DIR = path.resolve(import.meta.dirname, "../dist");
const PORT = Number(process.env.E2E_FRONTEND_PORT ?? process.env.PORT ?? 4173);
const CONTENT_TYPES = new Map([
  [".css", "text/css; charset=utf-8"],
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".png", "image/png"],
  [".svg", "image/svg+xml"],
  [".webp", "image/webp"],
]);
const COMPRESSIBLE_EXTENSIONS = new Set([".css", ".html", ".js", ".json", ".svg"]);

export function resolveProductionAsset(requestUrl, distDir = DIST_DIR) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(requestUrl, "http://localhost").pathname);
  } catch {
    return null;
  }
  const candidate = path.resolve(distDir, `.${pathname}`);
  if (candidate !== distDir && !candidate.startsWith(`${distDir}${path.sep}`)) {
    return null;
  }
  return candidate;
}

export function shouldGzip(filePath, acceptEncoding = "") {
  return (
    COMPRESSIBLE_EXTENSIONS.has(path.extname(filePath).toLowerCase()) &&
    /\bgzip\b/i.test(acceptEncoding)
  );
}

export function createProductionServer(distDir = DIST_DIR) {
  return createServer(async (request, response) => {
    const requestedPath = resolveProductionAsset(request.url ?? "/", distDir);
    if (!requestedPath) {
      response.writeHead(400).end("Bad request");
      return;
    }

    const filePath = await resolveFile(requestedPath, distDir);
    if (!filePath) {
      response.writeHead(404).end("Not found");
      return;
    }

    const extension = path.extname(filePath).toLowerCase();
    const headers = {
      "Cache-Control": "no-store",
      "Content-Type": CONTENT_TYPES.get(extension) ?? "application/octet-stream",
      Vary: "Accept-Encoding",
    };
    const gzip = shouldGzip(filePath, request.headers["accept-encoding"]);
    if (gzip) headers["Content-Encoding"] = "gzip";
    response.writeHead(200, headers);
    try {
      if (request.method === "HEAD") {
        response.end();
      } else if (gzip) {
        await pipeline(createReadStream(filePath), createGzip(), response);
      } else {
        await pipeline(createReadStream(filePath), response);
      }
    } catch (error) {
      if (!response.destroyed) response.destroy(error);
    }
  });
}

async function resolveFile(requestedPath, distDir) {
  const requestedStat = await stat(requestedPath).catch(() => null);
  if (requestedStat?.isFile()) return requestedPath;
  if (path.extname(requestedPath)) return null;
  const fallback = path.join(distDir, "index.html");
  return (await stat(fallback).catch(() => null))?.isFile() ? fallback : null;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65_535) {
    throw new Error("E2E_FRONTEND_PORT must be a valid TCP port");
  }
  createProductionServer().listen(PORT, "127.0.0.1", () => {
    console.log(`Production performance server listening on http://127.0.0.1:${PORT}`);
  });
}
