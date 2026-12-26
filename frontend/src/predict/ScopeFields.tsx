import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import type { Job, Task } from "../data/dataApi";
import { Button } from "../components/Button";
import type { FormScopeKind, ScopeChoice } from "./predictForm";

/** The part of an infinite query a paged select reads. */
export interface PagedOptions<T> {
  items: readonly T[];
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => unknown;
}

/** Props of {@link ScopeFields}. */
export interface ScopeFieldsProps {
  scope: ScopeChoice;
  onChange: (scope: ScopeChoice) => void;
  tasks: PagedOptions<Task>;
  jobs: PagedOptions<Job>;
  disabled: boolean;
}

/** Props of {@link PagedSelect}. */
interface PagedSelectProps<T> {
  label: string;
  placeholder: string;
  moreLabel: string;
  value: string;
  options: PagedOptions<T>;
  optionLabel: (option: T) => string;
  optionId: (option: T) => string;
  onChange: (id: string) => void;
  disabled: boolean;
}

/**
 * Names a task in its select: its name and size; a video task counts frames.
 * @param task - The task.
 * @param t - The translation function.
 * @returns The option text.
 */
export function taskOptionLabel(task: Task, t: TFunction): string {
  const key = task.source_kind === "video" ? "predict.new.taskOptionVideo" : "predict.new.taskOption";
  return t(key, { name: task.name, count: task.item_count });
}

/**
 * Names a job in its select: its number (counted from 1, as the stored scope label does) and size.
 * @param job - The job.
 * @param t - The translation function.
 * @returns The option text.
 */
export function jobOptionLabel(job: Job, t: TFunction): string {
  return t("predict.new.jobOption", { number: job.sequence + 1, count: job.item_count });
}

/**
 * A native select over a paged list: the loaded pages are the options, and a button loads the next page.
 * @param props - Label, placeholder, value, the paged options and the change handler.
 * @returns The field.
 */
function PagedSelect<T>(props: PagedSelectProps<T>): ReactNode {
  const { label, placeholder, moreLabel, value, options, optionLabel, optionId, onChange, disabled } = props;
  const id = useId();
  return (
    <div className="data-field predict-select">
      <label htmlFor={id}>{label}</label>
      <div className="predict-select__row">
        <select id={id} className="select" value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
          <option value="">{placeholder}</option>
          {options.items.map((option) => (
            <option key={optionId(option)} value={optionId(option)}>
              {optionLabel(option)}
            </option>
          ))}
        </select>
        {options.hasNextPage && (
          <Button variant="ghost" disabled={options.isFetchingNextPage} onClick={() => void options.fetchNextPage()}>
            {moreLabel}
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * The "Run on" group: a task, a job of a task, or (later) items chosen one by one.
 * @param props - The choice, its change handler, the task and job options and whether the form is busy.
 * @returns The fieldset.
 */
export function ScopeFields({ scope, onChange, tasks, jobs, disabled }: ScopeFieldsProps): ReactNode {
  const { t } = useTranslation();
  const name = useId();
  const setKind = (kind: FormScopeKind) => onChange({ ...scope, kind, jobId: "" });
  return (
    <fieldset className="data-fieldset predict-scope" disabled={disabled}>
      <legend>{t("predict.new.runOn")}</legend>
      <div className="predict-scope__kinds">
        {(["task", "job"] as const).map((kind) => (
          <label key={kind} className="data-check">
            <input type="radio" name={name} checked={scope.kind === kind} onChange={() => setKind(kind)} />
            {t(kind === "task" ? "predict.new.scopeTask" : "predict.new.scopeJob")}
          </label>
        ))}
        <label className="data-check predict-scope__later">
          <input type="radio" name={name} disabled aria-describedby={`${name}-later`} />
          {t("predict.new.scopeItems")}
        </label>
        <p id={`${name}-later`} className="data-field__hint">
          {t("predict.new.scopeItemsLater")}
        </p>
      </div>
      <PagedSelect
        label={t("predict.new.task")}
        placeholder={t("predict.new.chooseTask")}
        moreLabel={t("predict.new.moreTasks")}
        value={scope.taskId}
        options={tasks}
        optionId={(task) => task.id}
        optionLabel={(task) => taskOptionLabel(task, t)}
        onChange={(taskId) => onChange({ ...scope, taskId, jobId: "" })}
        disabled={disabled}
      />
      {scope.kind === "job" && (
        <PagedSelect
          label={t("predict.new.job")}
          placeholder={t("predict.new.chooseJob")}
          moreLabel={t("predict.new.moreJobs")}
          value={scope.jobId}
          options={jobs}
          optionId={(job) => job.id}
          optionLabel={(job) => jobOptionLabel(job, t)}
          onChange={(jobId) => onChange({ ...scope, jobId })}
          disabled={disabled || scope.taskId === ""}
        />
      )}
    </fieldset>
  );
}
