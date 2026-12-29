/**
 * The Parameters tab of the Predict block (stage-predict §4.1, issue 234; replaces the old New prediction form): the
 * model picker, What runs and the items, written to the canvas draft as they change. **Run block** saves the draft as
 * a canvas version and runs the block through the canvas's run actions, as the Import tab does. The first reason the
 * server would refuse the run is shown before it is pressed, and a refused run says the server's reason. On a phone the
 * parameters are read-only (§4.6): their values without inputs, and Run block.
 */
import { useId, type ReactNode } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Play } from "lucide-react";
import { Button } from "../../../common/ui/Button";
import { PHONE_QUERY, useMediaQuery } from "../../../inference-graph/useMediaQuery";
import type { PipelineBlockType, PipelineVersion } from "../../../pipeline/pipelineApi";
import { runNotice, type RunNames } from "../../../pipeline/runRefusals";
import { usePipelineVersion } from "../../../pipeline/usePipeline";
import { useRunActions, type RunActions } from "../../../pipeline/useRunActions";
import { useProject } from "../../../projects/useProjects";
import type { ResultsProps } from "../../_registry";
import { ModelField } from "./ModelField";
import type { ParamsHint } from "./predictParams";
import { ReadOnlyParameters } from "./ReadOnlyParameters";
import { usePredictParams } from "./usePredictParams";
import { WhatRuns } from "./WhatRuns";
import "./parameters.css";

/** Translation keys of the tab. */
const K = "blocks.predict.parameters";

/** Most items one run takes (server `MAX_ITEMS`, 13-slice1-contracts §5.2). */
export const MAX_RUN_ITEMS = 10_000;

/** The reasons the tab words itself; the others are the server's refusal codes under `canvas.runErrors`. */
const OWN_HINTS: ReadonlySet<ParamsHint> = new Set(["modelMissing", "noVersion"]);

/**
 * The sentence of a reason a run would be refused.
 * @param hint - The reason.
 * @param t - The translation function.
 * @returns The sentence.
 */
export function hintText(hint: ParamsHint, t: TFunction): string {
  return t(OWN_HINTS.has(hint) ? `${K}.hints.${hint}` : `canvas.runErrors.${hint}`);
}

/**
 * How a refused run names things on this tab: the block by its name, a parameter by its field label.
 * @param manifest - The Predict block's catalogue entry.
 * @param t - The translation function.
 * @returns The names.
 */
export function predictRunNames(manifest: PipelineBlockType, t: TFunction): RunNames {
  return {
    block: () => t(manifest.i18n.name),
    port: (name) => name,
    field: (_block, name) => t(`${K}.fields.${name}`, { defaultValue: name }),
  };
}

/** Props of {@link ParametersForm}. */
interface FormProps {
  projectId: string;
  blockId: string;
  manifest: PipelineBlockType;
  version: PipelineVersion;
  actions: RunActions;
  archived: boolean;
}

/**
 * The form of one saved canvas version and Run block.
 * @param props - The project, the block, its catalogue entry, the saved canvas, the run actions and the archived flag.
 * @returns The form.
 */
function ParametersForm({ projectId, blockId, manifest, version, actions, archived }: FormProps): ReactNode {
  const { t } = useTranslation();
  const noticeId = useId();
  const phone = useMediaQuery(PHONE_QUERY);
  const state = usePredictParams(projectId, version, blockId, !archived && !phone);
  const failure = actions.failure === null ? null : runNotice(actions.failure, predictRunNames(manifest, t), t).message;
  return (
    <form className="predict-params" aria-label={t(`${K}.formLabel`)} onSubmit={(event) => event.preventDefault()}>
      {archived && <p className="data-muted" role="note">{t(`${K}.archived`)}</p>}
      {phone ? (
        <ReadOnlyParameters state={state} />
      ) : (
        <>
          <ModelField
            projectId={projectId}
            models={state.models}
            failed={state.modelsFailed}
            onRetry={state.retryModels}
            value={state.values.modelId}
            classes={state.classes}
            onChange={state.setModel}
            disabled={archived}
          />
          <WhatRuns
            projectId={projectId}
            blockId={blockId}
            graph={state.values.graph}
            model={state.model}
            versions={state.versions}
            versionNumber={state.versionNumber}
            path={state.path}
            onChange={state.setGraph}
            disabled={archived}
          />
        </>
      )}
      <p className="data-muted">{t(`${K}.items`, { max: MAX_RUN_ITEMS })}</p>
      {failure !== null && (
        <div className="data-alert" role="alert">
          <p>{failure}</p>
          <Button variant="ghost" onClick={actions.dismiss}>
            {t("common.dismiss")}
          </Button>
        </div>
      )}
      {!archived && (
        <div className="predict-params__actions">
          <Button
            variant="primary"
            icon={Play}
            disabled={state.hint !== null || actions.busy}
            aria-busy={actions.busy}
            aria-describedby={state.hint === null ? undefined : noticeId}
            onClick={() => actions.run({ scope: "block", blockId }, state.draft.canvas)}
          >
            {state.draft.dirty ? t(`${K}.saveAndRun`) : t("canvas.run.block")}
          </Button>
          {state.hint !== null && (
            <p id={noticeId} className="data-field__hint">
              {hintText(state.hint, t)}
            </p>
          )}
        </div>
      )}
      {state.draft.dirty && (
        <p className="data-muted" role="note">
          {t(`${K}.draftNote`)}
        </p>
      )}
    </form>
  );
}

/**
 * The Parameters tab: the form of the latest saved canvas, mounted again when Run block saves a new version. The run
 * actions live here, above the form, so the reason of a refused run outlives that new mount.
 * @param props - The block's catalogue entry, the project and the block.
 * @returns The tab.
 */
export function PredictParameters({ manifest, projectId, blockId }: ResultsProps): ReactNode {
  const { t } = useTranslation();
  const actions = useRunActions(projectId);
  const version = usePipelineVersion(projectId, null).data;
  const archived = useProject(projectId).data?.archived === true;
  if (version === undefined) {
    return <p role="status">{t("data.loading")}</p>;
  }
  return <ParametersForm key={version.number} projectId={projectId} blockId={blockId} manifest={manifest} version={version} actions={actions} archived={archived} />;
}

/**
 * The Parameters view of the Predict block outside its screen: the Parameters tab is its form, so this only says
 * where the form is.
 * @returns The note.
 */
export function PredictParametersNote(): ReactNode {
  const { t } = useTranslation();
  return <p className="data-muted">{t(`${K}.here`)}</p>;
}
