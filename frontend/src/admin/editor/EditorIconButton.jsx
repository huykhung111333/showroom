import { IconButton } from "../../components/ui/IconButton";

export function EditorIconButton({
  active = false,
  className = "",
  hideUntilHover = false,
  size = "sm",
  tone = "ghost",
  tooltip,
  ...props
}) {
  const accessibleLabel = props["aria-label"] ?? (typeof tooltip === "string" ? tooltip : undefined);
  const classes = [
    "pe-editor-icon-button",
    active ? "is-active" : "",
    tone === "framed" ? "is-framed" : "",
    tone === "danger" ? "is-danger" : "",
    hideUntilHover ? "is-hover-action" : "",
    className,
  ].filter(Boolean).join(" ");

  return (
    <IconButton
      aria-label={accessibleLabel}
      className={classes}
      size={size}
      tooltip={tooltip}
      variant="ghost"
      {...props}
    />
  );
}
