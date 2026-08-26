// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { useCatalogPageBounds } from "../../src/admin/primitives/useCatalogPageBounds.js";

function BoundsHarness(props) {
  useCatalogPageBounds(props);
  return null;
}

describe("useCatalogPageBounds", () => {
  test("replaces an out-of-range page with the last valid page", () => {
    const navigate = vi.fn();

    render(<BoundsHarness hasLoadedResponse total={41} itemCount={0} offset={60} limit={20} navigate={navigate} />);

    expect(navigate).toHaveBeenCalledWith({ offset: "40" }, { replace: true });
  });

  test("does not redirect a real empty filtered result or a populated page", () => {
    const navigate = vi.fn();
    const view = render(<BoundsHarness hasLoadedResponse total={0} itemCount={0} offset={0} limit={20} navigate={navigate} />);
    view.rerender(<BoundsHarness hasLoadedResponse total={41} itemCount={1} offset={40} limit={20} navigate={navigate} />);

    expect(navigate).not.toHaveBeenCalled();
  });

  test("replaces an expired offset when the filtered result becomes empty", () => {
    const navigate = vi.fn();

    render(<BoundsHarness hasLoadedResponse total={0} itemCount={0} offset={40} limit={20} navigate={navigate} />);

    expect(navigate).toHaveBeenCalledWith({ offset: "" }, { replace: true });
  });
});
