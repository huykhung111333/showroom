// The single admin `<h1>` lives in the shell topbar (AdminApp.jsx); PageHeader
// is the per-page content header beneath it — title is an <h2> so pages never
// introduce a second <h1> (docs/14_ADMIN_CONSOLE_REDESIGN_PLAN.md § Shell).

export function PageHeader({ title, description, actions }) {
  return (
    <div className="admin-page-header">
      <div className="admin-page-header__text">
        {title && <h2 className="admin-page-header__title">{title}</h2>}
        {description && <p className="admin-page-header__description">{description}</p>}
      </div>
      {actions && <div className="admin-page-header__actions">{actions}</div>}
    </div>
  );
}
