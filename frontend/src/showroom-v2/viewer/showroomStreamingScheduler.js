import { placementModelUrl } from "../scenePerformance.js";

const STREAMING_PROFILES = Object.freeze({
  high: Object.freeze({ criticalUrlBudget: 6, maxConcurrent: 6 }),
  balanced: Object.freeze({ criticalUrlBudget: 4, maxConcurrent: 4 }),
  constrained: Object.freeze({ criticalUrlBudget: 2, maxConcurrent: 2 }),
});

function vec3(value, fallback) {
  return Array.isArray(value) && value.length >= 3
    ? value.map((entry, index) => Number.isFinite(Number(entry)) ? Number(entry) : fallback[index])
    : fallback;
}

function rankPlacement(placement, spawnPosition, spawnDirection) {
  const [x, , z] = vec3(placement?.position, [0, 0, 0]);
  const dx = x - spawnPosition[0];
  const dz = z - spawnPosition[2];
  const distance = Math.hypot(dx, dz);
  const directionLength = Math.hypot(dx, dz) || 1;
  const facing = ((dx / directionLength) * spawnDirection[0]) + ((dz / directionLength) * spawnDirection[2]);
  // Assets close to the visitor and in front of the initial camera are most
  // likely to be visible before background streaming catches up.
  return distance - (facing * 4) - (placement?.isRoomShell === true ? 1_000 : 0);
}

export function getShowroomStreamingProfile(tier) {
  return STREAMING_PROFILES[tier] ?? STREAMING_PROFILES.balanced;
}

export function buildShowroomStreamingPlan(placements, {
  spawnPosition = [0, 0, 0],
  spawnDirection = [0, 0, -1],
  tier = "balanced",
} = {}) {
  const position = vec3(spawnPosition, [0, 0, 0]);
  const direction = vec3(spawnDirection, [0, 0, -1]);
  const ranked = new Map();
  for (const placement of Array.isArray(placements) ? placements : []) {
    if (placement?.visible === false || placement?.asset?.kind === "IMAGE") continue;
    const url = placementModelUrl(placement);
    if (!url) continue;
    const score = rankPlacement(placement, position, direction);
    const previous = ranked.get(url);
    if (previous == null || score < previous) ranked.set(url, score);
  }
  const urls = [...ranked.entries()]
    .sort(([leftUrl, leftScore], [rightUrl, rightScore]) => leftScore - rightScore || leftUrl.localeCompare(rightUrl))
    .map(([url]) => url);
  const profile = getShowroomStreamingProfile(tier);
  return {
    criticalUrls: urls.slice(0, profile.criticalUrlBudget),
    deferredUrls: urls.slice(profile.criticalUrlBudget),
    maxConcurrent: profile.maxConcurrent,
  };
}

export function createShowroomStreamingScheduler({ criticalUrls = [], deferredUrls = [], maxConcurrent = 1 } = {}) {
  const concurrency = Math.max(1, Math.floor(Number(maxConcurrent) || 1));
  const requested = new Set();
  const settled = new Set();
  const listeners = new Set();
  let queue = [...new Set([...criticalUrls, ...deferredUrls])];
  let currentSnapshot;

  function outstanding() {
    let count = 0;
    for (const url of requested) if (!settled.has(url)) count += 1;
    return count;
  }

  function pump() {
    while (outstanding() < concurrency && queue.length > 0) {
      const url = queue.shift();
      if (requested.has(url)) continue;
      requested.add(url);
    }
  }

  function refreshSnapshot() {
    currentSnapshot = {
      requestedUrls: [...requested],
      queuedCount: queue.filter((url) => !requested.has(url)).length,
      settledCount: settled.size,
    };
    return currentSnapshot;
  }

  function notify() {
    for (const listener of listeners) listener();
  }

  pump();
  refreshSnapshot();
  return {
    getSnapshot: () => currentSnapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    markSettled(url) {
      if (!requested.has(url) || settled.has(url)) return currentSnapshot;
      settled.add(url);
      pump();
      refreshSnapshot();
      notify();
      return currentSnapshot;
    },
    prioritize(urls) {
      const wanted = [...new Set(Array.isArray(urls) ? urls : [])]
        .filter((url) => !requested.has(url));
      const wantedSet = new Set(wanted);
      queue = [...wanted, ...queue.filter((url) => !requested.has(url) && !wantedSet.has(url))];
      pump();
      refreshSnapshot();
      notify();
      return currentSnapshot;
    },
  };
}
