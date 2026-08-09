// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import i18next from "../../src/i18n/index.js";
import { ProductModalOverlay } from "../../src/showroom-v2/viewer/ProductModalOverlay.jsx";
import { fetchPublishedProductConfig } from "../../src/public/publicApi.js";

vi.mock("../../src/public/publicApi.js", () => ({
  fetchPublishedProductConfig: vi.fn(),
}));

vi.mock("../../src/viewer/ProductViewerExperience.jsx", () => ({
  ProductViewerExperience: ({ sourceConfig }) => <div>Viewer: {sourceConfig.name}</div>,
}));

const placement = {
  id: "placement-1",
  instanceLabel: "Milano sofa",
  linkedProductId: "product-1",
  linkedProduct: { name: "Milano sofa" },
};

beforeEach(() => {
  vi.clearAllMocks();
  i18next.changeLanguage("en");
  HTMLDialogElement.prototype.showModal = vi.fn(function showModal() {
    this.open = true;
  });
  HTMLDialogElement.prototype.close = vi.fn(function close() {
    this.open = false;
  });
  fetchPublishedProductConfig.mockResolvedValue({ id: "product-1", name: "Milano sofa" });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ProductModalOverlay", () => {
  test("opens a modal dialog, labels it with the product name and focuses the visible close button", async () => {
    render(<ProductModalOverlay placement={placement} onClose={vi.fn()} />);

    const dialog = screen.getByRole("dialog", { name: "Milano sofa" });
    const closeButton = screen.getByRole("button", { name: "Close product showroom" });

    expect(dialog.open).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(closeButton));
  });

  test("uses the native cancel event for Escape and restores focus after unmount", () => {
    const launcher = document.createElement("button");
    launcher.textContent = "Open product";
    document.body.appendChild(launcher);
    launcher.focus();
    const onClose = vi.fn();
    const rendered = render(<ProductModalOverlay placement={placement} onClose={onClose} />);
    const dialog = screen.getByRole("dialog", { name: "Milano sofa" });

    const cancelEvent = new Event("cancel", { cancelable: true });
    dialog.dispatchEvent(cancelEvent);

    expect(cancelEvent.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
    rendered.unmount();
    expect(document.activeElement).toBe(launcher);
    launcher.remove();
  });

  test("shows an actionable error and retries the product request in place", async () => {
    fetchPublishedProductConfig
      .mockRejectedValueOnce(new Error("network unavailable"))
      .mockResolvedValueOnce({ id: "product-1", name: "Milano sofa" });

    render(<ProductModalOverlay placement={placement} onClose={vi.fn()} />);

    expect((await screen.findByRole("alert")).textContent).toContain("Product could not be loaded.");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findByText("Viewer: Milano sofa")).toBeTruthy();
    expect(fetchPublishedProductConfig).toHaveBeenCalledTimes(2);
  });
});
