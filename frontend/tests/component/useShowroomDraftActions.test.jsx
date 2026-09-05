import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import * as api from "../../src/admin/adminApi.js";
import { useShowroomDraftActions, useShowroomDraftState } from "../../src/admin/showroom-editor/useShowroomDraftController.js";
import { useShowroomEditorStore as store } from "../../src/stores/useShowroomEditorStore.js";

vi.mock("../../src/admin/adminApi.js", () => ({
  getShowroomEditorData: vi.fn(), patchShowroomDraft: vi.fn(),
  publishShowroomEditor: vi.fn(), setShowroomStatus: vi.fn(),
  submitShowroomReview: vi.fn(), validateShowroomEditor: vi.fn(),
  restoreShowroomDraftRevision: vi.fn(),
}));
beforeEach(() => {
  vi.resetAllMocks();
  store.getState().init("room", { id: "room" }, {
    version: 3, configSnapshot: { placements: [], description: "current" },
  }, { valid: true });
  api.validateShowroomEditor.mockResolvedValue({ valid: true });
  api.submitShowroomReview.mockResolvedValue({ id: "review" });
});
afterEach(cleanup);
function mount() {
  return renderHook(() => {
    const state = useShowroomDraftState();
    return { ...useShowroomDraftActions(state, {
      showroomId: "room", adminApiKey: "test-only", t: (key) => key,
      resolvePendingLocalCaptures: async () => ({ ok: true }),
    }), state };
  });
}

test("submit waits for autosave and flushes the explicit draft before requesting review", async () => {
  let release;
  api.patchShowroomDraft.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }))
    .mockImplementationOnce(async (_id, config) => ({ version: 5, configSnapshot: config }));
  store.setState({ isDirty: true });
  const { result } = mount();
  let saving;
  act(() => { saving = result.current.saveDraft(false, { auto: true }); });
  await waitFor(() => expect(api.patchShowroomDraft).toHaveBeenCalledTimes(1));
  let submitting;
  act(() => { submitting = result.current.submitForReview(); });
  expect(api.submitShowroomReview).not.toHaveBeenCalled();
  await act(async () => {
    release({ version: 4, configSnapshot: store.getState().draftConfig });
    await Promise.all([saving, submitting]);
  });
  expect(api.patchShowroomDraft).toHaveBeenCalledTimes(2);
  expect(api.patchShowroomDraft.mock.calls[1][2]).toBe(4);
  expect(api.submitShowroomReview).toHaveBeenCalledTimes(1);
});

test("restore sends the current version and adopts the returned draft", async () => {
  api.restoreShowroomDraftRevision.mockResolvedValue({ version: 4, configSnapshot: { placements: [], description: "earlier" } });
  const { result } = mount();
  await act(async () => { expect(await result.current.restoreDraftRevision("revision-2")).toBe(true); });
  expect(api.restoreShowroomDraftRevision).toHaveBeenCalledWith("room", "revision-2", 3, "test-only");
  expect(store.getState().draftConfig.description).toBe("earlier");
  expect(store.getState().draftVersion).toBe(4);
});

test("restore refuses unsaved work without calling the API", async () => {
  const { result } = mount();
  act(() => { store.setState({ isDirty: true }); });
  await act(async () => { expect(await result.current.restoreDraftRevision("revision-2")).toBe(false); });
  expect(api.restoreShowroomDraftRevision).not.toHaveBeenCalled();
});

test("restore surfaces a version conflict without replacing the local draft", async () => {
  api.restoreShowroomDraftRevision.mockRejectedValue({ status: 409 });
  const { result } = mount();
  await act(async () => { expect(await result.current.restoreDraftRevision("revision-2")).toBe(false); });
  expect(result.current.state.conflict).toBe(true);
  expect(store.getState().draftConfig.description).toBe("current");
});

test("save returns the status contract used by save-and-unpublish", async () => {
  api.patchShowroomDraft.mockImplementation(async (_id, config) => ({ version: 4, configSnapshot: config }));
  const { result } = mount();
  await act(async () => { expect((await result.current.saveDraft()).status).toBe("saved"); });
});

test("a failed save stops review submission", async () => {
  api.patchShowroomDraft.mockRejectedValue({ status: 409 });
  store.setState({ isDirty: true });
  const { result } = mount();
  await act(async () => { await result.current.submitForReview(); });
  expect(api.submitShowroomReview).not.toHaveBeenCalled();
  expect(result.current.state.conflict).toBe(true);
});

test("publish binds the request to the current saved version", async () => {
  api.publishShowroomEditor.mockResolvedValue({ id: "room", draft: { version: 3, configSnapshot: { placements: [] } } });
  const { result } = mount();
  await act(async () => { await result.current.publish(); });
  expect(api.publishShowroomEditor).toHaveBeenCalledWith("room", 3, "test-only");
});

test("restore preserves an edit made while the API request is in flight", async () => {
  let release;
  api.restoreShowroomDraftRevision.mockImplementation(() => new Promise((resolve) => { release = resolve; }));
  const { result } = mount();
  let restoring;
  act(() => { restoring = result.current.restoreDraftRevision("revision-2"); });
  act(() => { store.getState().updateConfig({ description: "new local edit" }); });
  await act(async () => {
    release({ version: 4, configSnapshot: { placements: [], description: "earlier" } });
    await restoring;
  });
  expect(store.getState().draftConfig.description).toBe("new local edit");
  expect(store.getState().isDirty).toBe(true);
  expect(store.getState().draftVersion).toBe(4);
});
