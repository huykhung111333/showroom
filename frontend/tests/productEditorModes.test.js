import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { resolveChecklistAction } from "../src/admin/editor/publishChecklistActions.js";

const modeTabsSource = readFileSync(new URL("../src/admin/editor/EditorModeTabs.jsx", import.meta.url), "utf8");
const editorPageSource = readFileSync(new URL("../src/admin/editor/ProductVisualEditorPage.jsx", import.meta.url), "utf8");
const editorHeaderSource = readFileSync(new URL("../src/admin/editor/EditorHeader.jsx", import.meta.url), "utf8");
const canvasToolbarSource = readFileSync(new URL("../src/admin/editor/CanvasToolbar.jsx", import.meta.url), "utf8");
const undoToastSource = readFileSync(new URL("../src/admin/editor/EditorUndoToast.jsx", import.meta.url), "utf8");
const versionPanelSource = readFileSync(new URL("../src/admin/editor/VersionPanel.jsx", import.meta.url), "utf8");
const rightPanelSource = readFileSync(new URL("../src/admin/editor/RightPanel.jsx", import.meta.url), "utf8");
const productInfoSource = readFileSync(new URL("../src/admin/editor/ProductInfoForm.jsx", import.meta.url), "utf8");
const editorLayoutSource = readFileSync(new URL("../src/admin/editor/EditorLayout.jsx", import.meta.url), "utf8");
const commandPaletteSource = readFileSync(new URL("../src/admin/editor/EditorCommandPalette.jsx", import.meta.url), "utf8");
const editorSceneSource = readFileSync(new URL("../src/admin/editor/EditorScene.jsx", import.meta.url), "utf8");
const introPanelSource = readFileSync(new URL("../src/admin/editor/IntroPanel.jsx", import.meta.url), "utf8");
const settingsPanelSource = readFileSync(new URL("../src/admin/editor/SettingsPanel.jsx", import.meta.url), "utf8");
// X3 (MAINT-002) split .pe-* rules out of index.css into their own
// ownership file, loaded by ProductVisualEditorPage.jsx — concatenate both
// so these source-text assertions still find them.
const editorCssSource = readFileSync(new URL("../src/index.css", import.meta.url), "utf8")
  + "\n"
  + readFileSync(new URL("../src/admin/editor/productEditor.css", import.meta.url), "utf8");

describe("Product Editor modes", () => {
  it("does not expose the removed legacy Tour authoring tab", () => {
    assert.ok(!modeTabsSource.includes('mode: "tour"'));
    assert.ok(!editorPageSource.includes('editorMode === "tour"'));
    assert.ok(!editorPageSource.includes('setEditorMode("tour")'));
    assert.ok(!editorPageSource.includes('import { TourPanel }'));
  });

  it("does not advertise the removed Tour keyboard shortcut", () => {
    assert.ok(!editorHeaderSource.includes("shortcuts.tourMode"));
  });

  it("offers an in-place retry when editor data fails to load", () => {
    assert.ok(editorPageSource.includes('data-testid="product-editor-retry"'));
    assert.ok(editorPageSource.includes("setLoadAttempt"));
  });

  it("uses visible, semantic workspace tabs instead of icon-only navigation", () => {
    assert.ok(modeTabsSource.includes('role="tablist"'));
    assert.ok(modeTabsSource.includes('role="tab"'));
    assert.ok(modeTabsSource.includes('className="pe-mode-tab-label"'));
    assert.ok(!modeTabsSource.includes('className="sr-only"'));
  });

  it("uses a flat active workspace tab with an underline instead of a raised card", () => {
    const activeTabCss = editorCssSource.match(/\.pe-mode-tab--active\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    assert.ok(editorCssSource.includes(".pe-mode-tab--active::after"));
    assert.ok(!activeTabCss.includes("border-color:"));
    assert.ok(!activeTabCss.includes("box-shadow:"));
  });

  it("fits the six workspace tabs into two compact rows", () => {
    const modeTabsCss = editorCssSource.match(/\.pe-mode-tabs\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    assert.ok(modeTabsCss.includes("grid-template-columns: repeat(3, minmax(0, 1fr))"));
  });

  it("exposes one labeled history and an explicit annotation tool context", () => {
    assert.ok(!canvasToolbarSource.includes("undoHotspot"));
    assert.ok(!canvasToolbarSource.includes("redoHotspot"));
    assert.ok(canvasToolbarSource.includes("activeToolInstruction"));
    assert.ok(canvasToolbarSource.includes("selectTool"));
  });

  it("supports standard global undo and redo shortcuts", () => {
    assert.ok(editorPageSource.includes('e.key.toLowerCase() === "z"'));
    assert.ok(editorPageSource.includes("undoDraft"));
    assert.ok(editorPageSource.includes("redoDraft"));
  });

  it("offers an accessible undo toast for destructive editor actions", () => {
    assert.ok(editorPageSource.includes("<EditorUndoToast"));
    assert.ok(undoToastSource.includes('role="status"'));
    assert.ok(undoToastSource.includes("undoDraft"));
  });

  it("uses the accessible Admin confirm dialog for draft revert", () => {
    assert.ok(versionPanelSource.includes("ConfirmDialog"));
    assert.ok(versionPanelSource.includes("prepareForDraftReset"));
    assert.ok(!versionPanelSource.includes("confirm("));
  });

  it("keeps a persistent Selection, Product, and Publish inspector", () => {
    assert.ok(rightPanelSource.includes('role="tablist"'));
    assert.ok(rightPanelSource.includes('"selection"'));
    assert.ok(rightPanelSource.includes('"product"'));
    assert.ok(rightPanelSource.includes('"publish"'));
    assert.ok(rightPanelSource.includes("PublishChecklist"));
    assert.ok(rightPanelSource.includes("HotspotForm"));
  });

  it("lets checklist recovery focus identity fields", () => {
    assert.ok(productInfoSource.includes('data-editor-focus="name"'));
    assert.ok(productInfoSource.includes('data-editor-focus="slug"'));
    assert.ok(editorPageSource.includes("editorFocusRequest"));
  });

  it("supports resizable, collapsible panels and focus canvas", () => {
    assert.ok(editorLayoutSource.includes('role="separator"'));
    assert.ok(editorLayoutSource.includes("leftCollapsed"));
    assert.ok(editorLayoutSource.includes("rightCollapsed"));
    assert.ok(canvasToolbarSource.includes("toggleCanvasFocusMode"));
  });

  it("tears down the panel-resize window listeners on unmount, not only on pointerup", () => {
    assert.ok(
      /useEffect\(\(\) => \{\s*return \(\) => activeDragCleanupRef\.current\?\.\(\);/.test(editorLayoutSource),
      "EditorLayout must clean up an in-progress resize drag if it unmounts before pointerup fires",
    );
  });

  it("uses one in-editor draft preview with a separate published viewer", () => {
    assert.ok(editorHeaderSource.includes('setEditorMode(editorMode === "preview"'));
    assert.ok(editorHeaderSource.includes("openPublishedViewer"));
    assert.ok(!editorHeaderSource.includes("draftPreviewToken"));
    assert.ok(editorPageSource.includes("draftBadge"));
  });

  it("offers command discovery and canvas material targeting", () => {
    assert.ok(commandPaletteSource.includes('event.key.toLowerCase() === "k"'));
    assert.ok(commandPaletteSource.includes('role="dialog"'));
    assert.ok(editorSceneSource.includes('editorMode === "variants"'));
    assert.ok(editorSceneSource.includes("setSelectedMaterialTarget"));
  });

  it("separates Appearance and Experience and collapses advanced presentation controls", () => {
    assert.ok(settingsPanelSource.includes('settingsPanel.appearance'));
    assert.ok(settingsPanelSource.includes('settingsPanel.experience'));
    assert.ok(introPanelSource.includes('className="pe-editor-advanced"'));
  });

  it("shows publish history and a draft diff summary", () => {
    assert.ok(versionPanelSource.includes("getChangedSections"));
    assert.ok(versionPanelSource.includes("versionPanel.publishHistory"));
    assert.ok(versionPanelSource.includes('className="pe-publish-diff"'));
  });

  it("keeps secondary editor text and accent above WCAG AA contrast", () => {
    const surface = readColorToken(editorCssSource, "pe-surface");
    const surface2 = readColorToken(editorCssSource, "pe-surface2");
    const secondaryText = readColorToken(editorCssSource, "pe-text2");
    const tertiaryText = readColorToken(editorCssSource, "pe-text3");
    const accent = readColorToken(editorCssSource, "pe-indigo");
    assert.ok(contrastRatio(tertiaryText, surface) >= 4.5);
    assert.ok(contrastRatio(accent, surface) >= 4.5);
    // --pe-text2 is the workhorse secondary-text color used across most panel
    // labels, and --pe-surface2 (not --pe-surface) is the background most of
    // those labels actually render on (sidebar/panel chrome).
    assert.ok(contrastRatio(secondaryText, surface2) >= 4.5);
  });

  it("keeps the Publish button's white label above WCAG AA contrast on its indigo background", () => {
    const publishBtnCss = editorCssSource.match(/\.pe-publish-btn\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    const mixMatch = publishBtnCss.match(/color-mix\(in srgb, var\(--pe-indigo\) (\d+)%, (#[0-9a-f]{6})\)/i);
    assert.ok(mixMatch, "expected .pe-publish-btn background to be a color-mix of --pe-indigo");
    const indigo = readColorToken(editorCssSource, "pe-indigo");
    const background = mixHex(indigo, mixMatch[2].slice(1), Number(mixMatch[1]) / 100);
    assert.ok(contrastRatio("ffffff", background) >= 4.5);
  });
});

describe("Product Editor publish checklist actions", () => {
  it("routes model blockers to the model workspace", () => {
    assert.deepEqual(resolveChecklistAction({ code: "MISSING_MODEL", field: "modelAssetId" }), {
      mode: "asset",
      inspectorTab: "product",
      focusTarget: "model",
    });
  });

  it("routes identity blockers to the Product inspector", () => {
    assert.deepEqual(resolveChecklistAction({ code: "MISSING_SLUG", field: "slug" }), {
      mode: null,
      inspectorTab: "product",
      focusTarget: "slug",
    });
  });

  it("routes gallery and cover blockers to Media", () => {
    assert.deepEqual(resolveChecklistAction({ code: "GALLERY_IMAGE_NOT_FOUND", field: "gallery" }), {
      mode: "gallery",
      inspectorTab: "publish",
      focusTarget: "media",
    });
  });

  it("returns no action for unknown global warnings", () => {
    assert.equal(resolveChecklistAction({ code: "UNKNOWN", field: null }), null);
  });
});

function readColorToken(source, token) {
  const match = source.match(new RegExp(`--${token}:\\s*#([0-9a-f]{6})`, "i"));
  assert.ok(match, `missing --${token}`);
  return match[1];
}

function contrastRatio(foreground, background) {
  const foregroundLuminance = luminance(foreground);
  const backgroundLuminance = luminance(background);
  return (Math.max(foregroundLuminance, backgroundLuminance) + 0.05) /
    (Math.min(foregroundLuminance, backgroundLuminance) + 0.05);
}

function luminance(hex) {
  const channels = hex.match(/../g).map((value) => parseInt(value, 16) / 255);
  const linear = channels.map((value) => value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return (0.2126 * linear[0]) + (0.7152 * linear[1]) + (0.0722 * linear[2]);
}

function mixHex(hexA, hexB, fractionA) {
  const a = hexA.match(/../g).map((value) => parseInt(value, 16));
  const b = hexB.match(/../g).map((value) => parseInt(value, 16));
  return a.map((value, index) => Math.round(value * fractionA + b[index] * (1 - fractionA)))
    .map((value) => value.toString(16).padStart(2, "0")).join("");
}
