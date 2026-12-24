import { useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Archive, ArchiveRestore, Pencil } from "lucide-react";
import { Badge } from "../components/Badge";
import { Button } from "../components/Button";
import { readProjectDescription } from "./projectMeta";
import type { Project } from "./projectsApi";

/** Props of {@link ProjectCard}. */
export interface ProjectCardProps {
  project: Project;
  onRename: (project: Project) => void;
  onArchive: (project: Project) => void;
  onUnarchive: (project: Project) => void;
}

/**
 * Formats an ISO time as a date in the interface language.
 * @param iso - The time.
 * @param language - Language code.
 * @returns A short date.
 */
export function formatDate(iso: string, language: string): string {
  return new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(new Date(iso));
}

/**
 * One project of the list: name (a link to open it unless archived), description kept in this browser, dates and
 * the rename and archive actions.
 * @param props - The project and the action handlers.
 * @returns The list item.
 */
export function ProjectCard({ project, onRename, onArchive, onUnarchive }: ProjectCardProps): ReactNode {
  const { t, i18n } = useTranslation();
  const description = useMemo(() => readProjectDescription(project.id), [project.id]);
  return (
    <li className="project-card">
      <div className="project-card__main">
        <h3 className="project-card__name">
          {project.archived ? project.name : <Link to={`/p/${encodeURIComponent(project.id)}`}>{project.name}</Link>}
          {project.archived && <Badge tone="neutral">{t("projects.archivedBadge")}</Badge>}
        </h3>
        {description !== "" && <p className="project-card__description">{description}</p>}
        <p className="project-card__meta">
          {t("projects.updatedOn", { date: formatDate(project.updated_at, i18n.language) })}
          {" · "}
          {t("projects.createdOn", { date: formatDate(project.created_at, i18n.language) })}
        </p>
      </div>
      <div className="project-card__actions">
        {project.archived ? (
          <Button icon={ArchiveRestore} onClick={() => onUnarchive(project)} aria-label={t("projects.unarchiveNamed", { name: project.name })}>
            {t("projects.unarchive")}
          </Button>
        ) : (
          <>
            <Button variant="ghost" icon={Pencil} onClick={() => onRename(project)} aria-label={t("projects.renameNamed", { name: project.name })}>
              {t("projects.rename")}
            </Button>
            <Button variant="ghost" icon={Archive} onClick={() => onArchive(project)} aria-label={t("projects.archiveNamed", { name: project.name })}>
              {t("projects.archive")}
            </Button>
          </>
        )}
      </div>
    </li>
  );
}
