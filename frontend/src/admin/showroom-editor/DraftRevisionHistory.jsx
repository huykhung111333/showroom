import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { History, RotateCcw } from "lucide-react";
import { ConfirmDialog } from "../AdminCommon";
import { listShowroomDraftRevisions } from "../adminApi";

function formatRevisionTime(value, locale) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

export function DraftRevisionHistory({ showroomId, adminApiKey, draftVersion, isDirty, onRestore }) {
  const { t, i18n } = useTranslation("showroomEditor");
  const [state, setState] = useState({ requestKey: null, error: null, revisions: [] });
  const [candidate, setCandidate] = useState(null);
  const [restoring, setRestoring] = useState(false);

  const requestKey = `${showroomId}:${draftVersion ?? "none"}`;
  const loading = state.requestKey !== requestKey;
  const error = loading ? null : state.error;
  const revisions = loading ? [] : state.revisions;

  useEffect(() => {
    let active = true;
    listShowroomDraftRevisions(showroomId, adminApiKey)
      .then((body) => {
        if (active) setState({ requestKey, error: null, revisions: Array.isArray(body?.data) ? body.data : [] });
      })
      .catch((error) => {
        if (active) setState({ requestKey, error, revisions: [] });
      });
    return () => { active = false; };
  }, [adminApiKey, requestKey, showroomId]);

  async function confirmRestore() {
    if (!candidate || restoring) return;
    setRestoring(true);
    const restored = await onRestore?.(candidate.id);
    setRestoring(false);
    if (restored) setCandidate(null);
  }

  return (
    <section className="v2-inspector-card v2-draft-history" aria-labelledby="showroom-draft-history-heading">
      <header>
        <span>
          <strong id="showroom-draft-history-heading"><History size={15} aria-hidden="true" /> {t("draftHistory.title")}</strong>
          <small>{t("draftHistory.description")}</small>
        </span>
      </header>
      {loading && <p className="admin-muted">{t("draftHistory.loading")}</p>}
      {!loading && error && <p className="v2-panel-msg" role="status">{t("draftHistory.unavailable")}</p>}
      {!loading && !error && revisions.length === 0 && <p className="admin-muted">{t("draftHistory.empty")}</p>}
      {!loading && !error && revisions.length > 0 && (
        <ol className="v2-draft-history-list">
          {revisions.map((revision) => (
            <li key={revision.id}>
              <span>
                <strong>{t("draftHistory.version", { version: revision.draftVersion })}</strong>
                <small>{revision.actorName || revision.actorUserId || t("draftHistory.unknownActor")} · {formatRevisionTime(revision.createdAt, i18n.language)}</small>
              </span>
              <button
                type="button"
                className="v2-icon-btn"
                aria-label={t("draftHistory.restoreVersion", { version: revision.draftVersion })}
                title={isDirty ? t("draftHistory.saveBeforeRestore") : t("draftHistory.restoreVersion", { version: revision.draftVersion })}
                disabled={isDirty || restoring}
                onClick={() => setCandidate(revision)}
              ><RotateCcw size={14} /></button>
            </li>
          ))}
        </ol>
      )}
      {isDirty && <p className="v2-panel-msg" role="status">{t("draftHistory.saveBeforeRestore")}</p>}
      {candidate && (
        <ConfirmDialog
          title={t("draftHistory.restoreTitle", { version: candidate.draftVersion })}
          description={t("draftHistory.restoreDescription")}
          confirmLabel={restoring ? t("draftHistory.restoring") : t("draftHistory.restore")}
          confirmVariant="danger"
          onCancel={() => setCandidate(null)}
          onConfirm={confirmRestore}
        />
      )}
    </section>
  );
}
