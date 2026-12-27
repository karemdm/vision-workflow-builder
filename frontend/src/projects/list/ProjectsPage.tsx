import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { Plus } from "lucide-react";
import { Button, ButtonLink } from "../../common/ui/Button";
import { CursorPager } from "../../common/ui/CursorPager";
import { PageHeader } from "../../pages/PageHeader";
import { describeError } from "../apiErrors";
import { ProjectDialogs, type ProjectDialogState } from "../ProjectDialogs";
import { useFocusOnChange } from "../useFocusOnChange";
import type { ListQuery, ProjectSort, ProjectSummary } from "./listApi";
import { LIST_CURSOR, changeListSearch, parseListQuery } from "./listQuery";
import { ProjectListToolbar } from "./ProjectListToolbar";
import { ProjectTable } from "./ProjectTable";
import { ProjectsEmpty } from "./ProjectsEmpty";
import { TrashProjectDialog } from "../TrashProjectDialog";
import { TrashLink } from "./TrashLink";
import { useAfterTrash } from "./useAfterTrash";
import { useProjectList } from "./useProjectList";

/**
 * Focuses the search field when "/" is pressed outside a field (home.md section 7).
 * @param searchRef - The search field.
 * @returns Nothing.
 */
function useSlashToSearch(searchRef: RefObject<HTMLInputElement | null>): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target;
      const inField = target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
      if (event.key === "/" && !inField && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [searchRef]);
}

/**
 * The result count that a screen reader hears after a search settles.
 * @param query - The list state.
 * @param shown - Rows on this page.
 * @param total - Rows in the list.
 * @param estimate - Whether the total is a lower bound.
 * @param t - The translation function.
 * @returns The sentence.
 */
function countText(query: ListQuery, shown: number, total: number, estimate: boolean, t: TFunction): string {
  if (estimate) {
    return t("home.countMore", { count: total });
  }
  const filtered = query.q !== "" || query.state !== "active";
  return filtered ? t("home.countFound", { shown, count: total }) : t("home.count", { count: total });
}

/**
 * The Projects home (screen spec docs/design/screens/home.md): a table of projects with search, state filter and
 * sort in the URL, the pipeline state word of each, keyset paging, and Rename, Archive and Move to trash from the
 * row menu. A phone shows cards.
 * @returns The screen.
 */
export function ProjectsPage(): ReactNode {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const { search } = useLocation();
  const navigate = useNavigate();
  const query = parseListQuery(params);
  const list = useProjectList(query);
  const searchRef = useRef<HTMLInputElement>(null);
  const [dialog, setDialog] = useState<ProjectDialogState | null>(null);
  const [trashing, setTrashing] = useState<ProjectSummary | null>(null);
  const [now] = useState(() => Date.now());
  const headingRef = useFocusOnChange<HTMLHeadingElement>(query.cursor);
  const afterTrash = useAfterTrash(list.data?.items, searchRef);
  useSlashToSearch(searchRef);
  const change = (next: Partial<Omit<ListQuery, "cursor">>): void => {
    void navigate({ search: changeListSearch(search, next) }, { replace: true });
  };
  const sortBy = (sort: ProjectSort): void => {
    const first = sort === "name" ? "asc" : "desc";
    change({ sort, order: query.sort !== sort ? first : query.order === "asc" ? "desc" : "asc" });
  };
  const page = list.data;
  const rows = page?.items ?? [];
  return (
    <div className="page">
      <PageHeader title={t("pages.projects.title")} purpose={t("pages.projects.purpose")} />
      <div className="page__actions">
        <TrashLink />
        <ButtonLink variant="primary" icon={Plus} to="/projects/new">
          {t("home.new")}
        </ButtonLink>
      </div>
      <ProjectListToolbar query={query} onChange={change} searchRef={searchRef} disabled={list.isPending} />
      <h2 ref={headingRef} tabIndex={-1} className="visually-hidden">
        {t("home.listHeading")}
      </h2>
      {list.isPending && <p role="status">{t("common.loading")}</p>}
      {list.isError && (
        <div role="alert" className="notice notice--danger">
          <p>{describeError(list.error, t).message}</p>
          <Button onClick={() => void list.refetch()}>{t("common.retry")}</Button>
        </div>
      )}
      {page !== undefined && rows.length > 0 && (
        <>
          <p className="muted" role="status">
            {countText(query, rows.length, page.total, page.total_is_estimate, t)}
          </p>
          <ProjectTable
            projects={rows}
            query={query}
            busy={list.isPlaceholderData}
            onSort={sortBy}
            now={now}
            onRename={(project) => setDialog({ kind: "rename", project })}
            onArchive={(project) => setDialog({ kind: "archive", project })}
            onUnarchive={(project) => setDialog({ kind: "unarchive", project })}
            onTrash={setTrashing}
          />
        </>
      )}
      {page !== undefined && rows.length === 0 && query.cursor === null && <ProjectsEmpty query={query} onChange={change} />}
      <CursorPager label={t("home.pages")} param={LIST_CURSOR} cursor={query.cursor} query={list} />
      <ProjectDialogs state={dialog} onClose={() => setDialog(null)} />
      {trashing !== null && <TrashProjectDialog project={trashing} onClose={() => setTrashing(null)} onMoved={afterTrash} />}
    </div>
  );
}
