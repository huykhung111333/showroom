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
const productEditorLayoutSource = readFileSync(new URL("../src/admin/editor/productEditorLayoutState.js", import.meta.url), "utf8");
const assetPanelSource = readFileSync(new URL("../src/admin/editor/AssetPanel.jsx", import.meta.url), "utf8");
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

  it("uses a two-level workspace hierarchy instead of a flat all-tasks menu", () => {
    assert.ok(modeTabsSource.includes('role="navigation"'));
    assert.ok(modeTabsSource.includes('aria-current={active ? "page" : undefined}'));
    assert.ok(modeTabsSource.includes("PRODUCT_EDITOR_NAVIGATION_GROUPS"));
    assert.ok(modeTabsSource.includes('role="tablist"'));
    assert.ok(modeTabsSource.includes('role="tab"'));
    assert.ok(modeTabsSource.includes("pe-workspace-nav__contexts"));
    assert.ok(modeTabsSource.includes("pe-workspace-nav__section-actions"));
    assert.ok(!editorPageSource.includes('role="tabpanel"'));
    assert.ok(editorPageSource.includes('role="region"'));
  });

  it("keeps Daylight and Showcase mutually exclusive with an accessible explanation", () => {
    assert.ok(settingsPanelSource.includes('role="group" aria-label={t("settingsPanel.presentation")}'));
    assert.ok(settingsPanelSource.includes("daylightUnavailableInShowcase"));
    assert.ok(settingsPanelSource.includes("showcaseUnavailableInDaylight"));
  });

  it("uses text-only workspace navigation to preserve label width in narrow panels", () => {
    assert.ok(!modeTabsSource.includes('from "lucide-react"'));
    assert.ok(!modeTabsSource.includes("<Icon"));
  });

  it("uses a compact active workspace navigation item instead of a raised tab", () => {
    const activeItemCss = editorCssSource.match(/\.pe-workspace-nav__item\.is-active\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    assert.ok(activeItemCss.includes("border-color:"));
    assert.ok(activeItemCss.includes("background:"));
    assert.ok(!activeItemCss.includes("box-shadow:"));
  });

  it("shows only the selected workspace's tasks beneath the primary context bar", () => {
    const workspaceContextsCss = editorCssSource.match(/\.pe-workspace-nav__contexts\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    assert.ok(workspaceContextsCss.includes("grid-template-columns: repeat(3, minmax(0, 1fr))"));
    assert.ok(modeTabsSource.includes("PRODUCT_EDITOR_NAVIGATION_GROUPS"));
    assert.ok(!modeTabsSource.includes("pe-mode-subtabs"));
    assert.ok(!modeTabsSource.includes("PRODUCT_EDITOR_CONTEXTS"));
    assert.ok(modeTabsSource.includes('editorMode === "preview") return null'));
    assert.ok(!modeTabsSource.includes("pe-workspace-nav__group-label"));
    assert.ok(editorCssSource.includes(".pe-workspace-nav__item"));
  });

  it("uses the Showroom-style compact workspace switcher in a narrow sidebar", () => {
    const compactTriggerCss = editorCssSource.match(/\.pe-workspace-nav__compact-switcher__trigger\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    const compactValueCss = editorCssSource.match(/\.pe-workspace-nav__compact-value\s*\{[\s\S]*?\n\}/)?.[0] ?? "";

    assert.ok(modeTabsSource.includes('aria-haspopup="menu"'));
    assert.ok(modeTabsSource.includes('role="menu"'));
    assert.ok(modeTabsSource.includes("pe-workspace-nav__compact"));
    assert.ok(editorCssSource.includes("container-name: product-editor-sidebar"));
    assert.ok(editorCssSource.includes("@container product-editor-sidebar (max-width: 229px)"));
    assert.ok(compactTriggerCss.includes("border: 0"));
    assert.ok(compactValueCss.includes("display: inline-flex"));
  });

  it("uses full-width workspace links and lets the Model library use the panel height", () => {
    const navItemCss = editorCssSource.match(/\.pe-workspace-nav__item\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    const assetPanelCss = editorCssSource.match(/\.pe-asset-panel\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    const assetListCss = editorCssSource.match(/\.pe-asset-list\s*\{[\s\S]*?\n\}/)?.[0] ?? "";

    assert.ok(navItemCss.includes("flex: 1 1 0"));
    assert.ok(assetPanelSource.includes("const PAGE_SIZE = 8"));
    assert.ok(assetPanelCss.includes("min-height: 100%"));
    assert.ok(assetListCss.includes("flex: 1 1 auto"));
    assert.ok(assetListCss.includes("scrollbar-width: thin"));
    assert.ok(editorCssSource.includes(".pe-asset-list::-webkit-scrollbar"));
  });

  it("exposes one labeled history and an explicit annotation tool context", () => {
    assert.ok(!canvasToolbarSource.includes("undoHotspot"));
    assert.ok(!canvasToolbarSource.includes("redoHotspot"));
    assert.ok(canvasToolbarSource.includes("activeToolInstruction"));
    assert.ok(canvasToolbarSource.includes("selectTool"));
  });

  it("supports standard global undo and redo shortcuts", () => {
    assert.ok(editorPageSource.includes("resolveProductEditorCommandShortcut"));
    assert.ok(editorPageSource.includes('command === "undo"'));
    assert.ok(editorPageSource.includes('command === "redo"'));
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

  it("routes the inspector by context instead of reserving fixed tabs", () => {
    assert.ok(!rightPanelSource.includes('role="tablist"'));
    assert.ok(rightPanelSource.includes('selectedHotspotLocalId ? <HotspotForm'));
    assert.ok(rightPanelSource.includes('inspectorTab === "publish"'));
    assert.ok(rightPanelSource.includes('inspectorTab === "product"'));
    assert.ok(rightPanelSource.includes("PublishChecklist"));
    assert.ok(rightPanelSource.includes("ProductInfoForm"));
  });

  it("keeps secondary product metadata on demand", () => {
    assert.ok(productInfoSource.includes('<details className="pe-product-info-advanced">'));
    assert.ok(productInfoSource.includes('productInfoForm.additionalDetails'));
  });

  it("lets checklist recovery focus identity fields", () => {
    assert.ok(productInfoSource.includes('data-editor-focus="name"'));
    assert.ok(productInfoSource.includes('data-editor-focus="slug"'));
    assert.ok(editorPageSource.includes("editorFocusRequest"));
  });

  it("inherits resizable collapsible panel rails from the Showroom editor", () => {
    assert.ok(editorLayoutSource.includes('role="separator"'));
    assert.ok(editorLayoutSource.includes("PanelToggle"));
    assert.ok(editorLayoutSource.includes("leftCollapsed"));
    assert.ok(editorLayoutSource.includes("rightCollapsed"));
    assert.ok(editorLayoutSource.includes("editorMode"));
    assert.ok(editorLayoutSource.includes("inspectorTab"));
    assert.ok(editorLayoutSource.includes("signalPanelActivity"));
    assert.ok(productEditorLayoutSource.includes("leftWidth: 300"));
    assert.ok(editorLayoutSource.includes("localStorage"));
    assert.ok(editorCssSource.includes(".pe-sidebar-left.is-collapsed.has-activity"));
    assert.ok(editorCssSource.includes(".pe-sidebar-right.is-collapsed.has-activity"));
    assert.ok(canvasToolbarSource.includes("toggleCanvasFocusMode"));
  });

  it("keeps inline panel toggles clear of the final workspace context without shrinking the navigation", () => {
    const finalWorkspaceContextCss = editorCssSource.match(/\.pe-workspace-nav__context:last-child\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    const releaseCss = editorCssSource.match(/\.pe-inspector-release\s*\{[\s\S]*?\n\}/)?.[0] ?? "";

    assert.ok(finalWorkspaceContextCss.includes("padding-right: 30px"));
    assert.ok(releaseCss.includes("padding: 0.55rem 0.75rem 0.55rem 42px"));
    assert.ok(!editorCssSource.includes("right: -34px"));
    assert.ok(!editorCssSource.includes("left: -34px"));
  });

  it("keeps publish errors above the editor workspace", () => {
    const topbarCss = editorCssSource.match(/\.pe-topbar\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    const publishFeedbackCss = editorCssSource.match(/\.pe-publish-error,\s*\n\.pe-publish-success\s*\{[\s\S]*?\n\}/)?.[0] ?? "";

    assert.ok(topbarCss.includes("position: relative"));
    assert.ok(topbarCss.includes("z-index: 20"));
    assert.ok(publishFeedbackCss.includes("z-index: 1"));
    assert.ok(publishFeedbackCss.includes("width: min(320px, calc(100vw - 24px))"));
    assert.ok(publishFeedbackCss.includes("white-space: normal"));
    assert.ok(publishFeedbackCss.includes("overflow-wrap: anywhere"));
  });

  it("tears down the panel-resize window listeners on unmount, not only on pointerup", () => {
    assert.ok(
      editorLayoutSource.includes("activeDragCleanupRef.current?.();"),
      "EditorLayout must clean up an in-progress resize drag if it unmounts before pointerup fires",
    );
  });

  it("uses one in-editor draft preview with a separate published viewer", () => {
    assert.ok(editorHeaderSource.includes('onClick={exitPreview}'));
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

  it("keeps Appearance and View mode in separate direct workspaces", () => {
    assert.ok(settingsPanelSource.includes('data-editor-focus={showView ? "view" : "appearance"}'));
    assert.ok(settingsPanelSource.includes('workspace = "appearance"'));
    assert.ok(!settingsPanelSource.includes('<h2 className="pe-workspace-heading">{t("settingsPanel.appearance")}</h2>'));
    assert.ok(settingsPanelSource.includes('title={t("settingsPanel.quickSetup")}'));
    assert.ok(!settingsPanelSource.includes('title={t("settingsPanel.floor")}'));
    assert.ok(settingsPanelSource.includes('title={t("settingsPanel.lighting")}'));
    assert.ok(settingsPanelSource.includes('showView &&'));
    assert.ok(settingsPanelSource.includes('settingsPanel.automaticZoomOut'));
    assert.ok(settingsPanelSource.includes('disabled={zoomOutMode === "auto"}'));
    assert.ok(!introPanelSource.includes('className="pe-editor-advanced"'));
  });

  it("enables the Experience placement gizmo in both workspaces that expose its tools", () => {
    assert.ok(editorSceneSource.includes('const canEditExperienceTransform = ["settings", "view"].includes(editorMode);'));
    assert.ok(editorSceneSource.includes('if (!showTransformGizmo || !canEditExperienceTransform) return productGroup;'));
  });

  it("keeps routine appearance setup visible and advanced lighting on demand", () => {
    assert.ok(settingsPanelSource.includes('title={t("settingsPanel.fineTuneLighting")}'));
    assert.ok(settingsPanelSource.includes('title={t("settingsPanel.camera")}'));
    assert.ok(settingsPanelSource.includes('collapsible'));
    assert.ok(settingsPanelSource.includes('defaultOpen={false}'));
  });

  it("uses collapsible Appearance groups and a dedicated View mode workspace", () => {
    assert.ok(settingsPanelSource.includes('title={t("settingsPanel.fineTuneLighting")}'));
    assert.ok(settingsPanelSource.includes('title={t("settingsPanel.camera")}'));
    assert.ok(editorPageSource.includes('workspace="view"'));
    assert.ok(!settingsPanelSource.includes("const APPEARANCE_TABS"));
    assert.ok(!settingsPanelSource.includes('role="tablist"'));
  });

  it("keeps required Intro animation controls always visible without optional toggles", () => {
    assert.ok(!introPanelSource.includes('meta={t("introPanel.required")}'));
    assert.ok(!introPanelSource.includes('t("introPanel.enableIntro")'));
    assert.ok(!introPanelSource.includes('t("introPanel.autoPlay")'));
    assert.ok(!introPanelSource.includes('<details className="pe-editor-advanced">'));
    assert.ok(introPanelSource.includes('EditorSectionHeader>{t("introPanel.advancedControls"'));
    assert.ok(introPanelSource.includes("enabled: true"));
    assert.ok(introPanelSource.includes("autoPlay: true"));
  });

  it("uses divider-only Appearance groups and keeps sidebar scroll space unobstructed", () => {
    const viewPanelCss = editorCssSource.match(/\.pe-view-panel\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    const viewGroupCss = editorCssSource.match(/\.pe-view-group\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    const compactGroupTitleCss = editorCssSource.match(/\.pe-view-panel \.pe-view-group__header \.pe-panel-title\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    const compactFieldLabelCss = editorCssSource.match(/\.pe-view-panel \.pe-view-row__label\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    const viewGroupHeaderTitleCss = editorCssSource.match(/\.pe-view-group__header \.pe-panel-title\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    const workspaceHeadingCss = editorCssSource.match(/\.pe-workspace-heading\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    const panelTitleCss = editorCssSource.match(/\.pe-panel-title\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    const viewGroupBodyCss = editorCssSource.match(/\.pe-view-group__body\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    const leftPanelsCss = editorCssSource.match(/\.pe-left-panels\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    const inspectorPanelCss = editorCssSource.match(/\.pe-inspector-panel\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    const viewToggleCss = editorCssSource.match(/\.pe-view-toggle\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    const sliderRowCss = editorCssSource.match(/\.pe-view-row--slider\s*\{[\s\S]*?\n\}/)?.[0] ?? "";

    assert.ok(viewGroupCss.includes("border-bottom: 1px solid var(--pe-border)"));
    assert.ok(viewPanelCss.includes("gap: 0.35rem"));
    assert.ok(compactGroupTitleCss.includes("text-transform: none"));
    assert.ok(compactGroupTitleCss.includes("letter-spacing: 0.04em"));
    assert.ok(compactFieldLabelCss.includes("text-transform: none"));
    assert.ok(viewGroupHeaderTitleCss.includes("color: var(--pe-text2)"));
    assert.ok(viewGroupHeaderTitleCss.includes("font-size: 11px"));
    assert.ok(workspaceHeadingCss.includes("color: var(--pe-text)"));
    assert.ok(workspaceHeadingCss.includes("font-weight: 750"));
    assert.ok(panelTitleCss.includes("font-size: 11px"));
    assert.ok(panelTitleCss.includes("color: var(--pe-text2)"));
    assert.ok(!viewGroupBodyCss.includes("border:"));
    assert.ok(!viewGroupBodyCss.includes("border-radius:"));
    assert.ok(!viewGroupBodyCss.includes("background:"));
    assert.ok(leftPanelsCss.includes("scrollbar-width: none"));
    assert.ok(inspectorPanelCss.includes("scrollbar-width: none"));
    assert.ok(editorCssSource.includes("::-webkit-scrollbar { display: none; }"));
    assert.ok(viewToggleCss.includes("border: 0"));
    assert.ok(viewToggleCss.includes("background: transparent"));
    assert.ok(sliderRowCss.includes("grid-template-columns: 82px minmax(0, 1fr) 36px"));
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
