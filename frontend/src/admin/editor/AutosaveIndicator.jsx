import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useProductEditorStore } from "../../stores/useProductEditorStore";

export function AutosaveIndicator() {
  const { t } = useTranslation("editor");
  const autosaveStatus = useProductEditorStore((s) => s.autosaveStatus);
  const lastSavedAt = useProductEditorStore((s) => s.lastSavedAt);
  const [, setTick] = useState(0);

  useEffect(() => {
    if (autosaveStatus !== "saved") return;
    const id = setInterval(() => setTick((t) => t + 1), 30_000);
    return () => clearInterval(id);
  }, [autosaveStatus, lastSavedAt]);

  if (autosaveStatus === "saving") {
    return <span className="pe-autosave pe-autosave--saving">{t("autosaveIndicator.saving")}</span>;
  }
  if (autosaveStatus === "conflict") {
    return <span className="pe-autosave pe-autosave--error" role="alert">{t("autosaveIndicator.conflict")}</span>;
  }
  if (autosaveStatus === "error") {
    return <span className="pe-autosave pe-autosave--error">{t("autosaveIndicator.saveFailed")}</span>;
  }
  if (autosaveStatus === "saved" && lastSavedAt) {
    return (
      <span className="pe-autosave pe-autosave--saved">
        {t("autosaveIndicator.savedRelative", { time: formatRelative(t, lastSavedAt) })}
      </span>
    );
  }
  return <span className="pe-autosave">{t("autosaveIndicator.saved")}</span>;
}

function formatRelative(t, date) {
  const secs = Math.round((Date.now() - date.getTime()) / 1000);
  if (secs < 5) return t("autosaveIndicator.justNow");
  if (secs < 60) return t("autosaveIndicator.secondsAgo", { count: secs });
  return t("autosaveIndicator.minutesAgo", { count: Math.round(secs / 60) });
}
