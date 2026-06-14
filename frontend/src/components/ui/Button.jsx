import { forwardRef } from "react";

const VARIANTS = new Set(["primary", "secondary", "ghost", "danger"]);
const SIZES = new Set(["sm", "md", "lg"]);

export const Button = forwardRef(function Button(
  {
    className = "",
    size = "md",
    variant = "secondary",
    ...props
  },
  ref,
) {
  const resolvedVariant = VARIANTS.has(variant) ? variant : "secondary";
  const resolvedSize = SIZES.has(size) ? size : "md";

  return (
    <button
      ref={ref}
      className={joinClassNames(
        "ui-button",
        `ui-button--${resolvedVariant}`,
        `ui-button--${resolvedSize}`,
        className,
      )}
      {...props}
    />
  );
});

function joinClassNames(...classNames) {
  return classNames.filter(Boolean).join(" ");
}
