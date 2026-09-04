// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { EditorTopbar } from "../../src/admin/showroom-editor/EditorTopbar.jsx";

afterEach(cleanup);

function renderTopbar(overrides = {}) {
  const defaults = {
    back: vi.fn(),
    autosaveStatus: "saving",
    isDirty: true,
    config: { name: "Reliability test" },
    navigationStatusText: "Visitor movement ready",
    publishStatusText: "Ready to publish",
    sceneStatusText: "Scene ready",
    checklist: { valid: true, stale: false },
    sceneHealth: { level: "success" },
    clearEditorSelection: vi.fn(),
    onOpenReadiness: vi.fn(),
    setLeftPanelTab: vi.fn(),
    previewUrl: () => "/showrooms/test/enter",
    visitorPreviewActive: false,
    onToggleVisitorPreview: vi.fn(),
    saveDraft: vi.fn(),
    showroomMeta: { status: "DRAFT" },
    setConfirmUnpublish: vi.fn(),
    publishing: false,
    submitForReviewAllowed: false,
    reviews: [],
    submitForReview: vi.fn(),
    directPublishAllowed: true,
    publish: vi.fn(),
    t: (key) => key,
  };
  return render(<EditorTopbar {...defaults} {...overrides} />);
}

describe("EditorTopbar save coordination", () => {
  test("keeps Save in More actions and Publish available while autosave is in flight", () => {
    renderTopbar();

    fireEvent.click(screen.getByRole("button", { name: "shell.moreActions" }));
    expect(screen.getByRole("button", { name: "shell.save" }).disabled).toBe(false);
    expect(screen.getByRole("button", { name: "shell.publish" }).disabled).toBe(false);
  });

  test("groups secondary actions in the More menu", () => {
    renderTopbar({ showroomMeta: { status: "PUBLISHED" } });

    expect(screen.queryByRole("button", { name: "shell.save" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "shell.moreActions" }));

    expect(screen.getByRole("group", { name: "shell.moreActions" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "shell.visitorPreview" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "shell.preview" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "shell.save" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "shell.generatePreview" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "shell.unpublish" })).toBeTruthy();
  });

  test("shows only concise workspace signals in the status popover", () => {
    renderTopbar();

    fireEvent.click(screen.getByRole("button", { name: "shell.workspaceStatus" }));

    expect(screen.getByRole("dialog", { name: "shell.workspaceStatus" })).toBeTruthy();
    expect(screen.getByText("Visitor movement ready")).toBeTruthy();
    expect(screen.getByText("Ready to publish")).toBeTruthy();
    expect(screen.getByText("Scene ready")).toBeTruthy();
    expect(screen.queryByText("shell.sceneHealthTitle")).toBeNull();
  });

  test("keeps Submit for review available while autosave is in flight", () => {
    renderTopbar({ submitForReviewAllowed: true, directPublishAllowed: false });

    expect(screen.getByRole("button", { name: "shell.submitForReview" }).disabled).toBe(false);
  });
});
