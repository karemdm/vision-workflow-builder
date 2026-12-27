import type { ReactNode } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { ApiError } from "../api/client";
import { Button, ButtonLink } from "../common/ui/Button";
import type { ImportPreview, ImportRequest } from "./dataApi";
import { formatBytes, formatDuration } from "../common/format/formatters";
import { fieldOfError, stepOf } from "./importForm";
import { useImportPreview } from "./useData";

/** Props of {@link ImportConfirmStep}. */
export interface ImportConfirmStepProps {
  projectId: string;
  request: ImportRequest;
  /** Error of the last attempt to start the import. */
  startError: unknown;
  starting: boolean;
  onStart: () => void;
  /** Link target of a step, keeping the rest of the URL. */
  stepTo: (step: "source" | "settings" | "confirm") => { search: string };
  /** Reports the field the server refused, so its step shows the error next to it. */
  onFieldError: (error: unknown) => void;
  /** Link to the progress of an import this screen already started and that has not finished, if any. */
  runningTo?: { search: string } | null;
}

/**
 * Translates an API error into one sentence for the user.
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
    [t("import.confirm.jobs"), t("import.confirm.jobsValue", { count: preview.estimated_jobs })],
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
 * Step 3: what the import would do (counts, estimates, a few samples), then the button that starts it. Nothing is
 * written until the person confirms.
 * @param props - The project, the request, the start state and handlers.
 * @returns The step.
 */
export function ImportConfirmStep({
  projectId,
  request,
  startError,
  starting,
  onStart,
  stepTo,
  onFieldError,
  runningTo = null,
}: ImportConfirmStepProps): ReactNode {
  const { t } = useTranslation();
  const query = useImportPreview(projectId, request);
  const error: unknown = query.error ?? startError;
  const field = fieldOfError(error);
  const fixStep = field === null ? "source" : stepOf(field);
  const preview = query.data;
  return (
    <div className="data-step">
      <h2 className="data-section__title" data-step-heading tabIndex={-1}>
        {t("import.confirm.title")}
      </h2>
      {query.isPending && <p role="status">{t("import.confirm.loading")}</p>}
      {error !== null && error !== undefined && (
        <div className="data-alert" role="alert">
          <p>{describeError(error, t)}</p>
          {field !== null && (
            <ButtonLink to={stepTo(fixStep)} onClick={() => onFieldError(error)}>
              {t(fixStep === "source" ? "import.confirm.fixSource" : "import.confirm.fixSettings")}
            </ButtonLink>
          )}
          {query.isError && field === null && <Button onClick={() => void query.refetch()}>{t("data.retry")}</Button>}
        </div>
      )}
      {preview !== undefined && (
        <>
          <PreviewFacts preview={preview} />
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
      )}
      <div className="data-actions">
        <ButtonLink to={stepTo("settings")}>{t("import.back")}</ButtonLink>
        {runningTo === null ? (
          <Button variant="primary" disabled={preview === undefined || starting} onClick={onStart}>
            {t("import.start")}
          </Button>
        ) : (
          <>
            <span role="status">{t("import.confirm.running")}</span>
            <ButtonLink variant="primary" to={runningTo}>
              {t("import.confirm.viewProgress")}
            </ButtonLink>
          </>
        )}
      </div>
    </div>
  );
}
