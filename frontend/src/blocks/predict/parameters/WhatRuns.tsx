/**
 * The What runs field of the Predict Parameters tab (stage-predict §4.1, pipeline §4): the picked model through its
 * implicit graph (Input → the model step of its task → Output, read-only, with **Edit as graph**, which copies it
 * into a new item graph draft in the Prediction steps tab, `editAsGraph.ts`), or a saved item graph version, the latest
 * preselected. A Predict that runs a saved item graph needs no model (10-project-pipeline decision, 13-slice1-contracts §5.2).
 * Edit as graph is not shown on a phone, where Prediction steps is read-only (§4.6).
 */
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Workflow } from "lucide-react";
import { ApiError } from "../../../api/client";
import { Dialog } from "../../../common/ui/Dialog";
import { PHONE_QUERY, useMediaQuery } from "../../../inference-graph/useMediaQuery";
import type { WorkflowVersionSummary } from "../../../inference-graph/workflowApi";
import { predictPaths } from "../../../predict/predictPaths";
import type { ProjectModel } from "../../../projects/settings/settingsApi";
import { useEditAsGraph } from "./editAsGraph";
import { implicitSteps, type GraphChoice } from "./predictParams";
import { VersionField } from "./VersionField";

/** Translation keys of the field. */
const W = "blocks.predict.parameters.what";

/** Props of {@link WhatRuns}. */
export interface WhatRunsProps {
  projectId: string;
  blockId: string;
  graph: GraphChoice;
  /** The picked model, when it is one of the project's. */
  model: ProjectModel | undefined;
  versions: readonly WorkflowVersionSummary[];
  /** The version a run would use, or null. */
  versionNumber: number | null;
  /** Step names of that version; null while it loads. */
  path: readonly string[] | null;
  /** Called with the next choice; choosing the newest version stores "the latest" so it follows later saves. */
  onChange: (graph: GraphChoice) => void;
  disabled: boolean;
}

/** Props of {@link EditAsGraphButton}. */
interface EditAsGraphProps {
  projectId: string;
  blockId: string;
  modelId: string;
  /** The newest item graph version, if any. */
  newest: number | undefined;
  disabled: boolean;
}

/**
 * Edit as graph: copies the implicit graph into a new item graph draft and opens it, after asking when a draft with
 * changes would be replaced (Replace is a danger action: those changes cannot be brought back). A failed load offers
 * Try again; a refusal of the server the tab already words (a `predict_*` code) adds no sentence.
 * Nothing shows on a phone.
 * @param props - The project, the block, the model, the newest version and the disabled state.
 * @returns The button, its question, or why it is unavailable.
 */
function EditAsGraphButton({ projectId, blockId, modelId, newest, disabled }: EditAsGraphProps): ReactNode {
  const { t } = useTranslation();
  const phone = useMediaQuery(PHONE_QUERY);
  const edit = useEditAsGraph(projectId, blockId, phone ? null : modelId, newest);
  if (phone) {
    return null;
  }
  if (edit.error !== null) {
    const worded = edit.error instanceof ApiError && edit.error.code.startsWith("predict_");
    return worded ? null : (
      <p className="data-field__hint">
        {t(`${W}.editAsGraphFailed`)}{" "}
        <button type="button" className="link" disabled={edit.retrying} aria-busy={edit.retrying} onClick={edit.retry}>
          {t(`${W}.editAsGraphRetry`)}
        </button>
      </p>
    );
  }
  return (
    <>
      <button type="button" className="link predict-version__editor" disabled={disabled || edit.pending} aria-busy={edit.pending} onClick={edit.request}>
        <Workflow aria-hidden="true" className="predict-version__icon" />
        {t(`${W}.editAsGraph`)}
      </button>
      <Dialog
        open={edit.asking}
        onClose={edit.cancel}
        title={t(`${W}.replaceTitle`)}
        description={t(`${W}.replaceBody`)}
        primaryAction={{ label: t(`${W}.replace`), variant: "danger", onClick: edit.confirm }}
      />
    </>
  );
}

/**
 * The steps of the implicit graph of the picked model, and Edit as graph.
 * @param props - The project, the block, the model, the versions and the disabled state.
 * @returns The path, the zero-shot note, or nothing without a model.
 */
function ImplicitPath({ projectId, blockId, model, versions, disabled }: Pick<WhatRunsProps, "projectId" | "blockId" | "model" | "versions" | "disabled">): ReactNode {
  const { t } = useTranslation();
  if (model === undefined) {
    return null;
  }
  const steps = implicitSteps(model.task);
  if (steps === null) {
    return <p className="data-field__hint">{t(`${W}.needsGraph`)}</p>;
  }
  return (
    <div className="predict-select__row">
      <ol className="predict-path" aria-label={t(`${W}.implicitLabel`)}>
        {steps.map((type) => (
          <li key={type} className="predict-path__step">
            {t(`workflowEditor.blocks.${type}.name`)}
          </li>
        ))}
      </ol>
      <EditAsGraphButton projectId={projectId} blockId={blockId} modelId={model.id} newest={versions[0]?.number} disabled={disabled} />
    </div>
  );
}

/**
 * The What runs field.
 * @param props - The project, the block, the choice, the model, the versions and the change handler.
 * @returns The field set.
 */
export function WhatRuns({ projectId, blockId, graph, model, versions, versionNumber, path, onChange, disabled }: WhatRunsProps): ReactNode {
  const { t } = useTranslation();
  const name = useId();
  const latest = versions[0]?.number;
  const pickVersion = (number: number): void => onChange({ mode: "version", number: number === latest ? null : number });
  return (
    <fieldset className="data-fieldset predict-params__what">
      <legend>{t(`${W}.label`)}</legend>
      <label className="predict-params__choice">
        <input type="radio" name={name} checked={graph.mode === "implicit"} disabled={disabled} onChange={() => onChange({ mode: "implicit" })} />
        <span>{model === undefined ? t(`${W}.modelNone`) : t(`${W}.model`, { model: model.name })}</span>
      </label>
      {graph.mode === "implicit" && <ImplicitPath projectId={projectId} blockId={blockId} model={model} versions={versions} disabled={disabled} />}
      <label className="predict-params__choice">
        <input type="radio" name={name} checked={graph.mode === "version"} disabled={disabled} onChange={() => onChange({ mode: "version", number: null })} />
        <span>{t(`${W}.graph`)}</span>
      </label>
      {graph.mode === "version" && versions.length > 0 && (
        <VersionField projectId={projectId} blockId={blockId} versions={versions} value={versionNumber} onChange={pickVersion} path={path} disabled={disabled} />
      )}
      {graph.mode === "version" && versions.length === 0 && (
        <p className="data-field__hint">
          <Link className="link" to={predictPaths.editor(projectId, blockId)}>
            {t(`${W}.edit`)}
          </Link>
        </p>
      )}
    </fieldset>
  );
}
