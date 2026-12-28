/**
 * The Images tab of the project-wide Data page (stage-data.md §5.2, slice 1): the images of the project one task at a
 * time, in the shared task picker and cursor-paged item grid. The picker offers the newest tasks (one request, not the
 * whole list, so a project of 100,000 images stays fast); a task chosen from the Tasks tab (`?task=`) that is older
 * is added to it. A list of every item of the project needs a project-wide items route, which slice 1 does not have.
 */
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { Images } from "lucide-react";
import { Button } from "../common/ui/Button";
import { EmptyState } from "../common/ui/EmptyState";
import { TASK_PARAM } from "../common/url/dataParams";
import { useProjectId } from "../navigation/useProjectId";
import { PageHeader } from "../pages/PageHeader";
import type { Task } from "./dataApi";
import { DataImportButton } from "./DataImportButton";
import { DataTabs } from "./DataTabs";
import { TaskImages } from "./TaskImages";
import { TASK_CHOICES, useTask, useTaskChoices } from "./useData";

/**
 * The tasks the picker offers: the newest ones, with the task of the URL first when it is older than them.
 * @param newest - The newest tasks of the project.
 * @param wanted - The task of the URL, when it was read and belongs to the project.
 * @returns The tasks, without repeats.
 */
export function pickerTasks(newest: readonly Task[], wanted: Task | undefined): readonly Task[] {
  return wanted === undefined || newest.some((task) => task.id === wanted.id) ? newest : [wanted, ...newest];
}

/**
 * The newest tasks and the task of the URL, merged for the picker.
 * @param projectId - The project.
 * @returns The task query and the tasks to offer.
 */
function usePickerTasks(projectId: string) {
  const [params] = useSearchParams();
  const wantedId = params.get(TASK_PARAM) ?? "";
  const choices = useTaskChoices(projectId);
  const newest = choices.data?.items ?? [];
  const known = choices.data === undefined || newest.some((task) => task.id === wantedId);
  const wanted = useTask(wantedId, wantedId !== "" && !known).data;
  const own = wanted !== undefined && wanted.project_id === projectId ? wanted : undefined;
  return { choices, tasks: pickerTasks(newest, own) };
}

/**
 * The Images tab of the Data page.
 * @returns The screen.
 */
export function ImagesPage(): ReactNode {
  const { t } = useTranslation();
  const projectId = useProjectId() ?? "";
  const { choices, tasks } = usePickerTasks(projectId);
  const isEmpty = choices.data !== undefined && tasks.length === 0;
  const capped = choices.data?.next_cursor !== null && choices.data?.next_cursor !== undefined;
  return (
    <div className="page">
      <PageHeader title={t("pages.dataItems.title")} purpose={t("data.page.imagesPurpose")} />
      <DataTabs projectId={projectId} current="images" />
      {!isEmpty && (
        <div className="data-toolbar">
          <DataImportButton projectId={projectId} />
        </div>
      )}
      {choices.isPending && (
        <p role="status" className="data-muted">
          {t("data.loading")}
        </p>
      )}
      {choices.isError && (
        <div className="data-alert" role="alert">
          <p>{t("data.tasks.loadError")}</p>
          <Button onClick={() => void choices.refetch()}>{t("data.retry")}</Button>
        </div>
      )}
      {isEmpty && <EmptyState icon={Images} message={t("data.page.imagesEmpty")} action={<DataImportButton projectId={projectId} />} />}
      {capped && <p className="data-muted">{t("data.page.newestTasks", { count: TASK_CHOICES })}</p>}
      <TaskImages tasks={tasks} />
    </div>
  );
}
