import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { CircleAlert, Play } from "lucide-react";
import { Button } from "../components/Button";
import { dataPaths } from "../data/dataPaths";
import { describeStartError, type BlockReason, type ErrorLink } from "./predictForm";
import { predictPaths } from "./predictPaths";
import { ScopeFields } from "./ScopeFields";
import { usePredictionForm, type PredictionForm } from "./usePredictionForm";
import { VersionField } from "./VersionField";

/** Where each reason sends the person, if anywhere. */
const REASON_LINKS: Readonly<Record<BlockReason, "editor" | "import" | null>> = {
  archived: null,
  noVersion: "editor",
  noItems: "import",
  noOutput: "editor",
  noScope: null,
};

/** Props of {@link Notice}. */
interface NoticeProps {
  id: string;
  message: string;
  link: { to: string; label: string } | null;
  /** True for an error after Predict was pressed (announced at once). */
  alert: boolean;
}

/**
 * One line under the button: why Predict is disabled, or why the server refused it, with the link that helps.
 * @param props - The id, the message, the link and whether it is an alert.
 * @returns The line.
 */
function Notice({ id, message, link, alert }: NoticeProps): ReactNode {
  return (
    <p id={id} className={alert ? "data-field__error predict-notice" : "data-field__hint predict-notice"} role={alert ? "alert" : undefined}>
      {alert && <CircleAlert aria-hidden="true" className="data-field__error-icon" />}
      <span>{message}</span>
      {link !== null && (
        <Link className="link" to={link.to}>
          {link.label}
        </Link>
      )}
    </p>
  );
}

/**
 * Builds the link of a notice.
 * @param link - Where it goes.
 * @param projectId - The project.
 * @param version - The chosen version, for the editor link.
 * @param label - The translated labels of each target.
 * @returns The link, or null.
 */
function linkOf(
  link: ErrorLink | "import",
  projectId: string,
  version: number | null,
  label: Readonly<Record<"editor" | "models" | "import", string>>,
): NoticeProps["link"] {
  switch (link) {
    case "editor":
      return { to: predictPaths.editor(projectId, version), label: label.editor };
    case "models":
      return { to: predictPaths.models(projectId), label: label.models };
    case "import":
      return { to: dataPaths.import(projectId), label: label.import };
    default:
      return null;
  }
}

/**
 * The fields of the form once the tasks and versions are loaded.
 * @param props - The project and the form state.
 * @returns The fields.
 */
function FormFields({ projectId, form }: { projectId: string; form: PredictionForm }): ReactNode {
  const { t } = useTranslation();
  const busy = form.starting;
  return (
    <>
      <ScopeFields scope={form.scope} onChange={form.setScope} tasks={form.tasks} jobs={form.jobs} disabled={busy} />
      {form.versions.length > 0 && (
        <VersionField
          projectId={projectId}
          versions={form.versions}
          value={form.version}
          onChange={form.setVersion}
          path={form.path}
          disabled={busy}
        />
      )}
      {form.itemCount !== null && (
        <p className="data-muted">{t("predict.new.summary", { count: form.itemCount, queue: t("predict.queue.cpu") })}</p>
      )}
    </>
  );
}

/**
 * The "New prediction" card: what to run on, which saved workflow version, and Predict. Predict stays disabled with
 * the reason under it (archived project, no saved version, no data, no Output block, nothing chosen); a refused start
 * keeps the form as it was and says why.
 * @param props - The project.
 * @returns The form.
 */
export function NewPredictionForm({ projectId }: { projectId: string }): ReactNode {
  const { t } = useTranslation();
  const form = usePredictionForm(projectId);
  const titleId = useId();
  const noticeId = useId();
  const labels = { editor: t("predict.new.openEditor"), models: t("predict.new.openModels"), import: t("predict.new.import") };
  const error = form.startError === null ? null : describeStartError(form.startError);
  const notice =
    error !== null
      ? { message: t(`predict.${error.key}`), link: linkOf(error.link, projectId, form.version, labels), alert: true }
      : form.reason !== null && !form.loading
        ? { message: t(`predict.new.${form.reason}`), link: linkOf(REASON_LINKS[form.reason], projectId, form.version, labels), alert: false }
        : null;
  return (
    <section className="predict-card" aria-labelledby={titleId}>
      <h2 id={titleId} className="data-section__title">
        {t("predict.new.title")}
      </h2>
      {form.loading && !form.loadFailed && (
        <p role="status" className="data-muted">
          {t("predict.loading")}
        </p>
      )}
      {form.loadFailed && (
        <div className="data-alert" role="alert">
          <p>{t("predict.new.loadError")}</p>
          <Button onClick={form.retry}>{t("data.retry")}</Button>
        </div>
      )}
      {!form.loading && !form.loadFailed && <FormFields projectId={projectId} form={form} />}
      <div className="predict-card__actions">
        <Button
          variant="primary"
          icon={Play}
          disabled={form.loading || form.reason !== null || form.starting}
          aria-busy={form.starting}
          aria-describedby={notice === null ? undefined : noticeId}
          onClick={form.submit}
        >
          {t("predict.new.predict")}
        </Button>
        {notice !== null && <Notice id={noticeId} {...notice} />}
      </div>
    </section>
  );
}
