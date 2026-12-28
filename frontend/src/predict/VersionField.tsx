import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Link } from "react-router";
import { ExternalLink } from "lucide-react";
import type { WorkflowVersionSummary } from "../inference-graph/workflowApi";
import { predictPaths } from "./predictPaths";

/** Props of {@link VersionField}. */
export interface VersionFieldProps {
  projectId: string;
  /** Saved versions, newest first. */
  versions: readonly WorkflowVersionSummary[];
  value: number | null;
  onChange: (version: number) => void;
  /** Block names of the chosen version in run order; null while it loads. */
  path: readonly string[] | null;
  disabled: boolean;
}

/**
 * Names a version in its select: number, "latest" for the newest, and the day it was saved.
 * @param version - The version.
 * @param latest - Whether it is the newest one.
 * @param t - The translation function.
 * @param language - The interface language, for the date.
 * @returns The option text.
 */
export function versionLabel(version: WorkflowVersionSummary, latest: boolean, t: TFunction, language: string): string {
  const date = new Date(version.created_at).toLocaleDateString(language, { day: "numeric", month: "short" });
  return t(latest ? "predict.new.versionLatest" : "predict.new.version", { number: version.number, date });
}

/**
 * The "Workflow" field: the saved version to run (the latest preselected, older ones allowed), a link to the editor
 * and the one-line path of its blocks in run order.
 * @param props - The project, the versions, the chosen one, its block path and whether the form is busy.
 * @returns The field.
 */
export function VersionField({ projectId, versions, value, onChange, path, disabled }: VersionFieldProps): ReactNode {
  const { t, i18n } = useTranslation();
  const id = useId();
  const pathId = `${id}-path`;
  return (
    <div className="data-field predict-version">
      <label htmlFor={id}>{t("predict.new.workflow")}</label>
      <div className="predict-select__row">
        <select
          id={id}
          className="select"
          value={value ?? ""}
          disabled={disabled}
          aria-describedby={path === null ? undefined : pathId}
          onChange={(event) => onChange(Number(event.target.value))}
        >
          {versions.map((version, index) => (
            <option key={version.id} value={version.number}>
              {versionLabel(version, index === 0, t, i18n.language)}
            </option>
          ))}
        </select>
        <Link className="link predict-version__editor" to={predictPaths.editor(projectId, value)}>
          {t("predict.new.openEditor")}
          <ExternalLink aria-hidden="true" className="predict-version__icon" />
        </Link>
      </div>
      {path !== null && (
        <ol id={pathId} className="predict-path" aria-label={t("predict.new.pathLabel")}>
          {path.map((name, index) => (
            // Names may repeat (two Detect blocks), so the place in the path is part of the key.
            <li key={`${index}-${name}`} className="predict-path__step">
              {name}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
