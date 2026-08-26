export const PRODUCT_EDITOR_CONTEXTS = Object.freeze({
  PRODUCT: "product",
  APPEARANCE: "appearance",
  EXPERIENCE: "experience",
});

const CONTEXT_DEFINITIONS = Object.freeze({
  [PRODUCT_EDITOR_CONTEXTS.PRODUCT]: { modes: ["asset"], defaultMode: "asset", inspectorTab: "product" },
  [PRODUCT_EDITOR_CONTEXTS.APPEARANCE]: { modes: ["settings", "variants"], defaultMode: "settings", inspectorTab: "selection" },
  [PRODUCT_EDITOR_CONTEXTS.EXPERIENCE]: { modes: ["gallery", "hotspot", "intro"], defaultMode: "gallery", inspectorTab: "selection" },
});

export function getProductEditorContextForMode(mode) {
  return Object.entries(CONTEXT_DEFINITIONS).find(([, definition]) => definition.modes.includes(mode))?.[0]
    ?? PRODUCT_EDITOR_CONTEXTS.PRODUCT;
}

export function getDefaultProductEditorModeForContext(context) {
  return CONTEXT_DEFINITIONS[context]?.defaultMode ?? CONTEXT_DEFINITIONS[PRODUCT_EDITOR_CONTEXTS.PRODUCT].defaultMode;
}

export function getProductEditorModesForContext(context) {
  return [...(CONTEXT_DEFINITIONS[context]?.modes ?? CONTEXT_DEFINITIONS[PRODUCT_EDITOR_CONTEXTS.PRODUCT].modes)];
}

export function resolveProductEditorContextSelection(context, currentMode) {
  const definition = CONTEXT_DEFINITIONS[context] ?? CONTEXT_DEFINITIONS[PRODUCT_EDITOR_CONTEXTS.PRODUCT];
  return {
    mode: definition.modes.includes(currentMode) ? currentMode : definition.defaultMode,
    inspectorTab: definition.inspectorTab,
  };
}
