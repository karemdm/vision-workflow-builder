/**
 * The Predict Parameters on a phone (stage-predict.md §4.6): read-only, so the fields show their values without inputs,
 * and **Edit as graph** is not offered (the Prediction steps tab is read-only there too, §4.1). A note says where they
 * can change.
 */
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { matchCount } from "../../../inference-graph/inspector/modelFacts";
import { modelText } from "./ModelField";
import type { PredictParamsState } from "./usePredictParams";
import { implicitSteps } from "./predictParams";
import { versionLabel } from "./VersionField";

/** Translation keys of the tab. */
const K = "blocks.predict.parameters";

/**
 * A path of steps in run order, as the form shows it.
 * @param props - The step names and the list's accessible name.
 * @returns The list.
 */
function StepPath({ steps, label }: { steps: readonly string[]; label: string }): ReactNode {
  return (
    <ol className="predict-path" aria-label={label}>
      {steps.map((name, index) => (
        // Names may repeat (two Detect blocks), so the place in the path is part of the key.
        <li key={`${index}-${name}`} className="predict-path__step">
          {name}
        </li>
      ))}
    </ol>
  );
}

/**
 * What runs, read-only: the picked model with the steps of its implicit graph, or the item graph version with its path.
 * @param props - The tab state.
 * @returns The value.
 */
function WhatRunsValue({ state }: { state: PredictParamsState }): ReactNode {
  const { t, i18n } = useTranslation();
  const { model, values, versions, versionNumber, path } = state;
  if (values.graph.mode === "version") {
    const version = versions.find((entry) => entry.number === versionNumber);
    return (
      <>
        <p>{t(`${K}.what.graph`)}</p>
        {version !== undefined && <p className="data-field__hint">{versionLabel(version, version.number === versions[0]?.number, t, i18n.language)}</p>}
        {path !== null && <StepPath steps={path} label={t(`${K}.what.pathLabel`)} />}
      </>
    );
  }
  const steps = model === undefined ? null : implicitSteps(model.task);
  return (
    <>
      <p>{model === undefined ? t(`${K}.what.modelNone`) : t(`${K}.what.model`, { model: model.name })}</p>
      {model !== undefined && steps === null && <p className="data-field__hint">{t(`${K}.what.needsGraph`)}</p>}
      {steps !== null && <StepPath steps={steps.map((type) => t(`workflowEditor.blocks.${type}.name`))} label={t(`${K}.what.implicitLabel`)} />}
    </>
  );
}

/**
 * The read-only Model and What runs of the block on a phone.
 * @param props - The tab state.
 * @returns The values and the note.
 */
export function ReadOnlyParameters({ state }: { state: PredictParamsState }): ReactNode {
  const { t, i18n } = useTranslation();
  const { model, classes, values } = state;
  const modelValue = model !== undefined ? modelText(model, t, (key) => i18n.exists(key)) : values.modelId === null ? t(`${K}.model.notPicked`) : t(`${K}.model.missing`, { id: values.modelId });
  return (
    <>
      <p className="data-muted" role="note">
        {t(`${K}.phoneNote`)}
      </p>
      <dl className="predict-params__values">
        <div className="predict-params__value">
          <dt>{t(`${K}.model.label`)}</dt>
          <dd>
            <p>{modelValue}</p>
            {model !== undefined && classes !== undefined && (
              <p className="data-field__hint">{t(`${K}.model.matchHint`, { matched: matchCount(model.class_names, classes), total: model.class_names.length })}</p>
            )}
          </dd>
        </div>
        <div className="predict-params__value">
          <dt>{t(`${K}.what.label`)}</dt>
          <dd>
            <WhatRunsValue state={state} />
          </dd>
        </div>
      </dl>
    </>
  );
}
