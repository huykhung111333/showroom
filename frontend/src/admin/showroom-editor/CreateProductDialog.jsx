import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AdminError, Modal } from "../AdminCommon";

// Product creation remains in the current authoring flow until the API has
// returned a real editor URL. This removes the browser prompt/speculative
// popup path while keeping an explicit, recoverable next step for the user.
export function CreateProductDialog({ assetId, initialName, onClose, onCreate }) {
  const { t } = useTranslation("showroomEditor");
  const inputRef = useRef(null);
  const [name, setName] = useState(initialName);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [created, setCreated] = useState(null);

  async function submit(event) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError(new Error(t("createProduct.nameRequired")));
      inputRef.current?.focus();
      return;
    }
    setSaving(true);
    setError(null);
    try {
      setCreated(await onCreate({ assetId, name: trimmed }));
    } catch (nextError) {
      setError(nextError);
    } finally {
      setSaving(false);
    }
  }

  const footer = created ? (
    <>
      <button type="button" className="v2-toolbar-btn" onClick={onClose}>{t("createProduct.close")}</button>
      <a className="v2-toolbar-btn v2-toolbar-btn--primary" href={`${created.editorUrl}?closeOnPublish=1`} target="_blank" rel="noreferrer">
        {t("createProduct.openEditor")}
      </a>
    </>
  ) : (
    <>
      <button type="button" className="v2-toolbar-btn" onClick={onClose} disabled={saving}>{t("createProduct.cancel")}</button>
      <button type="submit" form="create-product-from-asset" className="v2-toolbar-btn v2-toolbar-btn--primary" disabled={saving}>
        {saving ? t("createProduct.creatingProduct") : t("createProduct.create")}
      </button>
    </>
  );

  return (
    <Modal title={t("createProduct.title")} onClose={onClose} dismissable={!saving} initialFocusRef={inputRef} footer={footer}>
      {created ? (
        <div className="v2-product-create-success" role="status">
          <p>{t("createProduct.createdDescription", { name: created.name ?? name })}</p>
          <p>{t("createProduct.createdHint")}</p>
        </div>
      ) : (
        <form id="create-product-from-asset" onSubmit={submit}>
          <p className="admin-muted">{t("createProduct.description")}</p>
          {error && <AdminError error={error} />}
          <label className="v2-prop-group">
            <span>{t("createProduct.nameLabel")}</span>
            <input ref={inputRef} value={name} maxLength={255} onChange={(event) => setName(event.target.value)} disabled={saving} />
          </label>
        </form>
      )}
    </Modal>
  );
}
