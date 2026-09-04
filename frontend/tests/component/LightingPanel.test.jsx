// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import i18next from "../../src/i18n/index.js";
import { KelvinPicker, LightingPanel } from "../../src/admin/showroom-editor/LightingPanel.jsx";
import { kelvinToHex } from "../../src/showroom-v2/ceilingLights.js";

// This is the first component-render test in the repo for the lighting
// system built in this session (frontend/src/canvas/sceneRenderDefaults.js
// only covers the constants module — LightingPanel.jsx itself, the actual
// enable/tune UI, had zero coverage at any tier). Focused on the things a
// prop-name typo or a wrong `?? DEFAULT` fallback would silently break: every
// light source's enabled toggle and one representative tunable field each.

function baseProps(overrides = {}) {
  return {
    activeSection: "lighting",
    ceilingLights: [],
    lightingConfig: {},
    selectedLightId: null,
    onLighting: vi.fn(),
    onAddLight: vi.fn(),
    onSelectLight: vi.fn(),
    onUpdateLight: vi.fn(),
    onRemoveLight: vi.fn(),
    onDuplicateLight: vi.fn(),
    onAutoDistribute: vi.fn(),
    onPlaceOnSurface: vi.fn(),
    placingOnSurface: false,
    ...overrides,
  };
}

const existingCeilingLight = {
  id: "ceiling-1",
  type: "panel",
  label: "Panel",
  enabled: true,
  intensity: 3,
  color: "#ffffff",
  position: [0, 3, 0],
  width: 2,
  height: 1,
};

beforeEach(() => {
  localStorage.clear();
  // Match assertion strings to a stable language regardless of the local
  // machine's default/stored language preference.
  i18next.changeLanguage("en");
});

afterEach(() => {
  // vitest.config.js sets globals: false, so @testing-library/react's
  // auto-cleanup (which detects a global `afterEach`) never registers —
  // without this, each test's render stays mounted into the next test's DOM,
  // and getAllByRole("checkbox")-by-index assertions silently pick up
  // elements left over from a prior test's render.
  cleanup();
  vi.restoreAllMocks();
});

describe("LightingPanel", () => {
  test("exposes Room style as an isolated look tab panel", () => {
    render(<LightingPanel {...baseProps({ activeSection: "space", onApplyLookPreset: vi.fn() })} />);

    const spacePanel = document.querySelector(".v2-lighting-panel");
    expect(spacePanel?.getAttribute("role")).toBe("tabpanel");
    expect(spacePanel?.getAttribute("aria-labelledby")).toBe("v2-look-section-tab-space");
    expect(screen.getByText("Room style", { exact: true })).toBeTruthy();
    expect(document.querySelector('[data-look-section="lighting"]')?.hasAttribute("hidden")).toBe(true);
  });

  test("keeps floor styling with the Room style controls", () => {
    const props = baseProps({ activeSection: "space", onApplyLookPreset: vi.fn(), onRoom: vi.fn() });
    render(<LightingPanel {...props} />);

    expect(screen.getByText("Floor", { exact: true }).closest("details")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: /^Show floor/ }));
    expect(props.onRoom).toHaveBeenCalledWith({ floorVisible: false });

    fireEvent.change(screen.getByRole("combobox", { name: "Pattern" }), { target: { value: "grid" } });
    expect(props.onRoom).toHaveBeenCalledWith({ floorPattern: "grid" });
  });

  test("groups ceiling, local, and saved room-light controls under one heading", () => {
    render(<LightingPanel {...baseProps({ ceilingLights: [existingCeilingLight] })} />);

    const roomLights = document.querySelector(".v2-lighting-room-lights");
    expect(roomLights).toBeTruthy();
    expect(roomLights?.textContent).toContain("Room lights");
    expect(roomLights?.textContent).toContain("Ceiling Lights");
  });

  test("keeps an empty room-light section focused on adding the first light", () => {
    const props = baseProps();
    render(<LightingPanel {...props} />);

    expect(screen.getByText("No room lights yet.")).toBeTruthy();
    expect(screen.queryByText("Manage lights", { exact: true })).toBeNull();
    expect(screen.queryByText("Auto-distribute", { exact: true })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add panel light" }));
    expect(props.onAddLight).toHaveBeenCalledWith("panel");
  });

  test("renders all four light-source sections plus ceiling lights", () => {
    render(<LightingPanel {...baseProps()} />);
    // One checkbox per independently-toggleable source: ambient, key, fill.
    expect(screen.getAllByRole("checkbox").length).toBeGreaterThanOrEqual(4);
  });

  test("keeps frequent lighting controls and first-light authoring visible without opening disclosures", async () => {
    render(<LightingPanel {...baseProps()} />);
    const ambientIntensity = Array.from(document.querySelectorAll('input[type="number"]'))
      .find((input) => input.value === "0.6");
    const addFirstLight = screen.getByRole("button", { name: "Add panel light" });

    expect(ambientIntensity?.closest("details")).toBeNull();
    expect(addFirstLight.closest("details")).toBeNull();

    expect(screen.queryByText("Advanced lighting", { exact: true })).toBeNull();
    const advanced = screen.getByText("Fine-tune lighting").closest("details");
    expect(advanced).toBeTruthy();
    expect(advanced.open).toBe(false);
    fireEvent.click(screen.getByText("Fine-tune lighting"));
    await waitFor(() => expect(advanced.open).toBe(true));
    expect(screen.getByRole("spinbutton", { name: "Exposure" })).toBeTruthy();
  });

  test("toggling ambient off calls onLighting with ambientEnabled: false", () => {
    const props = baseProps();
    render(<LightingPanel {...props} />);
    const checkboxes = screen.getAllByRole("checkbox");
    fireEvent.click(checkboxes[0]);
    expect(props.onLighting).toHaveBeenCalledWith({ ambientEnabled: false });
  });

  test("changing ambient sky color calls onLighting with ambientSkyColor", () => {
    const props = baseProps();
    render(<LightingPanel {...props} />);
    const colorInputs = document.querySelectorAll('input[type="color"]');
    expect(colorInputs.length).toBeGreaterThan(0);
    fireEvent.change(colorInputs[0], { target: { value: "#112233" } });
    expect(props.onLighting).toHaveBeenCalledWith({ ambientSkyColor: "#112233" });
  });

  test("key light intensity input reads the configured value and commits changes", () => {
    const props = baseProps({ lightingConfig: { dirIntensity: 1.4 } });
    render(<LightingPanel {...props} />);
    const numberInputs = document.querySelectorAll('input[type="number"]');
    const dirIntensityInput = Array.from(numberInputs).find((el) => el.value === "1.4");
    expect(dirIntensityInput).toBeTruthy();
    fireEvent.change(dirIntensityInput, { target: { value: "2" } });
    expect(props.onLighting).toHaveBeenCalledWith({ dirIntensity: 2 });
  });

  test("sun direction converts azimuth changes into a linked directional-light patch", () => {
    const props = baseProps({ lightingConfig: { dirPosition: [5, 10, 5], dirTarget: [0, 0, 0] } });
    render(<LightingPanel {...props} />);

    fireEvent.change(screen.getByRole("spinbutton", { name: "Sun azimuth (°)" }), { target: { value: "90" } });

    expect(props.onLighting).toHaveBeenCalledWith(
      expect.objectContaining({
        sun: { syncExterior: true },
        dirPosition: expect.any(Array),
      }),
      "update_sun_direction",
    );
    const patch = props.onLighting.mock.calls.at(-1)[0];
    expect(patch.dirPosition[0]).toBeGreaterThan(7);
    expect(Math.abs(patch.dirPosition[2])).toBeLessThan(0.001);
  });

  test("sun direction presets are available beside the frequent lighting controls", () => {
    render(<LightingPanel {...baseProps()} />);

    expect(screen.getByRole("button", { name: "Morning" }).closest("details")).toBeNull();
    expect(screen.getByRole("button", { name: "Noon" }).closest("details")).toBeNull();
    expect(screen.getByRole("button", { name: "Afternoon" }).closest("details")).toBeNull();
  });

  test("sun elevation clamps values outside the supported operator range", () => {
    const props = baseProps({ lightingConfig: { dirPosition: [5, 10, 5], dirTarget: [0, 0, 0] } });
    render(<LightingPanel {...props} />);

    fireEvent.change(screen.getByRole("spinbutton", { name: "Sun elevation (°)" }), { target: { value: "100" } });

    const patch = props.onLighting.mock.calls.at(-1)[0];
    const elevation = Math.asin(patch.dirPosition[1] / Math.hypot(...patch.dirPosition)) * (180 / Math.PI);
    expect(Math.round(elevation)).toBe(85);
  });

  test("fill light section is present and its enabled checkbox commits fillEnabled", () => {
    const props = baseProps({ lightingConfig: { fillEnabled: true } });
    render(<LightingPanel {...props} />);
    // Fill is the 3rd toggleable source (after ambient, key).
    const checkboxes = screen.getAllByRole("checkbox");
    fireEvent.click(checkboxes[2]);
    expect(props.onLighting).toHaveBeenCalledWith({ fillEnabled: false });
  });

  test("shadow toggle commits shadowEnabled", () => {
    const props = baseProps({ lightingConfig: { shadowEnabled: true } });
    render(<LightingPanel {...props} />);
    const checkboxes = screen.getAllByRole("checkbox");
    // ambient, key, fill, then shadows — 4th toggle.
    fireEvent.click(checkboxes[3]);
    expect(props.onLighting).toHaveBeenCalledWith({ shadowEnabled: false });
  });

  test("exposure field reads the configured value and commits changes", () => {
    const props = baseProps({ lightingConfig: { exposure: 0.9 } });
    render(<LightingPanel {...props} />);
    const numberInputs = document.querySelectorAll('input[type="number"]');
    const exposureInput = Array.from(numberInputs).find((el) => el.value === "0.9");
    expect(exposureInput).toBeTruthy();
    fireEvent.change(exposureInput, { target: { value: "1.2" } });
    expect(props.onLighting).toHaveBeenCalledWith({ exposure: 1.2 });
  });

  test("add panel / add spotlight buttons call onAddLight with the right type", () => {
    const props = baseProps();
    render(<LightingPanel {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Add panel light" }));
    expect(props.onAddLight).toHaveBeenCalledWith("panel");
    fireEvent.click(screen.getByRole("button", { name: "Add spotlight" }));
    expect(props.onAddLight).toHaveBeenCalledWith("spot");
  });

  test("auto-distribute requires a second click to confirm when lights already exist", () => {
    const existingLight = { id: "l1", type: "panel", label: "Panel", enabled: true, intensity: 3, color: "#ffffff", position: [0, 3, 0], width: 2, height: 1 };
    const props = baseProps({ ceilingLights: [existingLight] });
    render(<LightingPanel {...props} />);
    const distributeBtn = screen.getByRole("button", { name: /distribute/i });
    fireEvent.click(distributeBtn);
    expect(props.onAutoDistribute).not.toHaveBeenCalled();
    fireEvent.click(distributeBtn);
    expect(props.onAutoDistribute).toHaveBeenCalledTimes(1);
  });

  test("missing lightingConfig entirely still renders with defaults, no crash", () => {
    expect(() => render(<LightingPanel {...baseProps({ lightingConfig: null })} />)).not.toThrow();
  });

  test("legacy controls stay locked until local modern preview is active", () => {
    const previewProps = baseProps({
      isLegacyLighting: true,
      previewModernLighting: false,
      onPreviewModernLighting: vi.fn(),
      onApplyModernLighting: vi.fn(),
    });
    const { rerender } = render(<LightingPanel {...previewProps} />);
    expect(document.querySelector(".v2-lighting-modern-controls")?.disabled).toBe(true);

    rerender(
      <LightingPanel
        {...previewProps}
        previewModernLighting
        onCancelModernLightingPreview={vi.fn()}
      />,
    );
    expect(document.querySelector(".v2-lighting-modern-controls")?.disabled).toBe(false);
  });

  test("keeps environment fine-tuning visible without a disclosure", () => {
    render(
      <LightingPanel
        {...baseProps({
          activeSection: "environment",
          environmentConfig: {},
          onEnvironment: vi.fn(),
        })}
      />,
    );

    expect(screen.getByText("Fine-tune environment").closest("details")).toBeNull();
    expect(document.querySelectorAll('[data-look-section="environment"] input[type="number"]')).toHaveLength(2);
  });

  test("keeps the window exterior with Environment controls", () => {
    const props = baseProps({
      activeSection: "environment",
      environmentConfig: {},
      exteriorConfig: { enabled: false },
      onEnvironment: vi.fn(),
      onExterior: vi.fn(),
    });
    render(<LightingPanel {...props} />);

    expect(screen.getByText("Window exterior", { exact: true }).closest("details")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: /^Show exterior through openings/ }));
    expect(props.onExterior).toHaveBeenCalledWith({ enabled: true });
  });

  test("device quality preview is editor-local and reports the resolved automatic tier", async () => {
    const props = baseProps({
      activeSection: "post_processing",
      qualityPreviewTier: "auto",
      resolvedQualityTier: "balanced",
      onQualityPreviewTierChange: vi.fn(),
    });
    render(<LightingPanel {...props} />);

    expect(screen.getByText("Post-processing").closest("details")).toBeNull();
    const qualitySelect = screen.getByRole("combobox", { name: /Device quality preview/ });
    expect(screen.getByRole("option", { name: "Auto (currently: Balanced)" })).toBeTruthy();

    fireEvent.change(qualitySelect, { target: { value: "constrained" } });
    expect(props.onQualityPreviewTierChange).toHaveBeenCalledWith("constrained");
  });

  test("labels the ceiling-light scale slider for assistive technology", () => {
    render(<LightingPanel {...baseProps({ ceilingLights: [existingCeilingLight] })} />);

    expect(screen.getByRole("slider", { name: "Ceiling scale" })).toBeTruthy();
  });
});

describe("KelvinPicker", () => {
  test("presents Kelvin values as presets that replace the current custom color", () => {
    const onUpdate = vi.fn();
    const { rerender } = render(<KelvinPicker color="#800080" onUpdate={onUpdate} />);
    const warmPreset = screen.getByRole("button", { name: "3K" });

    expect(screen.getByText("Custom color")).toBeTruthy();
    expect(warmPreset.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(warmPreset);
    expect(onUpdate).toHaveBeenCalledWith({ color: kelvinToHex(3000) });

    rerender(<KelvinPicker color={kelvinToHex(3000).toUpperCase()} onUpdate={onUpdate} />);
    expect(screen.queryByText("Custom color")).toBeNull();
    expect(screen.getByRole("button", { name: "3K" }).getAttribute("aria-pressed")).toBe("true");
  });
});
