import { useEffect } from "react";

export const PUBLIC_BRAND = "Showroom 3D";
export const ADMIN_BRAND = "Showroom Admin";
export const DEFAULT_DOCUMENT_TITLE_LENGTH = 60;

export function sanitizeDocumentText(value, maxLength = Infinity) {
  if (!value) return "";
  const sanitized = String(value)
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!sanitized) return "";
  return truncateText(sanitized, maxLength);
}

export function formatDocumentTitle({
  pageTitle,
  brand = PUBLIC_BRAND,
  maxLength = DEFAULT_DOCUMENT_TITLE_LENGTH,
}) {
  const safePageTitle = sanitizeDocumentText(pageTitle);
  const safeBrand = sanitizeDocumentText(brand);

  if (!safeBrand) return truncateText(safePageTitle, maxLength);
  if (!safePageTitle) return truncateText(safeBrand, maxLength);

  const separator = " | ";
  const fullTitle = `${safePageTitle}${separator}${safeBrand}`;
  if (codePointLength(fullTitle) <= maxLength) return fullTitle;

  const pageBudget = maxLength - codePointLength(separator) - codePointLength(safeBrand);
  if (pageBudget <= 0) return truncateText(safeBrand, maxLength);
  return `${truncateText(safePageTitle, pageBudget)}${separator}${safeBrand}`;
}

export function useDocumentTitle(options) {
  const title = formatDocumentTitle(options);

  useEffect(() => {
    document.title = title;
  }, [title]);

  return title;
}

function truncateText(value, maxLength) {
  const points = Array.from(value);
  if (!Number.isFinite(maxLength) || points.length <= maxLength) return value;
  if (maxLength <= 0) return "";
  if (maxLength === 1) return "…";
  return `${points.slice(0, maxLength - 1).join("")}…`;
}

function codePointLength(value) {
  return Array.from(value).length;
}
