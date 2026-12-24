import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";
import { FolderKanban, Plus } from "lucide-react";
import { Button, ButtonLink } from "../components/Button";
import { EmptyState } from "../components/EmptyState";
import { PageHeader } from "../pages/PageHeader";
import { describeError } from "./apiErrors";
import { ProjectCard } from "./ProjectCard";
import { ProjectDialogs, type ProjectDialogState } from "./ProjectDialogs";
import { ProjectToolbar } from "./ProjectToolbar";
import type { ProjectPage, ProjectQuery } from "./projectsApi";
import { buildProjectSearch, parseProjectQuery } from "./projectsQuery";
import { useFirstPageFallback } from "./useFirstPageFallback";
import { useFocusOnChange } from "./useFocusOnChange";
import { useProjectList } from "./useProjects";

/** Props of {@link Pager}. */
interface PagerProps {
  query: ProjectQuery;
  page: ProjectPage;
}

/**
 * Links between pages: the cursor of each page is in the URL, so Back and refresh restore it.
 * @param props - The list state and the loaded page.
 * @returns The navigation, or null when there is only one page.
 */
function Pager({ query, page }: PagerProps): ReactNode {
  const { t } = useTranslation();
  if (query.cursor === null && page.next_cursor === null) {
    return null;
  }
  return (
    <nav className="pager" aria-label={t("projects.pages")}>
      {query.cursor !== null && (
        <Link className="link" to={{ search: buildProjectSearch({ ...query, cursor: null }) }}>
          {t("projects.firstPage")}
        </Link>
      )}
      {page.next_cursor !== null && (
        <Link className="link" to={{ search: buildProjectSearch({ ...query, cursor: page.next_cursor }) }}>
          {t("projects.nextPage")}
        </Link>
      )}
    </nav>
  );
}

/**
 * The Projects home: the paged list with sort, archived toggle, rename and archive. A cursor that the server rejects,
 * or that leads to an empty page (the last card was archived), sends the person back to the first page.
 * @returns The screen.
 */
export function ProjectsPage(): ReactNode {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const query = parseProjectQuery(params);
  const list = useProjectList(query);
  const [dialog, setDialog] = useState<ProjectDialogState | null>(null);
  const headingRef = useFocusOnChange<HTMLHeadingElement>(query.cursor);
  const page = list.data;
  const { badCursor, notice } = useFirstPageFallback(query, { error: list.error, page, placeholder: list.isPlaceholderData });
  const isEmpty = page !== undefined && page.items.length === 0 && query.cursor === null;
  const change = (next: Partial<ProjectQuery>): void => {
    setParams(new URLSearchParams(buildProjectSearch({ ...query, cursor: null, ...next })), { replace: true });
  };
  const newProject = (
    <ButtonLink variant="primary" icon={Plus} to="/projects/new">
      {t("pages.projects.action")}
    </ButtonLink>
  );
  return (
    <div className="page">
      <PageHeader title={t("pages.projects.title")} purpose={t("pages.projects.purpose")} />
      <ProjectToolbar query={query} onChange={change} />
      {!isEmpty && <div className="page__actions">{newProject}</div>}
      <h2 ref={headingRef} tabIndex={-1} className="visually-hidden">
        {t("projects.listHeading")}
      </h2>
      {list.isPending && <p role="status">{t("projects.loading")}</p>}
      {notice && (
        <p role="status" className="notice">
          {t("projects.cursorReset")}
        </p>
      )}
      {list.isError && !badCursor && (
        <div role="alert" className="notice notice--danger">
          <p>{describeError(list.error, t).message}</p>
          <Button onClick={() => void list.refetch()}>{t("projects.retry")}</Button>
        </div>
      )}
      {isEmpty && (
        <EmptyState
          icon={FolderKanban}
          message={t(query.archived ? "projects.emptyArchived" : "pages.projects.empty")}
          action={newProject}
        />
      )}
      {page !== undefined && page.items.length > 0 && (
        <>
          <p className="muted" role="status">
            {t(page.total_is_estimate ? "projects.totalMore" : "projects.total", { count: page.total })}
          </p>
          <ul className="project-list" aria-busy={list.isPlaceholderData}>
            {page.items.map((project) => (
              <ProjectCard
                key={project.id}
                project={project}
                onRename={(target) => setDialog({ kind: "rename", project: target })}
                onArchive={(target) => setDialog({ kind: "archive", project: target })}
                onUnarchive={(target) => setDialog({ kind: "unarchive", project: target })}
              />
            ))}
          </ul>
        </>
      )}
      {page !== undefined && <Pager query={query} page={page} />}
      <ProjectDialogs state={dialog} onClose={() => setDialog(null)} />
    </div>
  );
}
