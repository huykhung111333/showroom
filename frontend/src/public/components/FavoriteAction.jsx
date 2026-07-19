import { useEffect, useState } from "react";
import { Heart } from "lucide-react";

import { accountLibraryApi } from "../../account/accountLibraryApi.js";

export function FavoriteAction({ targetType, targetId, api = accountLibraryApi, t }) {
  const [state, setState] = useState({ available: false, favorite: false, busy: false, error: null });

  useEffect(() => {
    const controller = new AbortController();
    api.loadFavoriteState(targetType, targetId, { signal: controller.signal })
      .then((result) => setState({ ...result, busy: false, error: null }))
      .catch((error) => {
        if (error.name !== "AbortError") setState({ available: false, favorite: false, busy: false, error: null });
      });
    return () => controller.abort();
  }, [api, targetId, targetType]);

  if (!state.available) return null;
  const label = state.favorite
    ? t("accountFavorite.remove", { defaultValue: "Remove from favorites" })
    : t("accountFavorite.add", { defaultValue: "Add to favorites" });

  async function toggle() {
    const next = !state.favorite;
    setState((current) => ({ ...current, busy: true, error: null }));
    try {
      await api.setFavorite(targetType, targetId, next);
      setState((current) => ({ ...current, favorite: next, busy: false, error: null }));
    } catch (error) {
      setState((current) => ({ ...current, busy: false, error: error.status === 401 ? "session" : "write" }));
    }
  }

  return (
    <div className="public-favorite-action">
      <button type="button" className="public-landing-button public-landing-button--secondary" aria-pressed={state.favorite} disabled={state.busy} onClick={toggle}>
        <Heart aria-hidden="true" fill={state.favorite ? "currentColor" : "none"} />
        {state.busy ? t("accountFavorite.saving", { defaultValue: "Saving…" }) : label}
      </button>
      {state.error && <p role="alert">{t(state.error === "session" ? "accountFavorite.sessionExpired" : "accountFavorite.error", { defaultValue: state.error === "session" ? "Sign in again to update favorites." : "Favorites could not be updated. The page is still available." })}</p>}
    </div>
  );
}
