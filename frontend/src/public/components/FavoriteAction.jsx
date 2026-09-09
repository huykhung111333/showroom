import { useEffect, useState } from "react";
import { Heart } from "lucide-react";

import { accountLibraryApi } from "../../account/accountLibraryApi.js";
import { consumeAccountIntentOfKind, discardAccountIntent, saveAccountIntent } from "../../account/accountIntent.js";
import { LoginPromptDialog } from "./LoginPromptDialog.jsx";

export function FavoriteAction({ targetType, targetId, api = accountLibraryApi, t }) {
  const [state, setState] = useState({ status: "loading", available: false, favorite: false, busy: false, error: null });
  const [promptOpen, setPromptOpen] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    api.loadFavoriteState(targetType, targetId, { signal: controller.signal })
      .then((result) => setState({ ...result, busy: false, error: null }))
      .catch((error) => {
        if (error.name !== "AbortError") setState({ status: "error", available: false, favorite: false, busy: false, error: null });
      });
    return () => controller.abort();
  }, [api, targetId, targetType]);

  const label = state.favorite
    ? t("accountFavorite.remove", { defaultValue: "Remove from favorites" })
    : t("accountFavorite.add", { defaultValue: "Add to favorites" });

  async function toggle() {
    if (state.status === "guest") {
      saveAccountIntent({ kind: "favorite", targetType, targetId, returnTo: window.location.pathname + window.location.search });
      setPromptOpen(true);
      return;
    }
    const next = !state.favorite;
    setState((current) => ({ ...current, busy: true, error: null }));
    try {
      await api.setFavorite(targetType, targetId, next);
      setState((current) => ({ ...current, favorite: next, busy: false, error: null }));
    } catch (error) {
      setState((current) => ({ ...current, busy: false, error: error.status === 401 ? "session" : "write" }));
    }
  }

  if (state.status === "loading" || state.status === "disabled" || state.status === "error") return null;

  return (
    <div className="public-favorite-action">
      <button type="button" className="public-landing-button public-landing-button--secondary" aria-pressed={state.favorite} disabled={state.busy} onClick={toggle}>
        <Heart aria-hidden="true" fill={state.favorite ? "currentColor" : "none"} />
        {state.busy ? t("accountFavorite.saving", { defaultValue: "Saving…" }) : label}
      </button>
      {state.error && <p role="alert">{t(state.error === "session" ? "accountFavorite.sessionExpired" : "accountFavorite.error", { defaultValue: state.error === "session" ? "Sign in again to update favorites." : "Favorites could not be updated. The page is still available." })}</p>}
      {promptOpen && <LoginPromptDialog description={t("accountFavorite.signInDescription", { defaultValue: "Sign in to save this item." })} loginLabel={t("nav.login")} onAuthenticated={async () => {
        try {
          await api.setFavorite(targetType, targetId, true);
          consumeAccountIntentOfKind("favorite");
          setState({ status: "ready", available: true, favorite: true, busy: false, error: null });
        } catch {
          setState({ status: "ready", available: true, favorite: false, busy: false, error: "write" });
        } finally {
          setPromptOpen(false);
        }
      }} onClose={() => { discardAccountIntent({ kind: "favorite", targetType, targetId }); setPromptOpen(false); }} returnTo={window.location.pathname + window.location.search} title={t("accountFavorite.signInTitle", { defaultValue: "Save to favorites" })} />}
    </div>
  );
}
