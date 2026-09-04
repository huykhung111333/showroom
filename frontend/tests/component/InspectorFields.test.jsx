// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { InspectorSection, PanelMeta, PanelNotice, PanelStatus } from "../../src/admin/showroom-editor/InspectorFields.jsx";

afterEach(cleanup);

describe("editor information hierarchy", () => {
  test("renders neutral label/value meta without announcing a status", () => {
    render(<PanelMeta label="Intensity" value="1.00" />);

    expect(screen.getByText("Intensity", { exact: true })).toBeTruthy();
    expect(screen.getByText("1.00", { exact: true })).toBeTruthy();
    expect(document.querySelector(".v2-panel-meta")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("uses an icon and status tone only for attention states", () => {
    render(<PanelStatus tone="warning">Status: Needs review</PanelStatus>);

    expect(screen.getByText("Status: Needs review")).toBeTruthy();
    expect(document.querySelector(".v2-panel-status.is-warning svg")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("keeps informational notices separate from error alerts", () => {
    const { rerender } = render(<PanelNotice tone="info">Preview only</PanelNotice>);
    expect(screen.getByText("Preview only")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();

    rerender(<PanelNotice tone="error">Connection failed</PanelNotice>);
    expect(screen.getByRole("alert").textContent).toContain("Connection failed");
  });

  test("renders inspector-section summaries as meta by default", () => {
    render(
      <InspectorSection id="position" title="Transform" summaryLabel="Position" summary="0, 0, 0" open onToggle={vi.fn()}>
        Content
      </InspectorSection>,
    );

    expect(document.querySelector(".v2-inspector-group-header .v2-panel-meta")).toBeTruthy();
    expect(screen.getByText("Position", { exact: true })).toBeTruthy();
  });
});
