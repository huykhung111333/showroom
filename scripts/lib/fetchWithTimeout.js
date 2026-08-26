const DEFAULT_TIMEOUT_MS = 15_000;

/**
 * Give release automation a bounded network wait without discarding a caller's
 * own abort signal. The supplied fetch implementation keeps this helper easy
 * to exercise in Node tests and usable by authenticated script clients.
 */
export async function fetchWithTimeout(fetchImpl, url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const timeout = Number(timeoutMs);
  if (!Number.isFinite(timeout) || timeout <= 0) {
    throw new Error("Request timeout must be a positive number of milliseconds.");
  }

  const controller = new AbortController();
  const externalSignal = options.signal;
  const abortForCaller = () => controller.abort(externalSignal.reason);
  if (externalSignal?.aborted) abortForCaller();
  else externalSignal?.addEventListener("abort", abortForCaller, { once: true });
  const timer = setTimeout(() => controller.abort(new Error(`Request timed out after ${timeout}ms.`)), timeout);

  try {
    return await fetchImpl(url, { ...options, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted && !externalSignal?.aborted) {
      throw new Error(`Request timed out after ${timeout}ms.`, { cause: error });
    }
    throw error;
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener("abort", abortForCaller);
  }
}
