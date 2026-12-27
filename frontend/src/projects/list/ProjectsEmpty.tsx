import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Archive, FolderKanban, SearchX } from "lucide-react";
import { Button, ButtonLink } from "../../common/ui/Button";
import { EmptyState } from "../../common/ui/EmptyState";
import { DEFAULT_QUERY } from "./listQuery";
import type { ListQuery } from "./listApi";
import { useProjectList } from "./useProjectList";

/** Props of {@link ProjectsEmpty}. */
export interface ProjectsEmptyProps {
  query: ListQuery;
  onChange: (change: Partial<Omit<ListQuery, "cursor">>) => void;
}

/** The three first steps of a newcomer (home.md section 5.1), as i18n keys. */
const STEPS = ["home.onboarding.one", "home.onboarding.two", "home.onboarding.three"] as const;

/**
 * The first-launch state: the three first steps and one primary action.
 * @returns The block.
 */
function FirstLaunch(): ReactNode {
  const { t } = useTranslation();
  return (
    <section className="project-onboarding" aria-labelledby="project-onboarding-title">
      <FolderKanban aria-hidden="true" className="empty__icon" />
      <h2 id="project-onboarding-title">{t("home.onboarding.title")}</h2>
      <ol className="project-onboarding__steps">
        {STEPS.map((key) => (
          <li key={key}>{t(key)}</li>
        ))}
      </ol>
      <ButtonLink variant="primary" to="/projects/new">
        {t("home.onboarding.create")}
      </ButtonLink>
    </section>
  );
}

/**
 * What the list says when it has no rows: nothing found for a search or a filter, every project archived, or no
 * project yet (first launch). It asks the server whether archived projects exist only when the active list is empty
 * with no search.
 * @param props - The list state and the change handler.
 * @returns The empty state.
 */
export function ProjectsEmpty({ query, onChange }: ProjectsEmptyProps): ReactNode {
  const { t } = useTranslation();
  const plain = query.q === "" && query.state === "active";
  const anyProject = useProjectList({ ...DEFAULT_QUERY, state: "all" }, { enabled: plain });
  if (query.q !== "") {
    return (
      <EmptyState
        icon={SearchX}
        size="inline"
        message={t("home.noMatch", { query: query.q })}
        action={<Button onClick={() => onChange({ q: "" })}>{t("home.clearSearch")}</Button>}
      />
    );
  }
  if (!plain) {
    return (
      <EmptyState
        icon={SearchX}
        size="inline"
        message={t("home.noMatchFilter")}
        action={<Button onClick={() => onChange({ state: "active" })}>{t("home.clearFilter")}</Button>}
      />
    );
  }
  if ((anyProject.data?.items.length ?? 0) > 0) {
    return (
      <EmptyState
        icon={Archive}
        size="inline"
        message={t("home.allArchived")}
        action={<Button onClick={() => onChange({ state: "archived" })}>{t("home.showArchived")}</Button>}
      />
    );
  }
  return anyProject.isPending ? null : <FirstLaunch />;
}
