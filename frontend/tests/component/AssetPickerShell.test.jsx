// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { AssetPickerShell } from "../../src/admin/primitives/AssetPickerShell.jsx";

afterEach(cleanup);

describe("AssetPickerShell", () => {
  test("does not render until opened and delegates Escape to the supplied close action", () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <AssetPickerShell open={false} title="Asset library" onClose={onClose}>
        <button type="button">Add asset</button>
      </AssetPickerShell>,
    );
    expect(screen.queryByRole("dialog", { name: "Asset library" })).toBeNull();

    rerender(
      <AssetPickerShell open title="Asset library" onClose={onClose}>
        <button type="button">Add asset</button>
      </AssetPickerShell>,
    );
    const dialog = screen.getByRole("dialog", { name: "Asset library" });
    expect(screen.getByRole("button", { name: "Add asset" })).toBeTruthy();
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
