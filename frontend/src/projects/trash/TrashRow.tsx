import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { RotateCcw, Trash2 } from "lucide-react";
import { formatBytes } from "../../common/format/formatters";
import { Badge } from "../../common/ui/Badge";
import { Button } from "../../common/ui/Button";
import type { TrashedProject } from "../trashApi";

/** Props of {@link TrashRow}. */
export interface TrashRowProps {
  project: TrashedProject;
  /** True while this project is being restored: Restore cannot be sent twice. */
  restoring: boolean;
  onRestore: (project: TrashedProject) => void;
  onDelete: (project: TrashedProject) => void;
}

/**
 * One project of the Trash: name, when it was moved and the size a delete for good frees, with Restore and Delete
 * for good. Each button names its project for screen readers.
 * @param props - The project and the handlers.
 * @returns The list item.
 */
export function TrashRow({ project, restoring, onRestore, onDelete }: TrashRowProps): ReactNode {
  const { t, i18n } = useTranslation();
  const deleted = new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium", timeStyle: "short" }).format(new Date(project.deleted_at));
  return (
    <li className="trash-row" data-project-id={project.id}>
      <div className="trash-row__info">
        <p className="trash-row__name">
          {project.name}
          {project.archived && <Badge tone="neutral">{t("home.archivedBadge")}</Badge>}
        </p>
        {project.description !== null && project.description !== "" && <p className="trash-row__description">{project.description}</p>}
        <p className="trash-row__meta">{t("trash.row.meta", { date: deleted, size: formatBytes(project.bytes, i18n.language) })}</p>
      </div>
      <div className="trash-row__actions">
        <Button
          icon={RotateCcw}
          aria-label={t("trash.row.restoreLabel", { name: project.name })}
          aria-disabled={restoring ? true : undefined}
          onClick={() => !restoring && onRestore(project)}
        >
          {t("trash.row.restore")}
        </Button>
        <Button variant="danger" icon={Trash2} aria-label={t("trash.row.deleteLabel", { name: project.name })} onClick={() => onDelete(project)}>
          {t("trash.row.delete")}
        </Button>
      </div>
    </li>
  );
}
