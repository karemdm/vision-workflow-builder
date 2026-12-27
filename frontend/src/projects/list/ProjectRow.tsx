import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { formatBytes } from "../../common/format/formatters";
import { Badge } from "../../common/ui/Badge";
import { fillPath } from "../../navigation/paths";
import { formatShare, formatUpdated } from "./listFormat";
import type { ProjectSummary } from "./listApi";
import { PipelineStateChip } from "./PipelineStateChip";
import { CANVAS_PATH, ProjectRowMenu, type RowActions } from "./ProjectRowMenu";

/** Props of {@link ProjectRow}. */
export interface ProjectRowProps extends RowActions {
  project: ProjectSummary;
  /** The current time in milliseconds, for the relative "updated" text. */
  now: number;
}

/**
 * One project as a table row (a card on a phone): the name is the link to the canvas, then counts, the pipeline
 * state word, the last change, the disk use and the actions menu.
 * @param props - The project, the current time and the handlers.
 * @returns The row.
 */
export function ProjectRow({ project, now, ...actions }: ProjectRowProps): ReactNode {
  const { t, i18n } = useTranslation();
  const number = new Intl.NumberFormat(i18n.language);
  const updated = formatUpdated(project.updated_at, now, i18n.language);
  const { counts } = project;
  return (
    <tr className="project-row" data-project-id={project.id}>
      <th scope="row" className="project-row__name">
        <Link className="project-row__link" to={fillPath(CANVAS_PATH, { pid: project.id })}>
          {project.name}
        </Link>
        {project.archived && <Badge tone="neutral">{t("home.archivedBadge")}</Badge>}
        {project.description !== null && project.description !== "" && <p className="project-row__description">{project.description}</p>}
        <p className="project-row__summary">
          {t("home.summary", { items: counts.items, tasks: counts.tasks })}
        </p>
      </th>
      <td className="project-row__num project-row__optional">{number.format(counts.classes)}</td>
      <td className="project-row__num project-row__optional">{number.format(counts.items)}</td>
      <td className="project-row__num project-row__tablet-hidden">{number.format(counts.tasks)}</td>
      <td className="project-row__num project-row__optional">
        {project.labeled_share === null ? t("home.labeledNone") : formatShare(project.labeled_share, i18n.language)}
      </td>
      <td className="project-row__pipeline">
        <PipelineStateChip word={project.pipeline_state} running={project.running_blocks} />
      </td>
      <td className="project-row__optional" title={updated.full}>
        {updated.text}
      </td>
      <td className="project-row__num project-row__tablet-hidden">{formatBytes(project.bytes, i18n.language)}</td>
      <td className="project-row__actions">
        <ProjectRowMenu project={project} {...actions} />
      </td>
    </tr>
  );
}
