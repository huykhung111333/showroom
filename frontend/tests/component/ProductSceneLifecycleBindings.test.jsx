import { renderHook } from "@testing-library/react";
import { expect, test } from "vitest";
import { useProductSceneLifecycle } from "../../src/scene-preparation/useProductSceneLifecycle.js";

test("keeps lifecycle callbacks stable when a parent render does not change scene state", () => {
  const options = {
    generation: "product:room",
    manifest: [{ id: "model", required: true, canDegrade: false }],
  };
  const { result, rerender, unmount } = renderHook(() => useProductSceneLifecycle(options));
  try {
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
  } finally {
    unmount();
  }
});
