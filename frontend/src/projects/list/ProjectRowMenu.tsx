import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { Archive, ArchiveRestore, ExternalLink, Pencil, Trash2 } from "lucide-react";
import { fillPath } from "../../navigation/paths";
import { EditorMoreMenu, type MoreAction } from "../../inference-graph/EditorMoreMenu";
import type { ProjectSummary } from "./listApi";

/** Route of a project's canvas. */
export const CANVAS_PATH = "/p/:pid/canvas";

/** What a row menu can ask the page to do. */
export interface RowActions {
  onRename: (project: ProjectSummary) => void;
  onArchive: (project: ProjectSummary) => void;
  onUnarchive: (project: ProjectSummary) => void;
  onTrash: (project: ProjectSummary) => void;
}

/** Props of {@link ProjectRowMenu}. */
export interface ProjectRowMenuProps extends RowActions {
  project: ProjectSummary;
}

/**
 * The actions of one project row (home.md section 4.1): Open, Rename, Archive or Unarchive, and Move to trash last,
 * in the danger colour. The button is named after the project.
 * @param props - The project and the handlers.
 * @returns The menu.
 */
export function ProjectRowMenu({ project, onRename, onArchive, onUnarchive, onTrash }: ProjectRowMenuProps): ReactNode {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const actions: MoreAction[] = [
    { id: "open", label: t("home.menu.open"), icon: ExternalLink, onSelect: () => void navigate(fillPath(CANVAS_PATH, { pid: project.id })) },
    { id: "rename", label: t("home.menu.rename"), icon: Pencil, onSelect: () => onRename(project), disabled: project.archived },
    project.archived
      ? { id: "unarchive", label: t("home.menu.unarchive"), icon: ArchiveRestore, onSelect: () => onUnarchive(project) }
      : { id: "archive", label: t("home.menu.archive"), icon: Archive, onSelect: () => onArchive(project) },
    { id: "trash", label: t("home.menu.trash"), icon: Trash2, onSelect: () => onTrash(project), danger: true },
  ];
  return <EditorMoreMenu actions={actions} label={t("home.actions", { name: project.name })} inToolbar={false} />;
}
