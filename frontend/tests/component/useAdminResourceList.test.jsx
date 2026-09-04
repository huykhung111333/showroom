// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { clearAdminListCache, readAdminListCache, writeAdminListCache } from "../../src/admin/primitives/adminListCache.js";
import { useAdminResourceList } from "../../src/admin/primitives/useAdminResourceList.js";

function ResourceListHarness({ loadPage, search = "?status=DRAFT" }) {
  const { items, total, initialLoading, refreshing, refresh, setItems, invalidateCache } = useAdminResourceList({
    cacheScope: "staff-a",
    list: "products",
    search,
    loadPage,
  });

  return (
    <>
      <output>
        {initialLoading ? "initial" : refreshing ? "refreshing" : "ready"}:{items.map((item) => item.id).join(",")}:{total}
      </output>
      <button type="button" onClick={() => void refresh()}>Refresh</button>
      <button type="button" onClick={() => {
        setItems([{ id: "optimistic" }]);
        invalidateCache();
      }}>Mutate</button>
    </>
  );
}

function deferred() {
  let resolve;
  const promise = new Promise((nextResolve) => { resolve = nextResolve; });
  return { promise, resolve };
}

afterEach(() => {
  cleanup();
  clearAdminListCache();
});

describe("useAdminResourceList", () => {
  test("renders a scoped cached response immediately and replaces it after background revalidation", async () => {
    writeAdminListCache({
      scope: "staff-a",
      list: "products",
      search: "?status=DRAFT",
      value: { data: [{ id: "cached" }], total: 1 },
    });
    const loadPage = vi.fn().mockResolvedValue({ data: [{ id: "fresh" }], total: 2 });

    render(<ResourceListHarness loadPage={loadPage} />);

    expect(screen.getByText("refreshing:cached:1")).toBeTruthy();
    await waitFor(() => expect(screen.getByText("ready:fresh:2")).toBeTruthy());
    expect(readAdminListCache({ scope: "staff-a", list: "products", search: "?status=DRAFT" })).toEqual({ data: [{ id: "fresh" }], total: 2 });
  });

  test("switches immediately to the target query's cached response", () => {
    writeAdminListCache({
      scope: "staff-a",
      list: "products",
      search: "?status=DRAFT",
      value: { data: [{ id: "draft" }], total: 1 },
    });
    writeAdminListCache({
      scope: "staff-a",
      list: "products",
      search: "?status=PUBLISHED",
      value: { data: [{ id: "published" }], total: 1 },
    });
    const loadPage = vi.fn(() => new Promise(() => {}));
    const view = render(<ResourceListHarness loadPage={loadPage} />);

    expect(screen.getByText("refreshing:draft:1")).toBeTruthy();
    view.rerender(<ResourceListHarness loadPage={loadPage} search="?status=PUBLISHED" />);

    expect(screen.getByText("refreshing:published:1")).toBeTruthy();
  });

  test("ignores a stale manual refresh after the search changes", async () => {
    const initial = deferred();
    const staleRefresh = deferred();
    const target = deferred();
    const loadPage = vi.fn()
      .mockReturnValueOnce(initial.promise)
      .mockReturnValueOnce(staleRefresh.promise)
      .mockReturnValueOnce(target.promise);
    const view = render(<ResourceListHarness loadPage={loadPage} />);

    initial.resolve({ data: [{ id: "draft" }], total: 1 });
    await waitFor(() => expect(screen.getByText("ready:draft:1")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    view.rerender(<ResourceListHarness loadPage={loadPage} search="?status=PUBLISHED" />);
    target.resolve({ data: [{ id: "published" }], total: 1 });
    await waitFor(() => expect(screen.getByText("ready:published:1")).toBeTruthy());

    staleRefresh.resolve({ data: [{ id: "stale-draft" }], total: 1 });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(screen.getByText("ready:published:1")).toBeTruthy();
  });

  test("does not let a pre-mutation revalidation overwrite optimistic rows or cache", async () => {
    writeAdminListCache({
      scope: "staff-a",
      list: "products",
      search: "?status=DRAFT",
      value: { data: [{ id: "cached" }], total: 1 },
    });
    const staleRevalidation = deferred();
    const postMutationRevalidation = deferred();
    const loadPage = vi.fn()
      .mockReturnValueOnce(staleRevalidation.promise)
      .mockReturnValueOnce(postMutationRevalidation.promise);

    render(<ResourceListHarness loadPage={loadPage} />);

    expect(screen.getByText("refreshing:cached:1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mutate" }));
    await waitFor(() => expect(screen.getByText("refreshing:optimistic:1")).toBeTruthy());

    staleRevalidation.resolve({ data: [{ id: "stale" }], total: 1 });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(screen.getByText("refreshing:optimistic:1")).toBeTruthy();
    expect(readAdminListCache({ scope: "staff-a", list: "products", search: "?status=DRAFT" })).toBeNull();

    postMutationRevalidation.resolve({ data: [], total: 0 });
    await waitFor(() => expect(screen.getByText("ready::0")).toBeTruthy());
  });

  test("revalidates after invalidation so an optimistic row cannot outlive its active filter", async () => {
    const initial = deferred();
    const revalidated = deferred();
    const loadPage = vi.fn()
      .mockReturnValueOnce(initial.promise)
      .mockReturnValueOnce(revalidated.promise);

    render(<ResourceListHarness loadPage={loadPage} />);
    initial.resolve({ data: [{ id: "draft" }], total: 1 });
    await waitFor(() => expect(screen.getByText("ready:draft:1")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "Mutate" }));
    await waitFor(() => expect(loadPage).toHaveBeenCalledTimes(2));
    expect(screen.getByText("refreshing:optimistic:1")).toBeTruthy();

    revalidated.resolve({ data: [], total: 0 });
    await waitFor(() => expect(screen.getByText("ready::0")).toBeTruthy());
  });

  test("only lets the newest refresh write the current cache entry", async () => {
    const initial = deferred();
    const firstRefresh = deferred();
    const secondRefresh = deferred();
    const loadPage = vi.fn()
      .mockReturnValueOnce(initial.promise)
      .mockReturnValueOnce(firstRefresh.promise)
      .mockReturnValueOnce(secondRefresh.promise);

    render(<ResourceListHarness loadPage={loadPage} />);
    initial.resolve({ data: [{ id: "initial" }], total: 1 });
    await waitFor(() => expect(screen.getByText("ready:initial:1")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    secondRefresh.resolve({ data: [{ id: "newest" }], total: 1 });
    await waitFor(() => expect(screen.getByText("ready:newest:1")).toBeTruthy());
    firstRefresh.resolve({ data: [{ id: "stale" }], total: 1 });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(readAdminListCache({ scope: "staff-a", list: "products", search: "?status=DRAFT" })).toEqual({ data: [{ id: "newest" }], total: 1 });
  });
});
