import { useId, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { PackageOpen } from "lucide-react";
import { Badge } from "../../common/ui/Badge";
import { Button } from "../../common/ui/Button";
import { projectPageHref } from "../../navigation/projectNav";
import { useProjectId } from "../../navigation/useProjectId";
import { K } from "../nodeText";
import { messageText, useFieldControls } from "./fieldContext";
import { FieldFrame, FieldLabel, describedBy, fieldIds } from "../../graph/inspector/FieldFrame";
import type { ModelSummary } from "./inspectorApi";
import { isEndToEnd, shortHash } from "./modelFacts";
import { modelFacts } from "./ModelOption";
import { ModelPicker } from "./ModelPicker";
import type { ParamSchema } from "../../graph/inspector/paramSchema";
import { isChanged, type FieldMessage } from "../../graph/inspector/paramValues";
import { inspectorKeys } from "./useInspectorData";

/** Props of the special widgets (model slot and class lists). */
export interface SpecialFieldProps {
  param: ParamSchema;
  label: string;
  help: string;
  flashing: boolean;
  /** The parameter (or pseudo-field) that flashes after undo or redo. */
  flash?: string;
}

/**
 * The lines under a chosen model (model-picker spec §4.1): class count, input size and the "NMS in model" badge; the
 * short version hash, the import date and the link to the Models section of Project settings.
 * @param props - The model and the project.
 * @returns The lines.
 */
function ModelSummaryLines({ model, projectId }: { model: ModelSummary; projectId: string }): ReactNode {
  const { t, i18n } = useTranslation();
  const date = new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium" }).format(new Date(model.created_at));
  return (
    <>
      <p className="wf-field__help wf-model__summary">
        <span>{modelFacts(model, t)}</span>
        {isEndToEnd(model) && <Badge>{t(`${K}.inspector.model.headEndToEnd`)}</Badge>}
      </p>
      <p className="wf-field__help wf-model__summary">
        <span>{t(`${K}.inspector.model.version`, { hash: shortHash(model.version), date })}</span>
        <Link className="link" to={projectPageHref(projectId, "settings", "models")}>
          {t(`${K}.inspector.model.openInModels`)}
        </Link>
      </p>
    </>
  );
}

/**
 * The empty state of the slot when no model is imported (screen spec §6.1.5).
 * @param props - The project.
 * @returns The note with Open Models.
 */
function NoModelYet({ projectId }: { projectId: string }): ReactNode {
  const { t } = useTranslation();
  return (
    <div className="wf-model__empty">
      <PackageOpen aria-hidden="true" className="wf-model__icon" />
      <p>{t(`${K}.inspector.model.empty`)}</p>
      <Link className="link" to={projectPageHref(projectId, "settings", "models")}>
        {t(`${K}.inspector.model.openModels`)}
      </Link>
    </div>
  );
}

/**
 * The Detect model slot (model-picker spec §4–§6): the searchable, paged picker, then the chosen model's facts.
 * States: loading (skeleton), no model imported, none chosen, chosen, missing (the id names no model), load error
 * (the id as read-only text with Try again) and read-only or draft lock (the name as read-only text). Choosing a
 * model is one undo step.
 * @param props - The parameter, label, help and flash.
 * @returns The slot.
 */
export function ModelSlot({ param, label, help, flashing }: SpecialFieldProps): ReactNode {
  const { t } = useTranslation();
  const controls = useFieldControls();
  const projectId = useProjectId() ?? "";
  const ids = fieldIds(useId());
  const queryClient = useQueryClient();
  const { id, chosen, missing, loading, failed, anyImported, retry } = controls.model;
  const message: FieldMessage | undefined = missing ? { key: "missingModel" } : controls.messages.get(param.name);
  const described = describedBy(ids, { help: help !== "", hint: false, error: message !== undefined });
  const frame = { ids, name: param.name, help, flashing, error: message === undefined ? undefined : messageText(message, t) };
  const labelNode = <FieldLabel text={label} changed={isChanged(controls.node.params, param)} />;
  // The chosen model is already known: cached, the slot does not fall back to its skeleton (and keeps the focus).
  const choose = (model: ModelSummary): void => {
    queryClient.setQueryData(inspectorKeys.model(model.id), model);
    controls.chooseModel(param, model, label);
  };
  if (controls.frozen || failed) {
    return (
      <FieldFrame {...frame} label={labelNode}>
        <input id={ids.input} className="input" readOnly value={chosen?.name ?? id} aria-describedby={described} onKeyDown={(event) => event.key.length === 1 && controls.refuse()} />
        {failed && (
          <p className="wf-field__help">
            {t(`${K}.inspector.model.loadError`)}{" "}
            <Button variant="ghost" onClick={retry}>
              {t(`${K}.retry`)}
            </Button>
          </p>
        )}
        {chosen !== undefined && <ModelSummaryLines model={chosen} projectId={projectId} />}
      </FieldFrame>
    );
  }
  if (loading || (anyImported === false && id === "")) {
    return (
      <FieldFrame {...frame}>
        <span className="wf-field__label">{labelNode}</span>
        {loading ? <div className="wf-model__skeleton" aria-busy="true" /> : <NoModelYet projectId={projectId} />}
      </FieldFrame>
    );
  }
  return (
    <FieldFrame {...frame} label={labelNode}>
      <ModelPicker buttonId={ids.input} chosen={chosen} missingId={missing ? id : undefined} describedBy={described} onChoose={choose} />
      {chosen !== undefined && <ModelSummaryLines model={chosen} projectId={projectId} />}
    </FieldFrame>
  );
}
