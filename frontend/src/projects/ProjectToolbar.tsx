import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { PROJECT_SORTS, type ProjectQuery, type ProjectSort, type SortOrder } from "./projectsApi";
import { isProjectSort } from "./projectsQuery";

/** Props of {@link ProjectToolbar}. */
export interface ProjectToolbarProps {
  query: ProjectQuery;
  onChange: (change: Partial<ProjectQuery>) => void;
}

/**
 * Sort key, sort direction and "show archived" of the Projects list; each change goes to the URL.
 * @param props - The list state and the change handler.
 * @returns The toolbar.
 */
export function ProjectToolbar({ query, onChange }: ProjectToolbarProps): ReactNode {
  const { t } = useTranslation();
  const id = useId();
  const sorts: readonly ProjectSort[] = PROJECT_SORTS;
  const orders: readonly SortOrder[] = ["asc", "desc"];
  return (
    <div className="toolbar" role="group" aria-label={t("projects.toolbar")}>
      <div className="toolbar__item">
        <label htmlFor={`${id}-sort`}>{t("projects.sortBy")}</label>
        <select
          id={`${id}-sort`}
          className="toolbar__select"
          value={query.sort}
          onChange={(event) => {
            if (isProjectSort(event.target.value)) {
              onChange({ sort: event.target.value });
            }
          }}
        >
          {sorts.map((sort) => (
            <option key={sort} value={sort}>
              {t(`projects.sorts.${sort}`)}
            </option>
          ))}
        </select>
      </div>
      <div className="toolbar__item">
        <label htmlFor={`${id}-order`}>{t("projects.order")}</label>
        <select
          id={`${id}-order`}
          className="toolbar__select"
          value={query.order}
          onChange={(event) => onChange({ order: event.target.value === "asc" ? "asc" : "desc" })}
        >
          {orders.map((order) => (
            <option key={order} value={order}>
              {t(`projects.orders.${order}`)}
            </option>
          ))}
        </select>
      </div>
      <label className="toolbar__item toolbar__check">
        <input type="checkbox" checked={query.archived} onChange={(event) => onChange({ archived: event.target.checked })} />
        {t("projects.showArchived")}
      </label>
    </div>
  );
}
