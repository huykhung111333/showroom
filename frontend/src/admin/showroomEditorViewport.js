export const SHOWROOM_EDITOR_MIN_WIDTH = 1280;
export const SHOWROOM_EDITOR_MIN_HEIGHT = 720;
export const SHOWROOM_EDITOR_VIEWPORT_QUERY = `(min-width: ${SHOWROOM_EDITOR_MIN_WIDTH}px) and (min-height: ${SHOWROOM_EDITOR_MIN_HEIGHT}px)`;

export function isShowroomEditorViewportSupported(width, height) {
  return Number(width) >= SHOWROOM_EDITOR_MIN_WIDTH && Number(height) >= SHOWROOM_EDITOR_MIN_HEIGHT;
}
