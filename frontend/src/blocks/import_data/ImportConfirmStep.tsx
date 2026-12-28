/**
 * Step 3 of the Import tab, Check (stage-data.md §5.3): today's import preview (counts, estimates, a few samples), the
 * plan line ("21 jobs of up to 50 images." or the jobs added at the end of an existing task), the video frame plan,
 * the prediction-only note, and the Import button that saves the draft and runs the block. Nothing is imported before Import. Moved from
 * `data/ImportConfirmStep.tsx`; the plan line follows CL `ui.tasks.plan.*`
 * (adapted from karemdm/continuous-learning (Apache-2.0)).
 */
import type { ReactNode } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Download } from "lucide-react";
import { ApiError } from "../../api/client";
import { formatBytes, formatDuration } from "../../common/format/formatters";
import { Button, ButtonLink } from "../../common/ui/Button";
import type { ImportPreview, ImportRequest, Task } from "../../data/dataApi";
import { useImportPreview } from "../../data/useData";
import { fieldOfError, stepOf, type ImportStep } from "./importForm";

/** Props of {@link ImportConfirmStep}. */
export interface ImportConfirmStepProps {
  projectId: string;
  request: ImportRequest;
  /** The existing task the items go into, if any. */
  task: Task | undefined;
  /** Whether the images are imported for prediction only (decision 31). */
  predictOnly: boolean;
  /** Link target of a step, keeping the rest of the URL. */
  stepTo: (step: ImportStep) => { search: string };
  /** Reports the field the server refused, so its step shows the error next to it. */
  onFieldError: (error: unknown) => void;
  /** Saves the draft and runs the block. */
  onImport: () => void;
  /** Why Import cannot be used now (a run is active, the project is archived…), if it cannot. */
  blocked?: string;
  busy: boolean;
}

/**
 * Translates an error of the preview into one sentence.
 * @param error - The error.
 * @param t - The translation function.
 * @returns The sentence.
 */
function describeError(error: unknown, t: TFunction): string {
  const code = error instanceof ApiError ? error.code : "generic";
  const known = ["path_unsafe", "validation_error", "project_archived", "project_not_found", "network_error"];
  return t(`import.errors.${known.includes(code) ? code : "generic"}`);
}

/**
 * The plan line: the jobs a new task gets, or the jobs added at the end of an existing task.
 * @param preview - The preview.
 * @param request - The previewed request.
 * @param task - The existing task, if any.
 * @param t - The translation function.
 * @returns The sentence.
 */
export function planText(preview: ImportPreview, request: ImportRequest, task: Task | undefined, t: TFunction): string {
  const jobs = preview.estimated_jobs;
  if (task === undefined) {
    return t("blocks.import.plan", { jobs, count: preview.estimated_items, size: request.job_size });
  }
  return t("blocks.import.planAppend", { jobs, task: task.name, first: task.job_count + 1, last: task.job_count + jobs });
}

/**
 * The facts and estimates of a preview as a description list.
 * @param props - The preview.
 * @returns The list.
 */
function PreviewFacts({ preview }: { preview: ImportPreview }): ReactNode {
  const { t, i18n } = useTranslation();
  const { video } = preview;
  const rows: [string, string][] = [
    [t("import.confirm.kind"), t(`import.confirm.kinds.${preview.kind}`)],
    [t("import.confirm.name"), preview.name],
    [t("import.confirm.files"), t("import.confirm.filesValue", { count: preview.files, unsupported: preview.unsupported })],
  ];
  if (video !== null) {
    rows.push(
      [t("import.confirm.video"), t("import.confirm.videoValue", { width: video.width, height: video.height, fps: video.fps })],
      [t("import.confirm.duration"), formatDuration(video.duration_s)],
      [t("import.confirm.frames"), t("import.confirm.framesValue", { count: video.frame_count })],
    );
  }
  rows.push(
    [t("import.confirm.items"), t("import.confirm.itemsValue", { count: preview.estimated_items })],
    [t("import.confirm.disk"), formatBytes(preview.estimated_bytes, i18n.language)],
  );
  return (
    <dl className="data-facts">
      {rows.map(([label, value]) => (
        <div key={label} className="data-facts__row">
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The plan lines and the samples of a preview.
 * @param props - The preview, the request and the existing task.
 * @returns The lines.
 */
function PreviewPlan({ preview, request, task }: { preview: ImportPreview; request: ImportRequest; task: Task | undefined }): ReactNode {
  const { t, i18n } = useTranslation();
  return (
    <>
      <PreviewFacts preview={preview} />
      <p aria-live="polite">{planText(preview, request, task, t)}</p>
      {preview.video !== null && <p>{t("blocks.import.videoPlan", { videos: 1, frames: preview.estimated_items, size: formatBytes(preview.estimated_bytes, i18n.language) })}</p>}
      {preview.truncated === true && (
        <p className="data-muted" role="note">
          {t("import.confirm.truncated")}
        </p>
      )}
      {preview.samples.length > 0 && (
        <section aria-labelledby="import-samples">
          <h3 id="import-samples" className="data-subtitle">
            {t("import.confirm.samples")}
          </h3>
          <ul className="data-samples">
            {preview.samples.map((sample) => (
              <li key={sample}>
                <code>{sample}</code>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/**
 * Step 3: what the import would do, then Import.
 * @param props - The project, the request, the existing task, the prediction-only flag, the step links and the Import
 *   state.
 * @returns The step.
 */
export function ImportConfirmStep({ projectId, request, task, predictOnly, stepTo, onFieldError, onImport, blocked, busy }: ImportConfirmStepProps): ReactNode {
  const { t } = useTranslation();
  const query = useImportPreview(projectId, request);
  const field = fieldOfError(query.error);
  const fixStep = field === null ? "source" : stepOf(field);
  const preview = query.data;
  return (
    <div className="data-step">
      <h2 className="data-section__title" data-step-heading tabIndex={-1}>
        {t("import.confirm.title")}
      </h2>
      {query.isPending && <p role="status">{t("import.confirm.loading")}</p>}
      {query.isError && (
        <div className="data-alert" role="alert">
          <p>{describeError(query.error, t)}</p>
          {field !== null ? (
            <ButtonLink to={stepTo(fixStep)} onClick={() => onFieldError(query.error)}>
              {t(fixStep === "source" ? "import.confirm.fixSource" : "import.confirm.fixSettings")}
            </ButtonLink>
          ) : (
            <Button onClick={() => void query.refetch()}>{t("data.retry")}</Button>
          )}
        </div>
      )}
      {preview !== undefined && <PreviewPlan preview={preview} request={request} task={task} />}
      {predictOnly && (
        <p className="data-muted" role="note">
          {t("blocks.import.predictOnlyNote")}
        </p>
      )}
      <div className="data-actions">
        <ButtonLink to={stepTo("settings")}>{t("import.back")}</ButtonLink>
        <Button variant="primary" icon={Download} disabled={preview === undefined || busy || blocked !== undefined} aria-describedby={blocked === undefined ? undefined : "import-blocked"} onClick={onImport}>
          {preview === undefined ? t("import.start") : t("blocks.import.start", { count: preview.estimated_items })}
        </Button>
      </div>
      {blocked !== undefined && (
        <p id="import-blocked" className="data-muted">
          {blocked}
        </p>
      )}
    </div>
  );
}
