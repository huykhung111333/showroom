import { useEffect, useMemo, useState } from "react";
import {
  clearStoredAdminApiKey,
  getStoredAdminApiKey,
  storeAdminApiKey,
} from "./adminAuth";
import {
  archiveProduct,
  createProductWithConfig,
  deleteProduct,
  loadAdminProductConfig,
  loadAdminProducts,
  publishProduct,
  unpublishProduct,
  updateProductConfig,
} from "./adminApi";

const EMPTY_ARRAY_JSON = "[]";

export function AdminApp({ onNavigate }) {
  const [location, setLocation] = useState(() => ({
    pathname: window.location.pathname,
    search: window.location.search,
  }));
  const [adminApiKey, setAdminApiKey] = useState(() => getStoredAdminApiKey());
  const [draftApiKey, setDraftApiKey] = useState(() => getStoredAdminApiKey());
  const route = useMemo(() => parseAdminRoute(location.pathname), [location.pathname]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "auto";

    const handlePopState = () => {
      setLocation({
        pathname: window.location.pathname,
        search: window.location.search,
      });
      onNavigate(window.location.pathname);
    };

    window.addEventListener("popstate", handlePopState);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("popstate", handlePopState);
    };
  }, [onNavigate]);

  useEffect(() => {
    if (route.kind === "admin-root") {
      navigateTo("/admin/products", { replace: true, onNavigate, setLocation });
    }
  }, [route.kind, onNavigate]);

  if (!adminApiKey) {
    return (
      <AdminKeyScreen
        draftApiKey={draftApiKey}
        onChange={setDraftApiKey}
        onSave={() => {
          storeAdminApiKey(draftApiKey.trim());
          setAdminApiKey(draftApiKey.trim());
        }}
      />
    );
  }

  return (
    <div className="admin-shell">
      <header className="admin-header">
        <div>
          <div className="admin-kicker">Showroom Admin</div>
          <h1>Metadata Dashboard</h1>
        </div>
        <div className="admin-header-actions">
          <button
            type="button"
            onClick={() => navigateTo("/admin/products", { onNavigate, setLocation })}
          >
            Products
          </button>
          <button
            type="button"
            onClick={() => {
              clearStoredAdminApiKey();
              setAdminApiKey("");
              setDraftApiKey("");
            }}
          >
            Clear Admin Key
          </button>
        </div>
      </header>

      <main className="admin-main">
        {route.kind === "products-list" && (
          <ProductListPage
            adminApiKey={adminApiKey}
            search={location.search}
            onNavigate={(path) => navigateTo(path, { onNavigate, setLocation })}
          />
        )}
        {route.kind === "product-new" && (
          <ProductEditorPage
            adminApiKey={adminApiKey}
            mode="create"
            search={location.search}
            onNavigate={(path) => navigateTo(path, { onNavigate, setLocation })}
          />
        )}
        {route.kind === "product-edit" && (
          <ProductEditorPage
            adminApiKey={adminApiKey}
            mode="edit"
            productId={route.productId}
            search={location.search}
            onNavigate={(path) => navigateTo(path, { onNavigate, setLocation })}
          />
        )}
        {route.kind === "not-found" && (
          <section className="admin-card">
            <h2>Route not found</h2>
            <p>The requested admin page does not exist.</p>
          </section>
        )}
      </main>
    </div>
  );
}

function ProductListPage({ adminApiKey, search, onNavigate }) {
  const [state, setState] = useState({
    products: [],
    loading: true,
    actionProductId: null,
    error: null,
    success: null,
  });

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    loadAdminProducts(adminApiKey, { signal: controller.signal })
      .then((products) => {
        if (active) {
          setState({
            products,
            loading: false,
            actionProductId: null,
            error: null,
            success: null,
          });
        }
      })
      .catch((error) => {
        if (active) {
          setState({
            products: [],
            loading: false,
            actionProductId: null,
            error,
            success: null,
          });
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [adminApiKey]);

  async function handleLifecycleAction(product, action) {
    setState((current) => ({
      ...current,
      actionProductId: product.id,
      error: null,
      success: null,
    }));

    try {
      const actionRequest = {
        publish: publishProduct,
        unpublish: unpublishProduct,
        archive: archiveProduct,
      }[action];
      const updated = await actionRequest(product.id, adminApiKey);

      setState((current) => ({
        ...current,
        products: current.products.map((item) =>
          item.id === updated.id
            ? {
                ...item,
                status: updated.status,
                publishedAt: updated.publishedAt,
              }
            : item,
        ),
        actionProductId: null,
        error: null,
        success: `${product.name} is now ${updated.status.toLowerCase()}.`,
      }));
    } catch (error) {
      setState((current) => ({
        ...current,
        actionProductId: null,
        error,
        success: null,
      }));
    }
  }

  const flashMessage = new URLSearchParams(search).get("message");

  return (
    <section className="admin-card">
      <div className="admin-card-header">
        <div>
          <h2>Products</h2>
          <p>Manage product metadata exposed by the public showroom API.</p>
        </div>
        <button type="button" onClick={() => onNavigate("/admin/products/new")}>
          New Product
        </button>
      </div>

      {flashMessage && <p className="admin-success">{flashMessage}</p>}
      {state.success && <p className="admin-success">{state.success}</p>}
      {state.loading && <p className="admin-muted">Loading products...</p>}
      {state.error && <AdminError error={state.error} />}

      {!state.loading && !state.error && (
        <div className="admin-table-wrapper">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>ID</th>
                <th>Status</th>
                <th>Model</th>
                <th>Showroom</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {state.products.map((product) => (
                <tr key={product.id}>
                  <td>{product.name}</td>
                  <td><code>{product.id}</code></td>
                  <td>
                    <span className={`admin-status admin-status-${product.status?.toLowerCase()}`}>
                      {product.status ?? "UNKNOWN"}
                    </span>
                  </td>
                  <td className="admin-table-asset">{product.modelKey ?? product.modelUrl}</td>
                  <td>
                    {product.status === "PUBLISHED" ? (
                      <a
                        href={`/?product=${encodeURIComponent(product.id)}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Open showroom
                      </a>
                    ) : (
                      <span className="admin-muted">Not public</span>
                    )}
                  </td>
                  <td className="admin-row-actions">
                    <button
                      type="button"
                      onClick={() => onNavigate(`/admin/products/${product.id}/edit`)}
                    >
                      Edit
                    </button>
                    {product.status !== "PUBLISHED" && (
                      <button
                        type="button"
                        disabled={state.actionProductId === product.id}
                        onClick={() => handleLifecycleAction(product, "publish")}
                      >
                        Publish
                      </button>
                    )}
                    {product.status === "PUBLISHED" && (
                      <button
                        type="button"
                        disabled={state.actionProductId === product.id}
                        onClick={() => handleLifecycleAction(product, "unpublish")}
                      >
                        Unpublish
                      </button>
                    )}
                    {product.status !== "ARCHIVED" && (
                      <button
                        type="button"
                        className="admin-danger-button"
                        disabled={state.actionProductId === product.id}
                        onClick={() => handleLifecycleAction(product, "archive")}
                      >
                        Archive
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function ProductEditorPage({ adminApiKey, mode, onNavigate, productId, search }) {
  const [formState, setFormState] = useState(() => createEmptyFormState());
  const [pageState, setPageState] = useState({
    loading: mode === "edit",
    saving: false,
    deleting: false,
    error: null,
    success: null,
  });
  const flashMessage = new URLSearchParams(search).get("message");

  useEffect(() => {
    if (mode !== "edit" || !productId) {
      return;
    }

    let active = true;
    const controller = new AbortController();

    loadAdminProductConfig(productId, adminApiKey, { signal: controller.signal })
      .then((config) => {
        if (!active) {
          return;
        }

        setFormState(mapProductConfigToFormState(config));
        setPageState({
          loading: false,
          saving: false,
          deleting: false,
          error: null,
          success: null,
        });
      })
      .catch((error) => {
        if (active) {
          setPageState({
            loading: false,
            saving: false,
            deleting: false,
            error,
            success: null,
          });
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [adminApiKey, mode, productId]);

  const parsedPayload = parseEditorPayload(formState);

  async function handleSubmit(event) {
    event.preventDefault();

    if (!parsedPayload.success) {
      setPageState((current) => ({
        ...current,
        error: new Error(parsedPayload.message),
        success: null,
      }));
      return;
    }

    setPageState((current) => ({
      ...current,
      saving: true,
      error: null,
      success: null,
    }));

    try {
      let savedConfig;

      if (mode === "create") {
        savedConfig = await createProductWithConfig(parsedPayload.payload, adminApiKey);
      } else {
        const configUpdate = { ...parsedPayload.payload };
        delete configUpdate.id;
        savedConfig = await updateProductConfig(productId, configUpdate, adminApiKey);
      }

      const refreshedConfig = await loadAdminProductConfig(savedConfig.id, adminApiKey);

      setFormState(mapProductConfigToFormState(refreshedConfig));
      setPageState((current) => ({
        ...current,
        loading: false,
        saving: false,
        error: null,
        success: "Saved successfully.",
      }));

      if (mode === "create") {
        onNavigate(`/admin/products/${savedConfig.id}/edit?message=Created successfully.`);
      }
    } catch (error) {
      setPageState((current) => ({
        ...current,
        saving: false,
        error,
        success: null,
      }));
    }
  }

  async function handleDelete() {
    if (!productId) {
      return;
    }

    const confirmed = window.confirm(
      `Delete product "${productId}" and all nested metadata?`,
    );

    if (!confirmed) {
      return;
    }

    setPageState((current) => ({
      ...current,
      deleting: true,
      error: null,
      success: null,
    }));

    try {
      await deleteProduct(productId, adminApiKey);
      onNavigate("/admin/products?message=Product deleted.");
    } catch (error) {
      setPageState((current) => ({
        ...current,
        deleting: false,
        error,
        success: null,
      }));
    }
  }

  return (
    <section className="admin-card">
      <div className="admin-card-header">
        <div>
          <h2>{mode === "create" ? "Create Product" : `Edit Product: ${productId}`}</h2>
          <p>
            Phase 1 admin UI stores nested metadata through validated JSON
            textareas instead of complex drag-and-drop forms.
          </p>
        </div>
        {formState.id && (
          <a
            href={`/?product=${encodeURIComponent(formState.id)}`}
            target="_blank"
            rel="noreferrer"
          >
            Open showroom
          </a>
        )}
      </div>

      {pageState.loading && <p className="admin-muted">Loading product metadata...</p>}
      {flashMessage && <p className="admin-success">{flashMessage}</p>}
      {pageState.error && <AdminError error={pageState.error} />}
      {pageState.success && <p className="admin-success">{pageState.success}</p>}

      {!pageState.loading && (
        <form className="admin-form" onSubmit={handleSubmit}>
          <fieldset className="admin-fieldset">
            <legend>Basic Info</legend>
            <label>
              <span>ID / Slug</span>
              <input
                value={formState.id}
                onChange={(event) =>
                  setFormState((current) => ({ ...current, id: event.target.value }))
                }
                disabled={mode === "edit"}
                required
              />
            </label>
            <label>
              <span>Name</span>
              <input
                value={formState.name}
                onChange={(event) =>
                  setFormState((current) => ({ ...current, name: event.target.value }))
                }
                required
              />
            </label>
            <label>
              <span>Description</span>
              <textarea
                rows={3}
                value={formState.description}
                onChange={(event) =>
                  setFormState((current) => ({
                    ...current,
                    description: event.target.value,
                  }))
                }
              />
            </label>
          </fieldset>

          <fieldset className="admin-fieldset">
            <legend>Asset Keys</legend>
            <label>
              <span>Model Key</span>
              <input
                value={formState.modelKey}
                onChange={(event) =>
                  setFormState((current) => ({
                    ...current,
                    modelKey: event.target.value,
                  }))
                }
                placeholder="models/chair/model.glb"
                required
              />
            </label>
            <p className="admin-hint">
              Asset keys are relative paths, not full URLs. Files still need to
              be copied manually into backend storage.
            </p>
          </fieldset>

          <fieldset className="admin-fieldset">
            <legend>Default Config</legend>
            <label>
              <span>Default Color ID</span>
              <input
                value={formState.defaultColorId}
                onChange={(event) =>
                  setFormState((current) => ({
                    ...current,
                    defaultColorId: event.target.value,
                  }))
                }
                placeholder="default"
              />
            </label>
            <label>
              <span>Default Material ID</span>
              <input
                value={formState.defaultMaterialId}
                onChange={(event) =>
                  setFormState((current) => ({
                    ...current,
                    defaultMaterialId: event.target.value,
                  }))
                }
                placeholder="default"
              />
            </label>
          </fieldset>

          <JsonFieldset
            legend="Colors / Materials"
            fields={[
              {
                label: "Colors JSON",
                value: formState.colorsJson,
                onChange: (value) =>
                  setFormState((current) => ({ ...current, colorsJson: value })),
              },
              {
                label: "Materials JSON",
                value: formState.materialsJson,
                onChange: (value) =>
                  setFormState((current) => ({ ...current, materialsJson: value })),
              },
            ]}
          />

          <JsonFieldset
            legend="Hotspots / Tour Steps"
            fields={[
              {
                label: "Hotspots JSON",
                value: formState.hotspotsJson,
                onChange: (value) =>
                  setFormState((current) => ({ ...current, hotspotsJson: value })),
              },
              {
                label: "Tour Steps JSON",
                value: formState.tourStepsJson,
                onChange: (value) =>
                  setFormState((current) => ({ ...current, tourStepsJson: value })),
              },
            ]}
          />

          {!parsedPayload.success && (
            <p className="admin-error">{parsedPayload.message}</p>
          )}

          <div className="admin-form-actions">
            <button type="submit" disabled={pageState.saving || pageState.deleting}>
              {pageState.saving
                ? "Saving..."
                : mode === "create"
                  ? "Create Product"
                  : "Save Changes"}
            </button>
            {mode === "edit" && (
              <button
                type="button"
                className="admin-danger-button"
                disabled={pageState.saving || pageState.deleting}
                onClick={handleDelete}
              >
                {pageState.deleting ? "Deleting..." : "Delete Product"}
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}

function JsonFieldset({ legend, fields }) {
  return (
    <fieldset className="admin-fieldset">
      <legend>{legend}</legend>
      {fields.map((field) => (
        <label key={field.label}>
          <span>{field.label}</span>
          <textarea
            rows={10}
            value={field.value}
            onChange={(event) => field.onChange(event.target.value)}
            spellCheck={false}
          />
        </label>
      ))}
    </fieldset>
  );
}

function AdminError({ error }) {
  const validationErrors = error.details?.validationErrors;

  return (
    <div className="admin-error" role="alert">
      <div>{error.message}</div>
      {Array.isArray(validationErrors) && validationErrors.length > 0 && (
        <ul>
          {validationErrors.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function AdminKeyScreen({ draftApiKey, onChange, onSave }) {
  return (
    <main className="admin-key-screen">
      <section className="admin-card admin-key-card">
        <h1>Enter Admin API Key</h1>
        <p>
          Mutation requests require the backend admin key. It is stored in your
          browser localStorage and sent only on admin write actions.
        </p>
        <label>
          <span>Admin API Key</span>
          <input
            type="password"
            value={draftApiKey}
            onChange={(event) => onChange(event.target.value)}
            autoFocus
          />
        </label>
        <button type="button" disabled={!draftApiKey.trim()} onClick={onSave}>
          Save Key
        </button>
      </section>
    </main>
  );
}

function createEmptyFormState() {
  return {
    id: "",
    name: "",
    description: "",
    modelKey: "",
    defaultColorId: "",
    defaultMaterialId: "",
    colorsJson: EMPTY_ARRAY_JSON,
    materialsJson: EMPTY_ARRAY_JSON,
    hotspotsJson: EMPTY_ARRAY_JSON,
    tourStepsJson: EMPTY_ARRAY_JSON,
  };
}

function parseEditorPayload(formState) {
  if (!formState.id.trim()) {
    return { success: false, message: "ID / slug is required." };
  }

  if (!formState.name.trim()) {
    return { success: false, message: "Name is required." };
  }

  if (!formState.modelKey.trim()) {
    return { success: false, message: "Model key is required." };
  }

  try {
    const colors = parseJsonArray(formState.colorsJson, "Colors JSON");
    const materials = parseJsonArray(formState.materialsJson, "Materials JSON");
    const hotspots = parseJsonArray(formState.hotspotsJson, "Hotspots JSON");
    const tourSteps = parseJsonArray(formState.tourStepsJson, "Tour Steps JSON");

    return {
      success: true,
      payload: {
        id: formState.id.trim(),
        name: formState.name.trim(),
        description: formState.description.trim() || null,
        modelUrl: formState.modelKey.trim(),
        defaultColorId: formState.defaultColorId.trim() || null,
        defaultMaterialId: formState.defaultMaterialId.trim() || null,
        colors,
        materials,
        hotspots,
        tourSteps,
      },
    };
  } catch (error) {
    return { success: false, message: error.message };
  }
}

function parseJsonArray(value, fieldName) {
  let parsed;

  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error(`${fieldName} must be valid JSON.`);
  }

  if (!Array.isArray(parsed)) {
    throw new Error(`${fieldName} must be a JSON array.`);
  }

  return parsed;
}

function parseAdminRoute(pathname) {
  if (pathname === "/admin") {
    return { kind: "admin-root" };
  }

  if (pathname === "/admin/products") {
    return { kind: "products-list" };
  }

  if (pathname === "/admin/products/new") {
    return { kind: "product-new" };
  }

  const match = pathname.match(/^\/admin\/products\/([^/]+)\/edit$/);
  if (match) {
    return { kind: "product-edit", productId: decodeURIComponent(match[1]) };
  }

  return { kind: "not-found" };
}

function navigateTo(path, { onNavigate, setLocation, replace = false }) {
  const url = new URL(path, window.location.origin);
  window.history[replace ? "replaceState" : "pushState"](null, "", url);
  setLocation({ pathname: url.pathname, search: url.search });
  onNavigate(url.pathname);
}

function formatJson(value) {
  return JSON.stringify(value, null, 2);
}

function mapProductConfigToFormState(config) {
  return {
    id: config.id,
    name: config.name,
    description: config.description ?? "",
    modelKey: config.modelKey ?? config.modelUrl,
    defaultColorId: config.defaultColorId ?? "",
    defaultMaterialId: config.defaultMaterialId ?? "",
    // API config records include database metadata. Keep editor JSON limited to
    // the strict mutation contract so an unchanged product can be saved safely.
    colorsJson: formatJson(
      config.colors.map((color) => ({
        id: color.id,
        label: color.label,
        value: color.value,
        preserveOriginal: color.preserveOriginal,
      })),
    ),
    materialsJson: formatJson(
      config.materials.map((material) => ({
        id: material.id,
        label: material.label,
        roughness: material.roughness,
        metalness: material.metalness,
        preserveOriginal: material.preserveOriginal,
      })),
    ),
    hotspotsJson: formatJson(
      config.hotspots.map((hotspot) => ({
        id: hotspot.id,
        title: hotspot.title,
        description: hotspot.description,
        markerPosition: hotspot.markerPosition,
        cameraPosition: hotspot.cameraPosition,
        target: hotspot.target,
      })),
    ),
    tourStepsJson: formatJson(
      config.tourSteps.map((step) => ({
        id: step.id,
        order: step.order,
        hotspotId: step.hotspotId,
        title: step.title,
        description: step.description,
        cameraPosition: step.cameraPosition,
        target: step.target,
        duration: step.duration,
      })),
    ),
  };
}
