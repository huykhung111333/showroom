import { useCallback, useEffect } from "react";

/** Routes and guards editor exits without mixing them into scene orchestration. */
export function useShowroomEditorNavigation({
  config,
  onNavigate,
  pendingWork,
  setConfirmLeave,
  showroomId,
  showroomMeta,
}) {
  const previewUrl = useCallback(() => {
    const token = showroomMeta?.draft?.previewToken;
    const slug = token ? showroomId : (config.slug || showroomId);
    return `/showrooms/${encodeURIComponent(slug)}/enter${token ? `?preview=${encodeURIComponent(token)}` : ""}`;
  }, [config.slug, showroomId, showroomMeta?.draft?.previewToken]);

  const back = useCallback(() => {
    if (!pendingWork.canLeaveSafely) {
      setConfirmLeave(true);
      return;
    }
    onNavigate("/admin/showrooms");
  }, [onNavigate, pendingWork.canLeaveSafely, setConfirmLeave]);

  useEffect(() => {
    if (pendingWork.canLeaveSafely) return undefined;
    const warnBeforeUnload = (event) => {
      event.preventDefault();
      event.returnValue = "";
      return "";
    };
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, [pendingWork.canLeaveSafely]);

  return { back, previewUrl };
}
