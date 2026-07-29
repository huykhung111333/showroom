import { useEffect } from "react";
import {
  PUBLIC_BRAND,
  sanitizeDocumentText,
  useDocumentTitle,
} from "../metadata/documentTitle.js";

// META-002: route-specific title/description/canonical/Open Graph metadata
// for public list/detail routes. This is a client-side SPA — a crawler that
// does not execute JS (most social-preview bots) will not see these tags.
// Adopting SSR/prerendering to close that gap is a separate, not-yet-made
// architecture decision (spec §4/§12) — out of scope here.

const DEFAULT_DESCRIPTION =
  "Explore interactive 3D products and immersive multi-product showrooms in your browser.";

// Authored content (product/showroom name & description) comes from STAFF
// input and must be sanitized before landing in metadata: strip any
// HTML-like tags, collapse whitespace, and bound length to a normal OG
// description size.
export const sanitizeMetaText = sanitizeDocumentText;

export function useDocumentMeta({
  title,
  description,
  path,
  image,
  type = "website",
  brand = PUBLIC_BRAND,
}) {
  const fullTitle = useDocumentTitle({ pageTitle: title, brand });

  useEffect(() => {
    const safeDescription = sanitizeMetaText(description) || DEFAULT_DESCRIPTION;
    const canonicalUrl = `${window.location.origin}${path ?? window.location.pathname}`;

    const cleanups = [
      upsertMeta("description", safeDescription),
      upsertLinkCanonical(canonicalUrl),
      upsertMeta("og:title", fullTitle, "property"),
      upsertMeta("og:description", safeDescription, "property"),
      upsertMeta("og:type", type, "property"),
      upsertMeta("og:url", canonicalUrl, "property"),
      image ? upsertMeta("og:image", image, "property") : null,
    ].filter(Boolean);

    return () => {
      cleanups.forEach((cleanup) => cleanup());
    };
  }, [description, path, image, type, fullTitle]);
}

// Reuses an existing tag if present (e.g. index.html's static description
// meta) instead of creating a duplicate; restores the prior value on
// cleanup rather than removing a tag that predates this hook.
function upsertMeta(name, content, attr = "name") {
  const selector = `meta[${attr}="${name}"]`;
  let el = document.head.querySelector(selector);
  const isNew = !el;
  const previousContent = el?.getAttribute("content") ?? null;
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, name);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
  return () => {
    if (isNew) el.remove();
    else if (previousContent !== null) el.setAttribute("content", previousContent);
  };
}

function upsertLinkCanonical(url) {
  const selector = 'link[rel="canonical"]';
  let el = document.head.querySelector(selector);
  const isNew = !el;
  const previousHref = el?.getAttribute("href") ?? null;
  if (!el) {
    el = document.createElement("link");
    el.setAttribute("rel", "canonical");
    document.head.appendChild(el);
  }
  el.setAttribute("href", url);
  return () => {
    if (isNew) el.remove();
    else if (previousHref !== null) el.setAttribute("href", previousHref);
  };
}
