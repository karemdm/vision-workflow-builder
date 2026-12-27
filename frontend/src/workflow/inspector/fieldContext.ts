import { createContext, useContext } from "react";
import type { TFunction } from "i18next";
import type { GraphView, NodeView } from "../graphModel";
import type { ClassSetControls } from "./classSetControls";
import { K } from "../nodeText";
import type { GraphEditor } from "../useGraphEditor";
import type { ProjectClass } from "./inspectorApi";
import { resetParams, setParam } from "./paramEdits";
import type { ParamSchema } from "../../graph/inspector/paramSchema";
import type { FieldMessage } from "../../graph/inspector/paramValues";
import type { ModelState } from "./useInspectorData";

/** What every field of the open block needs: its values, how to commit, and the messages placed on it. */
export interface FieldControls extends ClassSetControls {
  node: NodeView;
  graph: GraphView;
  /** The block title (its name, or the block type's name). */
  title: string;
  /** Whether edits are refused (read-only or the draft lock): fields show their values read-only. */
  frozen: boolean;
  /** Whether edits wait for the restore banner (the Params tab then says so). */
  locked: boolean;
  /**
   * Writes one parameter as one undo step "change {param} on {block}" (part of the last step when the merge key is
   * the same); returns false when refused.
   */
  commit: (param: ParamSchema, value: unknown, label: string, merge?: string) => boolean;
  /** Removes stored parameters ("reset {param} on {block}"), one undo step. */
  reset: (names: readonly string[], label: string) => void;
  /** Announces why an edit attempt on a read-only field does nothing. */
  refuse: () => void;
  /** Says something in the editor's polite live region. */
  announce: (message: string) => void;
  /** The messages of the last server check, by field (parameter or pair group). */
  messages: ReadonlyMap<string, FieldMessage>;
  /** Moves the focus to the block on the canvas (the second Esc of a field). */
  leave: () => void;
  /** Undoes the last step (Ctrl/⌘+Z in a field that holds its committed value). */
  undo: () => void;
  /** The project's classes (empty until loaded). */
  classes: readonly ProjectClass[];
  /** Whether the project's classes are loading or could not be loaded, and how to load them again. */
  classesLoad: { loading: boolean; failed: boolean; retry: () => void };
  /** The chosen model, when the block has a model slot. */
  model: ModelState;
  /** Opens the Ports tab on a port (Show port). */
  showPort: (port: string) => void;
}

/** The fields' controls, given by the Params tab. */
export const FieldContext = createContext<FieldControls | null>(null);

/**
 * Reads the fields' controls.
 * @returns The controls.
 * @throws Error outside the Params tab.
 */
export function useFieldControls(): FieldControls {
  const controls = useContext(FieldContext);
  if (controls === null) {
    throw new Error("useFieldControls must be used inside the Params tab");
  }
  return controls;
}

/** What {@link editingControls} needs. */
export interface EditingSource {
  editor: GraphEditor;
  node: NodeView;
  title: string;
}

/**
 * Builds the commit, reset and refuse functions of a block's fields on the editor's undo history.
 * @param source - The editor, the block and its title.
 * @returns The functions.
 */
export function editingControls({ editor, node, title }: EditingSource): Pick<FieldControls, "commit" | "reset" | "refuse"> {
  return {
    commit: (param, value, label, merge) =>
      editor.update((current) => setParam(current, node.id, param.name, value, param.default), {
        kind: "changeParam",
        values: { param: label, block: title },
        target: { node: node.id, param: param.name },
        merge,
      }),
    reset: (names, label) => {
      editor.update((current) => resetParams(current, node.id, names), {
        kind: "resetParam",
        values: { param: label, block: title },
        target: { node: node.id, param: names[0] },
      });
    },
    // A change that changes nothing passes the editor's guard: it announces read-only or the lock, and records nothing.
    refuse: () => {
      editor.update((current) => current, { kind: "changeParam", values: { param: "", block: title } });
    },
  };
}

/**
 * Words a field message.
 * @param message - The message.
 * @param t - The translation function.
 * @returns The text.
 */
export function messageText(message: FieldMessage, t: TFunction): string {
  return t(`${K}.inspector.errors.${message.key}`, message.values ?? {});
}
