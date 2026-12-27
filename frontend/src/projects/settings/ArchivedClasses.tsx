import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../common/ui/Button";
import type { ProjectClass } from "../projectsApi";

/** Props of {@link ArchivedClasses}. */
export interface ArchivedClassesProps {
  classes: readonly ProjectClass[];
  onRestore: (item: ProjectClass) => void;
}

/**
 * The archived classes, each with Restore; nothing when there are none.
 * @param props - The archived classes and the restore handler.
 * @returns The list, or null.
 */
export function ArchivedClasses({ classes, onRestore }: ArchivedClassesProps): ReactNode {
  const { t } = useTranslation();
  if (classes.length === 0) {
    return null;
  }
  return (
    <div className="settings-archived">
      <h3 className="settings-subtitle">{t("settings.classes.archivedTitle")}</h3>
      <p className="muted">{t("settings.classes.archivedHint")}</p>
      <ul className="settings-classes">
        {classes.map((item) => (
          <li key={item.id} className="settings-class">
            <span className="settings-class__name">{item.name}</span>
            <Button onClick={() => onRestore(item)}>{t("settings.classes.restore")}</Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
