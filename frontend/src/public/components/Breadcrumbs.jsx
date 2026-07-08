import { ChevronRight } from "lucide-react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";

export function Breadcrumbs({ items }) {
  const { t } = useTranslation("public");
  return (
    <nav className="public-breadcrumbs" aria-label={t("breadcrumbs.ariaLabel")}>
      <ol>
        {items.map((item, index) => {
          const current = index === items.length - 1;
          return (
            <li key={`${item.label}-${index}`}>
              {index > 0 && <ChevronRight aria-hidden="true" />}
              {item.href ? (
                <Link to={item.href}>{item.label}</Link>
              ) : (
                <span aria-current={current ? "page" : undefined}>{item.label}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
