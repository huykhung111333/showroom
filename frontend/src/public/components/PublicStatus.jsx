export function PublicStatus({ children, error = false }) {
  return (
    <div className={`public-status${error ? " public-status-error" : ""}`} role={error ? "alert" : "status"}>
      {children}
    </div>
  );
}
