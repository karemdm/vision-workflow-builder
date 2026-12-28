import { K } from "../nodeText";
import type { WorkflowIssue } from "./inspectorApi";
import type { Translator } from "./paramForm";
import type { FieldMessage } from "../../graph/inspector/paramValues";

/**
 * Places the server's issues of one block on the inspector's fields (screen spec §6.1.7, decision D3): by the
 * structured `params.param` and `params.rule` of block rules and invalid params, and by code for the class and model
 * checks; anything else goes to the block issue list at the top of the Params tab.
 */

/** The pseudo-field of a Detect block's class set (`node.class_set`). */
export const CLASS_SET_FIELD = "class_set";

/** Message of each stable block rule key, and the field it lands on when the issue names none. */
const RULES: Readonly<Record<string, { key: string; field: string }>> = {
  classes_required: { key: "classesRequired", field: "classes" },
  model_required: { key: "noModel", field: "model_id" },
  model_not_found: { key: "missingModel", field: "model_id" },
  class_set_too_long: { key: "classSetTooLong", field: CLASS_SET_FIELD },
  model_task_mismatch: { key: "wrongTask", field: "model_id" },
  class_not_in_set: { key: "notInSet", field: "classes" },
  prompts_required: { key: "promptsRequired", field: "prompts" },
  prompt_empty: { key: "promptEmpty", field: "prompts" },
  prompt_repeated: { key: "promptRepeated", field: "prompts" },
  prompt_not_in_model: { key: "promptNotInModel", field: "prompts" },
  min_le_max: { key: "minAboveMax", field: "" },
};

/** Message and field of the codes that carry no parameter path. */
const CODES: Readonly<Record<string, { key: string; field: string }>> = {
  workflow_empty_class_set: { key: "emptyClassSet", field: CLASS_SET_FIELD },
  workflow_class_not_in_upstream: { key: "notUpstream", field: "classes" },
  workflow_missing_model_version: { key: "noModel", field: "model_id" },
};

/** The issues of a block, split by where they show. */
export interface PlacedIssues {
  /** The message under each field (by parameter, or by pair group). */
  fields: Map<string, FieldMessage>;
  /** The issues no field shows. */
  block: WorkflowIssue[];
}

/**
 * Reads the class id an engine message quotes (`class 'car' cannot reach …`).
 * @param message - The English message.
 * @returns The quoted id, or an empty text.
 */
export function quotedClass(message: string): string {
  return /'([^']*)'/.exec(message)?.[1] ?? "";
}

/**
 * Finds the field and message of one issue.
 * @param issue - The issue.
 * @param fieldOf - Maps a parameter name to the field that shows it (a pair group for paired bounds), or undefined.
 * @param className - Shows a class id as its name.
 * @returns The field and message, or undefined when no field shows it.
 */
function placeOne(issue: WorkflowIssue, fieldOf: (name: string) => string | undefined, className: (id: string) => string): [string, FieldMessage] | undefined {
  const param = typeof issue.params?.param === "string" ? issue.params.param.split(".")[0] ?? "" : "";
  const rule = typeof issue.params?.rule === "string" ? RULES[issue.params.rule] : undefined;
  const byCode = CODES[issue.code];
  const field = fieldOf(param || rule?.field || byCode?.field || "");
  if (field === undefined) {
    return undefined;
  }
  if (rule !== undefined) {
    return [field, { key: rule.key }];
  }
  if (byCode !== undefined) {
    return [field, { key: byCode.key, values: { class: className(quotedClass(issue.message)) } }];
  }
  return issue.code === "workflow_invalid_params" ? [field, { key: "invalid" }] : undefined;
}

/**
 * Splits the issues of one block between its fields and the block issue list. The first message of a field wins.
 * @param issues - Every issue of the last check.
 * @param nodeId - The block.
 * @param fieldOf - Maps a parameter name to the field that shows it, or undefined when the form has no such field.
 * @param className - Shows a class id as its name.
 * @returns The placed issues.
 */
export function placeIssues(
  issues: readonly WorkflowIssue[],
  nodeId: string,
  fieldOf: (name: string) => string | undefined,
  className: (id: string) => string,
): PlacedIssues {
  const fields = new Map<string, FieldMessage>();
  const block: WorkflowIssue[] = [];
  for (const issue of issues.filter((candidate) => candidate.node_id === nodeId)) {
    const placed = placeOne(issue, fieldOf, className);
    if (placed === undefined) {
      block.push(issue);
    } else if (!fields.has(placed[0])) {
      fields.set(...placed);
    }
  }
  return { fields, block };
}

/**
 * Words the rule of a `workflow_block_rule` issue by its stable `params.rule` key, never by the engine's English text.
 * @param issue - The issue.
 * @param i18n - The translator.
 * @returns The translated rule message.
 */
function ruleDetail(issue: WorkflowIssue, i18n: Translator): string {
  const rule = typeof issue.params?.rule === "string" ? RULES[issue.params.rule] : undefined;
  return i18n.t(rule === undefined ? `${K}.inspector.ruleFallback` : `${K}.inspector.errors.${rule.key}`);
}

/**
 * Words an issue of the block list (screen spec §7.4) by its `code` (and `params.rule` for block rules). A code the
 * interface does not know yet says the block has a problem and names the code; the engine's English text is never shown.
 * @param issue - The issue.
 * @param block - The block title.
 * @param i18n - The translator.
 * @returns The text.
 */
export function issueText(issue: WorkflowIssue, block: string, i18n: Translator): string {
  const key = `${K}.issues.${issue.code}`;
  const values = { block, port: issue.port ?? "", detail: ruleDetail(issue, i18n), code: issue.code };
  return i18n.exists(key) ? i18n.t(key, values) : i18n.t(`${K}.inspector.issueFallback`, values);
}
