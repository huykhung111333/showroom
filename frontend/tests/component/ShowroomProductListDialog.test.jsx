// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import i18next from "../../src/i18n/index.js";
import { ShowroomProductListDialog } from "../../src/showroom-v2/viewer/ShowroomProductListDialog.jsx";

const placements = [
  { id: "sofa", instanceLabel: "Milano sofa", linkedProductId: "product-1" },
  { id: "chair", linkedProductId: "product-2", linkedProduct: { name: "Lounge chair" } },
];

beforeEach(() => {
  i18next.changeLanguage("en");
  HTMLDialogElement.prototype.showModal = vi.fn(function showModal() { this.open = true; });
  HTMLDialogElement.prototype.close = vi.fn(function close() { this.open = false; });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ShowroomProductListDialog", () => {
  test("exposes every interactive product as a keyboard button", () => {
    const onSelect = vi.fn();
    render(<ShowroomProductListDialog onClose={vi.fn()} onSelect={onSelect} placements={placements} />);

    fireEvent.click(screen.getByRole("button", { name: "Open Milano sofa" }));

    expect(onSelect).toHaveBeenCalledWith("sofa");
    expect(screen.getByRole("button", { name: "Open Lounge chair" })).toBeTruthy();
  });

  test("focuses a visible close control and handles native cancel", () => {
    const onClose = vi.fn();
    render(<ShowroomProductListDialog onClose={onClose} onSelect={vi.fn()} placements={placements} />);

    const close = screen.getByRole("button", { name: "Close product list" });
    expect(document.activeElement).toBe(close);
    const cancel = new Event("cancel", { cancelable: true });
    screen.getByRole("dialog", { name: "Products in this showroom" }).dispatchEvent(cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
