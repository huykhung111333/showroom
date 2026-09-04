import { randomUUID } from "node:crypto";
import { readFile, rm, stat } from "node:fs/promises";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const CHILD_SCRIPT = fileURLToPath(new URL("../../scripts/assetDerivativeTransformChild.js", import.meta.url));

export async function runDerivativeTransformSubprocess({
  inputPath,
  outputPath,
  tier,
  timeoutMs = 3 * 60 * 1000,
  maxOldSpaceMb = 512,
  maxOutputBytes = 256 * 1024 * 1024,
  signal,
}) {
  const timeout = normalizeInteger(timeoutMs, 10_000, 15 * 60 * 1000, "timeout");
  const heapMb = normalizeInteger(maxOldSpaceMb, 128, 2048, "memory limit");
  const outputLimit = normalizeInteger(maxOutputBytes, 1, 1024 * 1024 * 1024, "output limit");
  const metricsPath = `${outputPath}.metrics-${randomUUID()}.json`;
  const child = spawn(process.execPath, [
    `--max-old-space-size=${heapMb}`,
    CHILD_SCRIPT,
    inputPath,
    outputPath,
    tier,
    metricsPath,
  ], {
    stdio: ["ignore", "ignore", "pipe"],
    windowsHide: true,
  });
  let stderr = "";
  child.stderr.on("data", (chunk) => {
    if (stderr.length < 4096) stderr += String(chunk).slice(0, 4096 - stderr.length);
  });

  try {
    await waitForChild(child, { timeout, signal, outputPath, outputLimit, getStderr: () => stderr });
    const outputStat = await stat(outputPath).catch(() => null);
    if (!outputStat?.isFile() || outputStat.size > outputLimit) {
      throw transformError("DERIVATIVE_TRANSFORM_OUTPUT_LIMIT", "Derivative transform exceeded its output limit");
    }
    const payload = JSON.parse(await readFile(metricsPath, "utf8"));
    if (!payload?.recipe || !payload?.before || !payload?.after) {
      throw transformError("DERIVATIVE_TRANSFORM_INVALID_RESULT", "Derivative transform returned invalid metrics");
    }
    return payload;
  } catch (error) {
    if (error?.code) throw error;
    throw transformError(
      "DERIVATIVE_TRANSFORM_FAILED",
      stderr.trim() ? "Derivative transform subprocess failed" : "Derivative transform did not complete",
    );
  } finally {
    child.kill();
    await rm(metricsPath, { force: true }).catch(() => {});
  }
}

function waitForChild(child, { timeout, signal, outputPath, outputLimit, getStderr }) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearInterval(outputTimer);
      signal?.removeEventListener("abort", onAbort);
      callback(value);
    };
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish(reject, transformError("DERIVATIVE_TRANSFORM_TIMEOUT", "Derivative transform timed out"));
    }, timeout);
    let checkingOutput = false;
    const outputTimer = setInterval(async () => {
      if (checkingOutput || settled) return;
      checkingOutput = true;
      const details = await stat(outputPath).catch(() => null);
      checkingOutput = false;
      if (details?.size > outputLimit) {
        child.kill("SIGKILL");
        finish(reject, transformError("DERIVATIVE_TRANSFORM_OUTPUT_LIMIT", "Derivative transform exceeded its output limit"));
      }
    }, 100);
    outputTimer.unref?.();
    const onAbort = () => {
      child.kill("SIGKILL");
      finish(reject, transformError("DERIVATIVE_TRANSFORM_ABORTED", "Derivative transform was aborted"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    child.once("error", () => finish(reject, transformError(
      "DERIVATIVE_TRANSFORM_SPAWN_FAILED",
      "Derivative transform subprocess could not start",
    )));
    child.once("exit", (code, terminationSignal) => {
      if (code === 0) finish(resolve);
      else if (terminationSignal) finish(reject, transformError(
        "DERIVATIVE_TRANSFORM_TERMINATED",
        "Derivative transform subprocess was terminated",
      ));
      else finish(reject, parseChildError(getStderr?.()));
    });
  });
}

function parseChildError(stderr) {
  const firstLine = String(stderr ?? "").trim().split(/\r?\n/, 1)[0];
  try {
    const payload = JSON.parse(firstLine);
    if (typeof payload?.code === "string" && /^DERIVATIVE_|^INVALID_/.test(payload.code)) {
      return transformError(payload.code.slice(0, 100), String(payload.message ?? "Derivative transform failed").slice(0, 300));
    }
  } catch {
    // Older child output or a runtime crash has no structured taxonomy.
  }
  return transformError("DERIVATIVE_TRANSFORM_FAILED", "Derivative transform subprocess failed");
}

function normalizeInteger(value, minimum, maximum, label) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw transformError("INVALID_DERIVATIVE_WORKER_CONFIG", `Invalid derivative ${label}`);
  }
  return parsed;
}

function transformError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}
