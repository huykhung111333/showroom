// GLB binary header constants
const GLB_MAGIC = 0x46546c67; // "glTF" as uint32 little-endian
const GLB_VERSION_2 = 2;
const GLB_HEADER_BYTES = 12; // magic(4) + version(4) + length(4)
const DEFAULT_MAX_MODEL_BYTES = 100 * 1024 * 1024; // 100 MB fallback

/**
 * Validates a File object as a GLB model.
 * Returns null when valid, or a human-readable error string.
 *
 * @param {File} file
 * @param {number|null} maxBytes — from capabilities.maxBytesByKind.MODEL; null uses 100 MB default
 * @returns {Promise<string|null>}
 */
export async function validateGlbFile(file, maxBytes = null) {
  if (!file) return "No file selected.";

  const ext = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
  if (ext !== ".glb") {
    return `Only .glb files are supported. Got: ${ext || "(no extension)"}`;
  }

  const limit = typeof maxBytes === "number" && maxBytes > 0
    ? maxBytes
    : DEFAULT_MAX_MODEL_BYTES;

  if (file.size > limit) {
    const limitMB = (limit / (1024 * 1024)).toFixed(0);
    const fileMB = (file.size / (1024 * 1024)).toFixed(1);
    return `File is too large (${fileMB} MB). Maximum allowed size is ${limitMB} MB.`;
  }

  if (file.size < GLB_HEADER_BYTES) {
    return "File is too small to be a valid GLB (must be at least 12 bytes).";
  }

  const headerBytes = await readFileSlice(file, 0, GLB_HEADER_BYTES);
  if (!headerBytes) return "Could not read file header.";

  const view = new DataView(headerBytes);
  const magic = view.getUint32(0, true);
  if (magic !== GLB_MAGIC) {
    return "File does not appear to be a valid GLB (invalid magic bytes).";
  }

  const version = view.getUint32(4, true);
  if (version !== GLB_VERSION_2) {
    return `Unsupported GLB version ${version}. Only GLB version 2 is supported.`;
  }

  return null;
}

/**
 * Read a byte slice from a File. Returns null if the Blob.arrayBuffer API is unavailable.
 */
async function readFileSlice(file, start, end) {
  try {
    const slice = file.slice(start, end);
    return await slice.arrayBuffer();
  } catch {
    return null;
  }
}
