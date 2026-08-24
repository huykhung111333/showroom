import { render } from "@testing-library/react";
import { vi, describe, expect, it } from "vitest";

const { threeState, warmUpScene } = vi.hoisted(() => ({
  threeState: { camera: {}, gl: {}, scene: {} },
  warmUpScene: vi.fn(() => new Promise(() => {})),
}));

vi.mock("@react-three/fiber", () => ({
  useThree: () => threeState,
}));

vi.mock("../../src/showroom-v2/sceneWarmupRunner.js", () => ({ warmUpScene }));

import { SceneWarmupBridge } from "../../src/showroom-v2/SceneWarmupBridge.jsx";

describe("SceneWarmupBridge", () => {
  it("keeps an in-flight warm-up alive and delivers completion to the latest callback after a parent re-render", () => {
    const firstOnReady = vi.fn();
    const latestOnReady = vi.fn();
    const invalidate = vi.fn();
    const { rerender } = render(
      <SceneWarmupBridge active={false} invalidate={invalidate} onReady={firstOnReady} />,
    );

    const firstRun = warmUpScene.mock.calls[0][0];
    rerender(<SceneWarmupBridge active={false} invalidate={invalidate} onReady={latestOnReady} />);

    expect(firstRun.signal.aborted).toBe(false);
    expect(warmUpScene).toHaveBeenCalledTimes(1);

    firstRun.onReady();
    expect(latestOnReady).toHaveBeenCalledOnce();
    expect(firstOnReady).not.toHaveBeenCalled();
  });
});
