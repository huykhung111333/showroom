import { useEffect, useState } from "react";

import { Button } from "../components/ui/Button.jsx";
import { avatarInitials, createAvatarPreview, validateAvatarFile } from "./profileApi.js";

const PREVIEW_STYLE = { alignItems: "center", background: "var(--color-surface-subtle, #eef2f7)", borderRadius: "999px", display: "flex", height: 96, justifyContent: "center", overflow: "hidden", width: 96 };
const INITIALS_STYLE = { fontSize: "1.5rem", fontWeight: 700, letterSpacing: "0.04em" };

export function AvatarEditor({ api, avatarUrl, displayName, onAvatarChanged, onSessionExpired, t, variant = "account" }) {
  const [avatarOverride, setAvatarOverride] = useState(undefined);
  const [preview, setPreview] = useState(null);
  const [file, setFile] = useState(null);
  const [status, setStatus] = useState("idle");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState(null);
  const currentUrl = avatarOverride === undefined ? api.resolveAvatarUrl(avatarUrl) : avatarOverride;
  const busy = status === "uploading" || status === "deleting";
  const imageUrl = preview?.url ?? currentUrl;
  const copy = (key, fallback, options) => t?.(`profile.avatar.${key}`, { defaultValue: fallback, ...options }) ?? fallback;

  useEffect(() => () => preview?.revoke(), [preview]);

  function chooseFile(event) {
    const nextFile = event.target.files?.[0];
    event.target.value = "";
    if (!nextFile) return;
    const validation = validateAvatarFile(nextFile);
    if (validation) {
      setError(copy(validation, validation === "type" ? "Choose a JPEG, PNG, or WebP image." : "Choose an image no larger than 5 MB."));
      return;
    }
    if (currentUrl && !window.confirm(copy("replaceConfirm", "Replace your current avatar with this image?"))) return;
    setPreview(createAvatarPreview(nextFile));
    setFile(nextFile);
    setStatus("ready");
    setProgress(0);
    setError(null);
  }

  async function upload() {
    if (!file) return;
    setStatus("uploading");
    setProgress(10);
    setError(null);
    try {
      const initiated = await api.initiateAvatarUpload(file);
      setProgress(35);
      await api.uploadAvatarContent(initiated, file);
      setProgress(75);
      const result = await api.completeAvatarUpload(initiated.uploadId);
      setProgress(100);
      setAvatarOverride(result.avatarUrl);
      setFile(null);
      setPreview(null);
      setStatus("saved");
      onAvatarChanged?.(result.avatarUrl);
    } catch (uploadError) {
      if (uploadError?.status === 401) onSessionExpired?.();
      setStatus("error");
      setError(copy("uploadError", "The avatar could not be saved. Your current avatar is unchanged. Retry when ready."));
    }
  }

  async function remove() {
    if (!currentUrl || !window.confirm(copy("deleteConfirm", "Remove your current avatar?"))) return;
    setStatus("deleting");
    setError(null);
    try {
      await api.deleteAvatar();
      setAvatarOverride(null);
      setFile(null);
      setPreview(null);
      setStatus("saved");
      onAvatarChanged?.(null);
    } catch (deleteError) {
      if (deleteError?.status === 401) onSessionExpired?.();
      setStatus("error");
      setError(copy("deleteError", "The avatar could not be removed. Try again."));
    }
  }

  const prefix = variant === "admin" ? "admin" : "account";
  return (
    <section className={`${prefix}-avatar-editor`} aria-labelledby={`${prefix}-avatar-title`}>
      <h3 id={`${prefix}-avatar-title`}>{copy("title", "Profile picture")}</h3>
      <div className={`${prefix}-avatar-preview`} style={PREVIEW_STYLE} aria-label={copy("preview", "Square avatar preview") }>
        {imageUrl
          ? (
            <svg role="img" aria-label={copy("alt", `Avatar for ${displayName || "account"}`, { name: displayName || "account" })} viewBox="0 0 96 96" width="96" height="96">
              <image href={imageUrl} width="96" height="96" preserveAspectRatio="xMidYMid slice" />
            </svg>
          )
          : <span className={`${prefix}-avatar-initials`} style={INITIALS_STYLE} aria-label={copy("initials", "Initials avatar")}>{avatarInitials(displayName)}</span>}
      </div>
      <p>{copy("hint", "JPEG, PNG, or WebP up to 5 MB. The preview is center-cropped; the server resizes within 512 px.")}</p>
      <div className={variant === "admin" ? "admin-form-actions" : "account-profile-actions"}>
        <label className="ui-button ui-button--secondary ui-button--md" htmlFor={`${prefix}-avatar-file`}>
          <span>{copy(currentUrl ? "replace" : "choose", currentUrl ? "Choose replacement" : "Choose image")}</span>
          <input id={`${prefix}-avatar-file`} name="avatar" className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={chooseFile} />
        </label>
        {file && <Button type="button" variant="primary" disabled={busy} onClick={upload}>{copy(status === "error" ? "retry" : "upload", status === "error" ? "Retry upload" : "Save avatar")}</Button>}
        {currentUrl && <Button type="button" variant="danger" disabled={busy} onClick={remove}>{copy("delete", "Remove avatar")}</Button>}
      </div>
      {status === "uploading" && <progress max="100" value={progress} aria-label={copy("progress", "Avatar upload progress")}>{progress}%</progress>}
      {error && <p className={`${prefix}-form-error`} role="alert">{error}</p>}
      {status === "saved" && <p className={prefix === "admin" ? "admin-success" : "account-save-success"} role="status">{copy("saved", "Avatar updated.")}</p>}
    </section>
  );
}
