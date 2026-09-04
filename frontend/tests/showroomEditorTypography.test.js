import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const styles = readFileSync(new URL("../src/showroom-v2/showroomV2.css", import.meta.url), "utf8");

function expectFont(selector, size) {
  assert.match(
    styles,
    new RegExp(`${selector}\\s*\\{[^}]*font-size:\\s*${size};`, "s"),
    `${selector} should use ${size}`,
  );
}

function expectScaleRule(selectors, size) {
  assert.match(
    styles,
    new RegExp(`${selectors}[\\s\\S]*?font-size:\\s*${size};`, "s"),
  );
}

test("Showroom Editor keeps action, field and feedback text readable", () => {
  assert.match(styles, /\.v2-editor-shell\s*\{[^}]*--v2-editor-font-meta:\s*11px;[^}]*--v2-editor-font-label:\s*12px;[^}]*--v2-editor-font-control:\s*13px;[^}]*--v2-editor-font-body:\s*14px;/s);
  assert.match(styles, /\.admin-asset-picker-shell\s*\{[^}]*--v2-editor-font-control:\s*13px;[^}]*--v2-editor-font-body:\s*14px;/s);
  expectFont("\\.admin-asset-picker-shell \\.admin-dialog-title", "16px");

  expectFont("\\.v2-save-status", "var\\(--v2-editor-font-label\\)");
  expectFont("\\.v2-panel-search", "var\\(--v2-editor-font-control\\)");
  expectFont("\\.v2-product-name", "var\\(--v2-editor-font-control\\)");
  expectScaleRule("\\.v2-tree-label,\\s*\\.v2-tree-root strong", "var\\(--v2-editor-font-control\\)");
  expectScaleRule("\\.v2-tree-select small,\\s*\\.v2-tree-row--root small,\\s*\\.v2-tree-root small", "var\\(--v2-editor-font-meta\\)");

  expectFont("\\.v2-lighting-disclosure__title", "var\\(--v2-editor-font-control\\)");
  expectFont("\\.v2-lighting-disclosure__meta", "var\\(--v2-editor-font-meta\\)");
  expectFont("\\.v2-lighting-panel \\.v2-prop-group input,\\s*\\.v2-lighting-panel \\.v2-prop-group select", "var\\(--v2-editor-font-control\\)");

  expectFont("\\.v2-inspector-group-header strong", "var\\(--v2-editor-font-control\\)");
  expectFont("\\.v2-inspector-group-header small", "var\\(--v2-editor-font-meta\\)");
  expectFont("\\.v2-inspector \\.v2-prop-group input,\\s*\\.v2-inspector \\.v2-prop-group select", "var\\(--v2-editor-font-control\\)");

  expectScaleRule("\\.v2-floating-tool--view-mode,\\s*\\.v2-floating-tool--text,\\s*\\.v2-canvas-options > strong,\\s*\\.v2-canvas-options button,\\s*\\.v2-statusbar", "var\\(--v2-editor-font-label\\)");
  expectFont("\\.v2-cal-text strong", "var\\(--v2-editor-font-body\\)");
  expectScaleRule("\\.v2-cal-text span,\\s*\\.v2-cal-error", "var\\(--v2-editor-font-label\\)");
});
