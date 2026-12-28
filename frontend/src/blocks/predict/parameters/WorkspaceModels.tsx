/**
 * "Add a model from this workspace" (13-slice1-contracts §2.6): the workspace's models that this project does not use
 * yet, searched by name on the server and loaded page by page (the model picker's own query), each with Add, which
 * links the model to the project and picks it for the block. A refused link says why.
 */
import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Plus } from "lucide-react";
import { Button } from "../../../common/ui/Button";
import { FormField } from "../../../common/ui/FormField";
import type { ModelSummary } from "../../../inference-graph/inspector/inspectorApi";
import { repeatedNames, shortHash } from "../../../inference-graph/inspector/modelFacts";
import { useModelPages } from "../../../inference-graph/inspector/useInspectorData";
import { useDebounced } from "../../../inference-graph/useDebounced";
import type { ProjectModel } from "../../../projects/settings/settingsApi";
import { describeSettingsError } from "../../../projects/settings/settingsErrors";
import { useLinkModel } from "../../../projects/settings/useSettings";

/** Quiet time after typing before the search is sent. */
export const SEARCH_DELAY_MS = 250;

/** Translation keys of the panel. */
const P = "blocks.predict.parameters.workspace";

/** Props of {@link WorkspaceModels}. */
export interface WorkspaceModelsProps {
  projectId: string;
  /** Ids of the models the project already uses (left out of the list). */
  linked: ReadonlySet<string>;
  /** Called with the model once it is linked to the project. */
  onAdded: (model: ProjectModel) => void;
}

/**
 * The name of a model in the list: with its short hash when another model has the same name.
 * @param model - The model.
 * @param repeated - The names more than one model has.
 * @param t - The translation function.
 * @returns The name.
 */
function nameOf(model: ModelSummary, repeated: ReadonlySet<string>, t: TFunction): string {
  return repeated.has(model.name) ? t(`${P}.withHash`, { name: model.name, hash: shortHash(model.version) }) : model.name;
}

/**
 * The list of workspace models to add.
 * @param props - The project, the linked models and the handler of an added one.
 * @returns The panel.
 */
export function WorkspaceModels({ projectId, linked, onAdded }: WorkspaceModelsProps): ReactNode {
  const { t } = useTranslation();
  const titleId = useId();
  const [query, setQuery] = useState("");
  const search = useDebounced(query, SEARCH_DELAY_MS);
  const pages = useModelPages(search, true);
  const link = useLinkModel(projectId);
  const loaded = pages.data?.pages.flatMap((page) => page.items) ?? [];
  const models = loaded.filter((model) => !linked.has(model.id));
  const repeated = repeatedNames(loaded);
  const add = (model: ModelSummary): void => link.mutate(model.id, { onSuccess: (added) => onAdded(added) });
  return (
    <section className="predict-params__panel" aria-labelledby={titleId}>
      <h3 id={titleId} className="settings-subtitle">
        {t(`${P}.title`)}
      </h3>
      <FormField label={t(`${P}.search`)} type="search" value={query} onValueChange={setQuery} />
      {link.isError && (
        <p role="alert" className="field__error">
          {describeSettingsError(link.error, t)}
        </p>
      )}
      {pages.isError && (
        <div className="data-alert" role="alert">
          <p>{t(`${P}.loadError`)}</p>
          <Button onClick={() => void pages.refetch()}>{t("data.retry")}</Button>
        </div>
      )}
      {pages.isPending && <p className="data-muted" role="status">{t("data.loading")}</p>}
      {pages.isSuccess && models.length === 0 && !pages.hasNextPage && (
        <p className="data-muted">{search.trim() === "" ? t(`${P}.empty`) : t(`${P}.noMatch`, { query: search.trim() })}</p>
      )}
      {models.length > 0 && (
        <ul className="predict-params__models">
          {models.map((model) => (
            <li key={model.id} className="predict-params__model">
              <span className="predict-params__model-name">{nameOf(model, repeated, t)}</span>
              <span className="data-muted">{t(`${P}.classes`, { count: model.class_names.length })}</span>
              <Button icon={Plus} disabled={link.isPending} aria-label={t(`${P}.addLabel`, { name: model.name })} onClick={() => add(model)}>
                {t(`${P}.add`)}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {pages.hasNextPage && (
        <Button disabled={pages.isFetchingNextPage} onClick={() => void pages.fetchNextPage()}>
          {t(`${P}.more`)}
        </Button>
      )}
    </section>
  );
}
