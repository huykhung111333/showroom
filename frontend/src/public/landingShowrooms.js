const TEST_SHOWROOM_NAME = /^\s*\[test\]/i;

export function showroomEnterHref(showroom) {
  const slugOrId = showroom?.slug || showroom?.id;
  return slugOrId ? `/showrooms/${encodeURIComponent(slugOrId)}/enter` : "/showrooms";
}

export function isLandingShowroomReady(showroom) {
  return Boolean(showroom?.id && showroom?.thumbnailUrl)
    && !TEST_SHOWROOM_NAME.test(showroom.name ?? "");
}

export function selectLandingShowrooms(showrooms) {
  return Array.isArray(showrooms) ? showrooms.filter(isLandingShowroomReady) : [];
}
