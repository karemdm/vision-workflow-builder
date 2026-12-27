import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useToast } from "../../common/ui/ToastContext";
import type { ClassSpec } from "../projectsApi";
import { AddClassForm } from "./AddClassForm";
import { ArchivedClasses } from "./ArchivedClasses";
import { ClassRow } from "./ClassRow";
import { addSpec, archiveSpec, changeSpec, moveSpec, restoreSpec, splitClasses, toSpecs } from "./classEdit";
import { describeSettingsError } from "./settingsErrors";
import { useClasses, useSaveClasses } from "./useSettings";

/** Props of {@link ClassesSection}. */
export interface ClassesSectionProps {
  projectId: string;
}

/**
 * Section Classes: add, rename, colour, reorder and archive. Every change is saved at once and the toast offers
 * Undo, which saves the list as it was.
 * @param props - The project id.
 * @returns The section body.
 */
export function ClassesSection({ projectId }: ClassesSectionProps): ReactNode {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const classes = useClasses(projectId);
  const save = useSaveClasses(projectId);
  const [error, setError] = useState<string | null>(null);
  const { active, archived } = splitClasses(classes.data ?? []);
  const before = toSpecs(active);
  const apply = (next: ClassSpec[], message: string): void => {
    setError(null);
    save.mutate(next, {
      onSuccess: () => {
        showToast(message, "success", { label: t("settings.undo"), onClick: () => save.mutate(before) });
      },
      onError: (failure) => setError(describeSettingsError(failure, t, "classes")),
    });
  };
  if (classes.isPending) {
    return <p className="muted">{t("settings.loading")}</p>;
  }
  if (classes.isError) {
    return <p role="alert" className="field__error">{describeSettingsError(classes.error, t)}</p>;
  }
  return (
    <div className="settings-form">
      <p className="muted">{t("settings.classes.hint")}</p>
      {error !== null && (
        <p role="alert" className="field__error">
          {error}
        </p>
      )}
      {active.length === 0 && <p className="muted">{t("settings.classes.none")}</p>}
      <ul className="settings-classes">
        {active.map((item, index) => (
          <ClassRow
            key={`${item.id}-${item.name}`}
            item={item}
            index={index}
            count={active.length}
            onRename={(name) => apply(changeSpec(before, item.id, { name }), t("settings.classes.renamed", { name }))}
            onColour={(color) => apply(changeSpec(before, item.id, { color }), t("settings.classes.recoloured", { name: item.name }))}
            onMove={(step) => apply(moveSpec(before, item.id, step), t("settings.classes.moved", { name: item.name }))}
            onArchive={() => apply(archiveSpec(before, item.id), t("settings.classes.archivedToast", { name: item.name }))}
          />
        ))}
      </ul>
      <AddClassForm
        busy={save.isPending}
        onAdd={(name) => apply(addSpec(before, name), t("settings.classes.added", { name }))}
      />
      <ArchivedClasses
        classes={archived}
        onRestore={(item) => apply(restoreSpec(before, item), t("settings.classes.restored", { name: item.name }))}
      />
    </div>
  );
}
