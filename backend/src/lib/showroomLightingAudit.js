const MAX_LIGHTS = 12;
const MAX_SHADOW_SPOTLIGHTS = 2;

function inspectSnapshot(configSnapshot) {
  if (!configSnapshot || typeof configSnapshot !== "object") return null;
  const lighting = configSnapshot.lightingConfig && typeof configSnapshot.lightingConfig === "object"
    ? configSnapshot.lightingConfig
    : {};
  const lights = Array.isArray(lighting.ceilingLights) ? lighting.ceilingLights : [];
  const explicitProfile = lighting.renderProfile;
  return {
    profile: explicitProfile === "studio-v2" ? "studio-v2" : "legacy-v1",
    missingProfile: explicitProfile !== "legacy-v1" && explicitProfile !== "studio-v2",
    lightCount: lights.length,
    shadowSpotlightCount: lights.filter(
      (light) => light?.type === "spot" && light.castShadow === true,
    ).length,
  };
}

export function summarizeShowroomLighting(showrooms) {
  const report = {
    showroomCount: 0,
    snapshotCount: 0,
    missingProfileSnapshots: 0,
    legacyShowrooms: 0,
    modernShowrooms: 0,
    overLightLimit: [],
    overShadowLimit: [],
    profileMismatch: [],
  };

  for (const showroom of Array.isArray(showrooms) ? showrooms : []) {
    report.showroomCount += 1;
    const draft = inspectSnapshot(showroom.draft?.configSnapshot);
    const published = inspectSnapshot(showroom.publishedConfig?.configSnapshot);
    const effective = draft ?? published;
    if (effective?.profile === "studio-v2") report.modernShowrooms += 1;
    else report.legacyShowrooms += 1;

    for (const [source, snapshot] of [["draft", draft], ["published", published]]) {
      if (!snapshot) continue;
      report.snapshotCount += 1;
      if (snapshot.missingProfile) report.missingProfileSnapshots += 1;
      if (snapshot.lightCount > MAX_LIGHTS) {
        report.overLightLimit.push({ showroomId: showroom.id, name: showroom.name, source, count: snapshot.lightCount });
      }
      if (snapshot.shadowSpotlightCount > MAX_SHADOW_SPOTLIGHTS) {
        report.overShadowLimit.push({
          showroomId: showroom.id,
          name: showroom.name,
          source,
          count: snapshot.shadowSpotlightCount,
        });
      }
    }

    if (draft && published && draft.profile !== published.profile) {
      report.profileMismatch.push({
        showroomId: showroom.id,
        name: showroom.name,
        draft: draft.profile,
        published: published.profile,
      });
    }
  }

  return report;
}
