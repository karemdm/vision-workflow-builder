import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ArrowDown, ArrowUp } from "lucide-react";
import { ScrollRegion } from "../../common/ui/ScrollRegion";
import type { ListQuery, ProjectSort, ProjectSummary } from "./listApi";
import { ProjectRow } from "./ProjectRow";
import type { RowActions } from "./ProjectRowMenu";

/** Props of {@link ProjectTable}. */
export interface ProjectTableProps extends RowActions {
  projects: readonly ProjectSummary[];
  query: ListQuery;
  /** True while the rows belong to the previous page. */
  busy: boolean;
  onSort: (sort: ProjectSort) => void;
  now: number;
}

/** Props of {@link SortHeader}. */
interface SortHeaderProps {
  sort: ProjectSort;
  query: ListQuery;
  onSort: (sort: ProjectSort) => void;
  className?: string;
}

/**
 * A column header that sorts the list: a button inside the cell, `aria-sort` on the cell.
 * @param props - The column's sort key, the list state and the handler.
 * @returns The header cell.
 */
function SortHeader({ sort, query, onSort, className }: SortHeaderProps): ReactNode {
  const { t } = useTranslation();
  const active = query.sort === sort;
  const Arrow = query.order === "asc" ? ArrowUp : ArrowDown;
  return (
    <th scope="col" className={className} aria-sort={active ? (query.order === "asc" ? "ascending" : "descending") : "none"}>
      <button type="button" className="project-table__sort" onClick={() => onSort(sort)}>
        {t(`home.col.${sort}`)}
        {active && <Arrow aria-hidden="true" className="project-table__arrow" />}
      </button>
    </th>
  );
}

/**
 * The project list as a table; on a phone the rows become cards. The caption says the sort, for screen readers.
 * @param props - The rows, the list state and the handlers.
 * @returns The table in its scroll region.
 */
export function ProjectTable({ projects, query, busy, onSort, now, ...actions }: ProjectTableProps): ReactNode {
  const { t } = useTranslation();
  const caption = t("home.caption", {
    column: t(`home.col.${query.sort}`),
    direction: t(query.order === "asc" ? "home.ascending" : "home.descending"),
  });
  return (
    <div aria-busy={busy} className="project-table__busy">
      <ScrollRegion label={t("home.listHeading")}>
        <table className="data-table project-table">
          <caption className="data-sr-only">{caption}</caption>
          <thead>
            <tr>
              <SortHeader sort="name" query={query} onSort={onSort} />
              <th scope="col" className="project-row__optional project-row__num">{t("home.col.classes")}</th>
              <th scope="col" className="project-row__optional project-row__num">{t("home.col.items")}</th>
              <th scope="col" className="project-row__tablet-hidden project-row__num">{t("home.col.tasks")}</th>
              <th scope="col" className="project-row__optional project-row__num">{t("home.col.labeled")}</th>
              <th scope="col">{t("home.col.pipeline")}</th>
              <SortHeader sort="updated_at" query={query} onSort={onSort} className="project-row__optional" />
              <th scope="col" className="project-row__tablet-hidden project-row__num">{t("home.col.disk")}</th>
              <th scope="col"><span className="data-sr-only">{t("home.col.actions")}</span></th>
            </tr>
          </thead>
          <tbody>
            {projects.map((project) => (
              <ProjectRow key={project.id} project={project} now={now} {...actions} />
            ))}
          </tbody>
        </table>
      </ScrollRegion>
    </div>
  );
}
