import { useState } from "react";
import type { NodeView } from "../graphModel";
import type { EditAction, GraphEditor } from "../useGraphEditor";
import { fitsModel, mappedIds, matchByName, type ClassSet } from "./classSetEdits";
import type { ModelSummary, ProjectClass } from "./inspectorApi";
import { CLASS_SET_FIELD } from "./issueFields";
import { setClassSet, setParam } from "./paramEdits";
import type { ParamSchema } from "../../graph/inspector/paramSchema";

/**
 * The class set edits of a Detect block (model-picker spec §5.2–§5.4): each one is one undo step on the editor's
 * history, refused (and announced) while read-only or locked.
 */

/** A class set edit: map one model class, match by name, or remove a row past the model's classes. */
export type ClassSetAction = { kind: "mapOne"; modelClass: string } | { kind: "matchAll" } | { kind: "unmapRow"; row: number };

/** The class set controls of a block's fields. */
export interface ClassSetControls {
  /** Writes the class set as one undo step; returns false when refused. */
  commitClassSet: (next: ClassSet, action: ClassSetAction) => boolean;
  /**
   * Chooses a model as one undo step "change Model on {block}": the model id and, when the class set was empty, the
   * class set filled by name. A class set made for another model is kept (decision Q2) and {@link mismatch} turns on.
   */
  chooseModel: (param: ParamSchema, model: ModelSummary, label: string) => boolean;
  /** Whether the last model change kept a class set that does not fit the new model (until the set changes). */
  mismatch: boolean;
}

/** What {@link useClassSetControls} needs. */
export interface ClassSetSource {
  editor: GraphEditor;
  node: NodeView;
  title: string;
  classes: readonly ProjectClass[];
}

/** The class set kept by a model change, to tell when the mismatch note still applies. */
interface KeptSet {
  node: string;
  model: string;
  set: NodeView["classSet"];
}

/**
 * The undo label values of a class set edit.
 * @param action - The edit.
 * @param title - The block title.
 * @returns The history kind and values.
 */
function historyOf(action: ClassSetAction, title: string): Pick<EditAction, "kind" | "values"> {
  if (action.kind === "mapOne") {
    return { kind: "mapOne", values: { modelClass: action.modelClass, block: title } };
  }
  return action.kind === "unmapRow" ? { kind: "unmapRow", values: { row: action.row + 1, block: title } } : { kind: "matchAll", values: { block: title } };
}

/**
 * Builds the class set controls of a block.
 * @param source - The editor, the block, its title and the project's classes.
 * @returns The controls.
 */
export function useClassSetControls({ editor, node, title, classes }: ClassSetSource): ClassSetControls {
  const [kept, setKept] = useState<KeptSet | undefined>(undefined);
  const modelId = typeof node.params.model_id === "string" ? node.params.model_id : "";
  const target = { node: node.id, param: CLASS_SET_FIELD };
  return {
    commitClassSet: (next, action) => editor.update((current) => setClassSet(current, node.id, next), { ...historyOf(action, title), target }),
    chooseModel: (param, model, label) => {
      const current = node.classSet ?? [];
      const empty = mappedIds(current).length === 0;
      const done = editor.update(
        (document) => {
          const withModel = setParam(document, node.id, param.name, model.id, param.default);
          return empty ? setClassSet(withModel, node.id, matchByName(model.class_names, classes)) : withModel;
        },
        { kind: "changeParam", values: { param: label, block: title }, target: { node: node.id, param: param.name } },
      );
      if (done && !empty && !fitsModel(current, model.class_names, classes)) {
        setKept({ node: node.id, model: model.id, set: node.classSet });
      }
      return done;
    },
    mismatch: kept !== undefined && kept.node === node.id && kept.model === modelId && kept.set === node.classSet,
  };
}
