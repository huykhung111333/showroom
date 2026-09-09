export async function waitForBackendHealth({
  url, child, timeoutMs = 60_000, requestTimeoutMs = 1_000,
  now = Date.now, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  fetchImpl = fetch,
}) {
  const started = now();
  let lastStatus = "unreachable";
  while (now() - started < timeoutMs) {
    if (child.exitCode !== null || child.signalCode != null) {
      throw new Error(`Backend exited before health check: exit=${child.exitCode}, signal=${child.signalCode ?? "none"}`);
    }
    const remaining = timeoutMs - (now() - started);
    const response = await fetchImpl(url, {
      signal: AbortSignal.timeout(Math.max(1, Math.min(requestTimeoutMs, remaining))),
    }).catch(() => null);
    lastStatus = response?.status ?? "unreachable";
    await response?.body?.cancel();
    if (lastStatus === 200) return { elapsedMs: now() - started };
    await sleep(Math.min(100, Math.max(0, timeoutMs - (now() - started))));
  }
  throw new Error(`Backend health deadline exceeded: elapsedMs=${now() - started}, lastStatus=${lastStatus}, exit=${child.exitCode}, signal=${child.signalCode ?? "none"}`);
}
