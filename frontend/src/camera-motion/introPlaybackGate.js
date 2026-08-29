// An automatic intro belongs to one stabilized scene generation. It must not
// start during loading and then replay when a delayed room reports ready.
export function createIntroPlaybackGate() {
  const claimedRequestKeys = new Set();

  return {
    claim({ enabled, ready, requestKey }) {
      if (!enabled || !ready || !requestKey || claimedRequestKeys.has(requestKey)) return false;
      claimedRequestKeys.add(requestKey);
      return true;
    },
  };
}
