import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { PackageOpen } from "lucide-react";
import { Button } from "../../components/Button";
import { formatBytes } from "../../data/formatters";
import { pageHref } from "../../navigation/pages";
import { useProjectId } from "../../navigation/useProjectId";
import { K } from "../nodeText";
import { messageText, useFieldControls } from "./fieldContext";
import { FieldFrame, FieldLabel, describedBy, fieldIds } from "./FieldFrame";
import type { ModelSummary } from "./inspectorApi";
import type { ParamSchema } from "./paramSchema";
import { isChanged, paramValue, type FieldMessage } from "./paramValues";

/** Props of the special widgets (model slot and class lists). */
export interface SpecialFieldProps {
  param: ParamSchema;
  label: string;
  help: string;
  flashing: boolean;
}

/**
 * The line under a chosen model: its class count and import date, and the link to it in Models.
 * @param props - The model and the project.
 * @returns The line.
 */
function ModelSummaryLine({ model, projectId }: { model: ModelSummary; projectId: string }): ReactNode {
  const { t, i18n } = useTranslation();
  const date = new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium" }).format(new Date(model.created_at));
  return (
    <p className="wf-field__help wf-model__summary">
      <span>{t(`${K}.inspector.model.summary`, { count: model.class_names.length, date })}</span>
      <Link className="link" to={pageHref("modelVersion", { pid: projectId, modelId: model.id })}>
        {t(`${K}.inspector.model.openInModels`)}
      </Link>
    </p>
  );
}

/**
 * The Detect model slot (screen spec §6.1.5, decision D5): a plain select of the imported models, sorted by name, so a
 * Detect workflow can be built and saved; issue 103 part 4 replaces it with the full picker. States: loading, no model
 * yet, none chosen, chosen, missing, load error, and read-only (the name as text). Changing the model is one undo
 * step and never changes the class set.
 * @param props - The parameter, label, help and flash.
 * @returns The slot.
 */
export function ModelSlot({ param, label, help, flashing }: SpecialFieldProps): ReactNode {
  const { t, i18n } = useTranslation();
  const controls = useFieldControls();
  const projectId = useProjectId() ?? "";
  const ids = fieldIds(useId());
  const value = paramValue(controls.node.params, param);
  const id = typeof value === "string" ? value : "";
  const { list, failed, retry } = controls.models;
  const chosen = list?.find((model) => model.id === id);
  const missing = id !== "" && list !== undefined && chosen === undefined;
  const message: FieldMessage | undefined = missing ? { key: "missingModel" } : controls.messages.get(param.name);
  const described = describedBy(ids, { help: help !== "", hint: false, error: message !== undefined });
  const frame = { ids, name: param.name, help, flashing, error: message === undefined ? undefined : messageText(message, t) };
  const labelNode = <FieldLabel text={label} changed={isChanged(controls.node.params, param)} />;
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
        {chosen !== undefined && <ModelSummaryLine model={chosen} projectId={projectId} />}
      </FieldFrame>
    );
  }
  if (list === undefined) {
    return (
      <FieldFrame {...frame}>
        <span className="wf-field__label">{labelNode}</span>
        <div className="wf-model__skeleton" aria-busy="true" />
      </FieldFrame>
    );
  }
  if (list.length === 0) {
    return (
      <FieldFrame {...frame}>
        <span className="wf-field__label">{labelNode}</span>
        <div className="wf-model__empty">
          <PackageOpen aria-hidden="true" className="wf-model__icon" />
          <p>{t(`${K}.inspector.model.empty`)}</p>
          <Link className="link" to={pageHref("models", { pid: projectId })}>
            {t(`${K}.inspector.model.openModels`)}
          </Link>
        </div>
      </FieldFrame>
    );
  }
  return (
    <FieldFrame {...frame} label={labelNode}>
      <select
        id={ids.input}
        className="input"
        value={id}
        aria-invalid={message === undefined ? undefined : true}
        aria-describedby={described}
        onChange={(event) => void controls.commit(param, event.target.value, label)}
      >
        {missing ? (
          <option value={id} disabled>
            {t(`${K}.inspector.model.missing`, { id })}
          </option>
        ) : (
          <option value="">{t(`${K}.inspector.model.choose`)}</option>
        )}
        {list.map((model) => (
          <option key={model.id} value={model.id}>
            {t(`${K}.inspector.model.option`, { name: model.name, size: formatBytes(model.size_bytes, i18n.language) })}
          </option>
        ))}
      </select>
      {chosen !== undefined && <ModelSummaryLine model={chosen} projectId={projectId} />}
    </FieldFrame>
  );
}
