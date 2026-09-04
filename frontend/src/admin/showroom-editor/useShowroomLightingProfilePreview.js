import { useCallback, useState } from "react";
import {
  createStudioLightingConfig,
  LEGACY_LIGHTING_PROFILE,
  normalizeLightingProfile,
} from "../../showroom-v2/showroomLightingRuntime";

/** Holds the local-only studio-lighting preview until an operator applies it. */
export function useShowroomLightingProfilePreview({
  config,
  invalidateCanvas,
  showroomId,
  updateLightingConfig,
}) {
  const [lightingPreview, setLightingPreview] = useState({ showroomId: null, config: null });
  const hasModernLightingPreview = normalizeLightingProfile(config.lightingConfig?.renderProfile) === LEGACY_LIGHTING_PROFILE
    && lightingPreview.showroomId === showroomId
    && Boolean(lightingPreview.config);

  const handlePreviewModernLighting = useCallback(() => {
    setLightingPreview({
      showroomId,
      config: createStudioLightingConfig(config.lightingConfig),
    });
    invalidateCanvas();
  }, [config.lightingConfig, invalidateCanvas, showroomId]);

  const handleCancelModernLightingPreview = useCallback(() => {
    setLightingPreview({ showroomId: null, config: null });
    invalidateCanvas();
  }, [invalidateCanvas]);

  const handleUpdateModernLightingPreview = useCallback((patch) => {
    setLightingPreview((current) => {
      if (current.showroomId !== showroomId || !current.config) return current;
      return {
        ...current,
        config: {
          ...current.config,
          ...patch,
        },
      };
    });
    invalidateCanvas();
  }, [invalidateCanvas, showroomId]);

  const handleApplyModernLighting = useCallback(() => {
    updateLightingConfig(
      hasModernLightingPreview
        ? lightingPreview.config
        : createStudioLightingConfig(config.lightingConfig),
    );
    setLightingPreview({ showroomId: null, config: null });
    invalidateCanvas();
  }, [config.lightingConfig, hasModernLightingPreview, invalidateCanvas, lightingPreview.config, updateLightingConfig]);

  return {
    handleApplyModernLighting,
    handleCancelModernLightingPreview,
    handlePreviewModernLighting,
    handleUpdateModernLightingPreview,
    lightingPreview,
  };
}
