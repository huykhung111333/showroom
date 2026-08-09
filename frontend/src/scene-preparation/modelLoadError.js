const TIMEOUT_PATTERN = /(?:^|\b)(?:timeout|timed[_ -]?out)(?:\b|$)/i;
const NOT_FOUND_PATTERN = /(?:\b404\b|\bnot found\b)/i;
const NETWORK_PATTERN = /(?:failed to fetch|network\s*error|cors|connection (?:refused|reset)|load failed)/i;
const INVALID_MODEL_PATTERN = /(?:invalid (?:glb|gltf)|parse|parsing gltf|unexpected token|unsupported|malformed|magic)/i;

export function resolveModelLoadErrorKey(reason) {
  const message = typeof reason === "string" ? reason.trim() : "";
  if (TIMEOUT_PATTERN.test(message)) return "modelLoadTimeout";
  if (NOT_FOUND_PATTERN.test(message)) return "modelFileNotFound";
  if (NETWORK_PATTERN.test(message)) return "modelLoadNetwork";
  if (INVALID_MODEL_PATTERN.test(message)) return "modelFileInvalid";
  return "modelFileFailedToLoad";
}
