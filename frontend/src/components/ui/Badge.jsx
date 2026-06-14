const VARIANTS = new Set(["neutral", "success", "warning", "danger", "info"]);
const SIZES = new Set(["sm", "md"]);

export function Badge({
  children,
  className = "",
  size = "md",
  variant = "neutral",
  ...props
}) {
  const resolvedVariant = VARIANTS.has(variant) ? variant : "neutral";
  const resolvedSize = SIZES.has(size) ? size : "md";

  return (
    <span
      className={joinClassNames(
        "ui-badge",
        `ui-badge--${resolvedVariant}`,
        `ui-badge--${resolvedSize}`,
        className,
      )}
      {...props}
    >
      {children}
    </span>
  );
}

function joinClassNames(...classNames) {
  return classNames.filter(Boolean).join(" ");
}
