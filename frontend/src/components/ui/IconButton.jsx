import { forwardRef } from "react";
import { Tooltip } from "./Tooltip";

const VARIANTS = new Set(["default", "ghost", "primary", "danger"]);
const SIZES = new Set(["sm", "md", "lg"]);

export const IconButton = forwardRef(function IconButton(
  {
    "aria-label": ariaLabel,
    children,
    className = "",
    size = "md",
    tooltip,
    variant = "default",
    ...props
  },
  ref,
) {
  if (!ariaLabel) {
    throw new Error("IconButton requires an aria-label.");
  }

  const resolvedVariant = VARIANTS.has(variant) ? variant : "default";
  const resolvedSize = SIZES.has(size) ? size : "md";
  const button = (
    <button
      ref={ref}
      aria-label={ariaLabel}
      className={joinClassNames(
        "ui-icon-button",
        `ui-icon-button--${resolvedVariant}`,
        `ui-icon-button--${resolvedSize}`,
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );

  return tooltip ? <Tooltip content={tooltip}>{button}</Tooltip> : button;
});

function joinClassNames(...classNames) {
  return classNames.filter(Boolean).join(" ");
}
