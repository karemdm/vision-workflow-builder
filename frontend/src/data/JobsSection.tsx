import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { Badge, type BadgeTone } from "../common/ui/Badge";
import { Button, ButtonLink } from "../common/ui/Button";
import { ScrollRegion } from "../common/ui/ScrollRegion";
import { CursorPager, isStaleCursor } from "../common/ui/CursorPager";
import { JOB_STAGES, JOB_STATES, type Job, type JobFilters, type JobState } from "./dataApi";
import { ITEMS_CURSOR, JOBS_CURSOR, JOB_PARAM, patchSearch } from "../common/url/dataParams";
import { filtersPatch, hasJobFilters, readJobFilters } from "./jobFilters";
import { useJobsPage } from "./useData";

/** Badge tone of each job state; the badge text says the state, so colour is never the only cue. */
export const JOB_STATE_TONES: Readonly<Record<JobState, BadgeTone>> = {
  new: "neutral",
  in_progress: "info",
  completed: "success",
  rejected: "danger",
};

/** Props of {@link JobFilterForm}. */
interface JobFilterFormProps {
  filters: JobFilters;
}

/**
 * The filters of the job list; submitting writes them to the URL, so refresh and Back restore them.
 * @param props - The filters now in the URL.
 * @returns The form.
 */
function JobFilterForm({ filters }: JobFilterFormProps): ReactNode {
  const { t } = useTranslation();
  const { search } = useLocation();
  const navigate = useNavigate();
  return (
    <form
      className="data-filters"
      // The key remounts the uncontrolled fields when the URL changes (Back, Clear), so they show the URL.
      key={JSON.stringify(filters)}
      aria-label={t("data.jobs.filters.label")}
      onSubmit={(event) => {
        event.preventDefault();
        void navigate({ search: patchSearch(search, filtersPatch(new FormData(event.currentTarget))) });
      }}
    >
      <label className="data-field">
        <span>{t("data.jobs.filters.stage")}</span>
        <select className="select" name="stage" defaultValue={filters.stage ?? ""}>
          <option value="">{t("data.jobs.filters.any")}</option>
          {JOB_STAGES.map((stage) => (
            <option key={stage} value={stage}>
              {t(`data.jobs.stages.${stage}`)}
            </option>
          ))}
        </select>
      </label>
      <label className="data-field">
        <span>{t("data.jobs.filters.state")}</span>
        <select className="select" name="state" defaultValue={filters.state ?? ""}>
          <option value="">{t("data.jobs.filters.any")}</option>
          {JOB_STATES.map((state) => (
            <option key={state} value={state}>
              {t(`data.jobs.states.${state}`)}
            </option>
          ))}
        </select>
      </label>
      <label className="data-field">
        <span>{t("data.jobs.filters.assignee")}</span>
        <input className="input" name="assignee" type="text" defaultValue={filters.assignee ?? ""} />
      </label>
      <label className="data-check">
        <input type="checkbox" name="unassigned" value="1" defaultChecked={filters.unassigned === true} />
        <span>{t("data.jobs.filters.unassigned")}</span>
      </label>
      <Button type="submit" variant="primary">
        {t("data.jobs.filters.apply")}
      </Button>
      {hasJobFilters(filters) && (
        <ButtonLink
          to={{ search: patchSearch(search, { stage: null, state: null, assignee: null, unassigned: null, [JOBS_CURSOR]: null }) }}
        >
          {t("data.jobs.filters.clear")}
        </ButtonLink>
      )}
    </form>
  );
}

/**
 * One row of the job table.
 * @param props - The job.
 * @returns The row.
 */
function JobRow({ job }: { job: Job }): ReactNode {
  const { t } = useTranslation();
  const { search } = useLocation();
  const last = job.start_position + job.item_count;
  return (
    <tr>
      <th scope="row">{t("data.jobs.sequence", { sequence: job.sequence })}</th>
      <td className="data-table__number">{t("data.jobs.range", { first: job.start_position + 1, last, count: job.item_count })}</td>
      <td>{t(`data.jobs.stages.${job.stage}`)}</td>
      <td>
        <Badge tone={JOB_STATE_TONES[job.state]}>{t(`data.jobs.states.${job.state}`)}</Badge>
      </td>
      <td>{job.assignee ?? t("data.jobs.unassigned")}</td>
      <td>
        <ButtonLink
          variant="ghost"
          to={{ search: patchSearch(search, { [JOB_PARAM]: job.id, [ITEMS_CURSOR]: null }) }}
          aria-label={t("data.jobs.viewItemsOf", { sequence: job.sequence })}
        >
          {t("data.jobs.viewItems")}
        </ButtonLink>
      </td>
    </tr>
  );
}

/** Props of {@link JobsSection}. */
export interface JobsSectionProps {
  taskId: string;
}

/**
 * The annotation jobs of a task: stage, state and assignee, with filters and the job cursor in the URL.
 * @param props - The task.
 * @returns The section.
 */
export function JobsSection({ taskId }: JobsSectionProps): ReactNode {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const filters = readJobFilters(params);
  const cursor = params.get(JOBS_CURSOR);
  const query = useJobsPage(taskId, filters, cursor);
  const page = query.data;
  const busy = query.isPending || query.isPlaceholderData;
  return (
    <section className="data-section" aria-labelledby="task-jobs-title" aria-busy={busy}>
      <h2 id="task-jobs-title" className="data-section__title">
        {t("data.jobs.title")}
      </h2>
      <JobFilterForm filters={filters} />
      {query.isPending && (
        <p role="status" className="data-muted">
          {t("data.loading")}
        </p>
      )}
      {query.isError && !isStaleCursor(cursor, query) && (
        <div className="data-alert" role="alert">
          <p>{t("data.jobs.loadError")}</p>
          <Button onClick={() => void query.refetch()}>{t("data.retry")}</Button>
        </div>
      )}
      {page !== undefined && page.items.length === 0 && (
        <p className="data-muted">{t(hasJobFilters(filters) ? "data.jobs.emptyFiltered" : "data.jobs.empty")}</p>
      )}
      {page !== undefined && page.items.length > 0 && (
        <ScrollRegion label={t("data.jobs.caption")}>
          <table className="data-table">
            <caption className="data-sr-only">{t("data.jobs.caption")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("data.jobs.columns.job")}</th>
                <th scope="col">{t("data.jobs.columns.items")}</th>
                <th scope="col">{t("data.jobs.columns.stage")}</th>
                <th scope="col">{t("data.jobs.columns.state")}</th>
                <th scope="col">{t("data.jobs.columns.assignee")}</th>
                <th scope="col">
                  <span className="data-sr-only">{t("data.jobs.columns.actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {page.items.map((job) => (
                <JobRow key={job.id} job={job} />
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
      <CursorPager label={t("data.jobs.pager")} param={JOBS_CURSOR} cursor={cursor} query={query} />
    </section>
  );
}
