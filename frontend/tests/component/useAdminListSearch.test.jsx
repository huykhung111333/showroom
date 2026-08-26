// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { useAdminListSearch } from "../../src/admin/primitives/useAdminListSearch.js";

function SearchHarness({ query, onNavigate }) {
  const [value, setValue] = useAdminListSearch({
    query,
    search: query ? `?q=${query}` : "",
    path: "/admin/products",
    onNavigate,
  });
  return <input aria-label="Search" value={value} onChange={(event) => setValue(event.target.value)} />;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useAdminListSearch", () => {
  test("keeps URL navigation debounced while accepting a query changed by browser navigation", () => {
    const onNavigate = vi.fn();
    const view = render(<SearchHarness query="chair" onNavigate={onNavigate} />);
    const input = screen.getByLabelText("Search");

    fireEvent.change(input, { target: { value: "chair lamp" } });
    vi.advanceTimersByTime(299);
    expect(onNavigate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onNavigate).toHaveBeenCalledWith("/admin/products?q=chair+lamp", { replace: true });

    view.rerender(<SearchHarness query="table" onNavigate={onNavigate} />);
    expect(input.value).toBe("table");
  });
});
