function isViewerShortcutBlockedByTarget(target) {
  return Boolean(target?.closest?.(
    'input, textarea, select, button, a, [contenteditable="true"], dialog, [role="dialog"], [role="menu"], [role="listbox"]',
  ));
}

export function shouldActivateViewerTarget(event, { hasTarget, modalOpen = false } = {}) {
  if (!hasTarget || modalOpen || event?.defaultPrevented || event?.repeat) return false;
  if (event?.altKey || event?.ctrlKey || event?.metaKey || event?.shiftKey) return false;
  if (isViewerShortcutBlockedByTarget(event?.target)) return false;
  return event?.code === "KeyE" || event?.key === "Enter";
}
