import { useEffect, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

/** Props of {@link PageHeader}. */
export interface PageHeaderProps {
  title: string;
  /** One sentence saying what the screen is for. */
  purpose: string;
}

/**
 * The heading of a screen: title and purpose; it also sets the document title.
 * @param props - Title and purpose.
 * @returns The header.
 */
export function PageHeader({ title, purpose }: PageHeaderProps): ReactNode {
  const { t } = useTranslation();
  const appName = t("app.name");
  useEffect(() => {
    document.title = `${title} · ${appName}`;
  }, [title, appName]);
  return (
    <div className="page-header">
      <h1 className="page-header__title" tabIndex={-1}>{title}</h1>
      <p className="page-header__purpose">{purpose}</p>
    </div>
  );
}
