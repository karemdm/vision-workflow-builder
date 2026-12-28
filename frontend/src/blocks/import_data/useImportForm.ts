/**
 * The state of the Import tab's form: the fields as typed, their errors, the step in the URL and the canvas draft they
 * are written to. A field's error goes away when it is edited; a valid form (a draft may still lack its folder) is
 * written to the block's parameters at once, so the canvas shows the same draft.
 */
import { useCallback, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { patchSearch } from "../../common/url/dataParams";
import { pickTab } from "../../navigation/paths";
import type { PipelineVersion } from "../../pipeline/pipelineApi";
import { useBlockDraft, type BlockDraft } from "../../pipeline/blockDraft";
import {
  IMPORT_STEPS,
  fromParams,
  isDraftable,
  stepOf,
  toParams,
  validateForm,
  type FieldErrors,
  type ImportField,
  type ImportForm,
  type ImportStep,
} from "./importForm";

/** What {@link useImportForm} gives. */
export interface ImportFormState {
  form: ImportForm;
  errors: FieldErrors;
  /** Sets one field, clears its error and writes a valid form to the draft. */
  change: <K extends ImportField>(field: K, value: ImportForm[K]) => void;
  /** Shows errors next to their fields (from the server, or a failed check). */
  setErrors: (errors: FieldErrors) => void;
  step: ImportStep;
  /** Link target of a step, keeping the rest of the URL. */
  stepTo: (step: ImportStep) => { search: string };
  /** Moves to the next step when the fields of this one are valid; otherwise shows their errors. */
  goNext: () => void;
  /** Checks every field; on errors shows them on the step of the first one and returns false. */
  checkAll: () => boolean;
  /** Grows after each failed check, to focus the first invalid field. */
  attempt: number;
  draft: BlockDraft;
}

/**
 * Keeps the Import tab's form over the block's parameters in the canvas draft.
 * @param projectId - The project.
 * @param version - The latest saved canvas.
 * @param blockId - The Import block.
 * @returns The form state and its actions.
 */
export function useImportForm(projectId: string, version: PipelineVersion, blockId: string): ImportFormState {
  const draft = useBlockDraft(projectId, version, blockId);
  const { search } = useLocation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [form, setForm] = useState<ImportForm>(() => fromParams(draft.params));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [attempt, setAttempt] = useState(0);
  const step = pickTab(params.get("step"), IMPORT_STEPS) as ImportStep;
  const stepTo = useCallback((target: ImportStep) => ({ search: patchSearch(search, { step: target }) }), [search]);
  const change = <K extends ImportField>(field: K, value: ImportForm[K]): void => {
    const next = { ...form, [field]: value };
    setForm(next);
    setErrors((current) => Object.fromEntries(Object.entries(current).filter(([name]) => name !== field)));
    if (isDraftable(validateForm(next))) {
      draft.setParams(toParams(next, draft.params));
    }
  };
  const fail = (found: FieldErrors): void => {
    setErrors(found);
    setAttempt((count) => count + 1);
  };
  const goNext = (): void => {
    const here = Object.fromEntries(Object.entries(validateForm(form)).filter(([field]) => stepOf(field as ImportField) === step)) as FieldErrors;
    if (Object.keys(here).length > 0) {
      fail(here);
      return;
    }
    setErrors({});
    void navigate(stepTo(IMPORT_STEPS[IMPORT_STEPS.indexOf(step) + 1] ?? "check"));
  };
  const checkAll = (): boolean => {
    const found = validateForm(form);
    const first = Object.keys(found)[0] as ImportField | undefined;
    if (first === undefined) {
      return true;
    }
    void navigate(stepTo(stepOf(first)));
    fail(found);
    return false;
  };
  return { form, errors, change, setErrors, step, stepTo, goNext, checkAll, attempt, draft };
}
