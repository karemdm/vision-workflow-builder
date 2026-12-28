/**
 * The item graph version a Predict block runs (stage-predict §4.1, #65 Q7): the latest preselected, older ones
 * allowed, a link to that version in the block's Prediction steps tab and the one-line path of its steps in run order.
 * Moved from the old New prediction form (`predict/VersionField.tsx`).
 */
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Link } from "react-router";
import { Pencil } from "lucide-react";
import type { WorkflowVersionSummary } from "../../../inference-graph/workflowApi";
import { predictPaths } from "../../../predict/predictPaths";

/** Translation keys of the field. */
const W = "blocks.predict.parameters.what";

/** Props of {@link VersionField}. */
export interface VersionFieldProps {
  projectId: string;
  /** The Predict block, whose Prediction steps tab the link opens. */
  blockId: string;
  /** Saved versions, newest first. */
  versions: readonly WorkflowVersionSummary[];
  value: number | null;
  onChange: (version: number) => void;
  /** Step names of the chosen version in run order; null while it loads. */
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
  return t(latest ? `${W}.versionLatest` : `${W}.version`, { number: version.number, date });
}

/**
 * The version select, the Edit graph link and the path of the chosen version.
 * @param props - The project, the block, the versions, the chosen one, its path and whether the form is busy.
 * @returns The field.
 */
export function VersionField({ projectId, blockId, versions, value, onChange, path, disabled }: VersionFieldProps): ReactNode {
  const { t, i18n } = useTranslation();
  const id = useId();
  const pathId = `${id}-path`;
  return (
    <div className="data-field predict-version">
      <label htmlFor={id}>{t(`${W}.versionLabel`)}</label>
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
        <Link className="link predict-version__editor" to={predictPaths.editor(projectId, blockId, value)}>
          <Pencil aria-hidden="true" className="predict-version__icon" />
          {t(`${W}.edit`)}
        </Link>
      </div>
      {path !== null && (
        <ol id={pathId} className="predict-path" aria-label={t(`${W}.pathLabel`)}>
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
