import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { ApiError } from "../api/client";
import { pickTab, withSearchParam } from "../navigation/paths";
import { describeError, type DescribedError } from "./apiErrors";
import { saveProjectMeta } from "./projectMeta";
import { useCreateProject } from "./useCreateProject";
import { useLeaveGuard, type LeaveGuard } from "./useLeaveGuard";
import { useWizardDraft } from "./useWizardDraft";
import { checkDraft, type DraftProblems, type WizardDraft } from "./wizardDraft";

/** The steps of the wizard, in order; the URL holds the current one as `?step=`. */
export const WIZARD_STEPS = ["basics", "template", "classes", "review"] as const;

/** One step of the wizard. */
export type WizardStep = (typeof WIZARD_STEPS)[number];

/**
 * Reads the current step from the URL, falling back to the first one.
 * @param value - The raw `step` value.
 * @returns The step.
 */
export function stepFrom(value: string | null): WizardStep {
  const step = pickTab(value, WIZARD_STEPS);
  return WIZARD_STEPS.find((candidate) => candidate === step) ?? "basics";
}

/**
 * Tells whether a problem blocks leaving a step forwards.
 * @param step - The step being left.
 * @param problems - Problems of the draft.
 * @returns True when the step has a problem.
 */
function stepBlocked(step: WizardStep, problems: DraftProblems): boolean {
  if (step === "basics") {
    return problems.name !== null || problems.description !== null;
  }
  return step === "classes" && problems.classes !== null;
}

/** Everything the wizard screen needs. */
export interface Wizard {
  step: WizardStep;
  draft: WizardDraft;
  restored: boolean;
  problems: DraftProblems;
  /** Whether client problems are shown (after a try to move on). */
  attempted: boolean;
  /** The step is blocked by a problem the person must fix first. */
  blocked: boolean;
  pending: boolean;
  /** Id of the project an earlier try created (its classes still need saving), or null. */
  projectId: string | null;
  failure: DescribedError | null;
  change: (change: Partial<WizardDraft>) => void;
  goTo: (step: WizardStep) => void;
  next: () => void;
  submit: () => void;
  leave: LeaveGuard;
}

/**
 * The state and actions of the new-project wizard: the step from the URL, the draft in local storage, the guard
 * that asks to keep or discard the draft when leaving, and the create call.
 * @returns The wizard.
 */
export function useWizard(): Wizard {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { search } = useLocation();
  const [params] = useSearchParams();
  const step = stepFrom(params.get("step"));
  const { draft, restored, update, discard } = useWizardDraft();
  const { mutation, stage, stageNow } = useCreateProject((id) => update({ projectId: id }));
  const [attempted, setAttempted] = useState(false);
  const { leave, leaving } = useLeaveGuard(draft, discard);
  const problems = checkDraft(draft);
  const goTo = (target: WizardStep): void => void navigate({ search: withSearchParam(search, "step", target) });
  const blocked = problems.name !== null || problems.description !== null || problems.classes !== null;
  const next = (): void => {
    if (stepBlocked(step, problems)) {
      setAttempted(true);
      return;
    }
    goTo(WIZARD_STEPS[Math.min(WIZARD_STEPS.indexOf(step) + 1, WIZARD_STEPS.length - 1)] ?? "review");
  };
  const submit = (): void => {
    if (mutation.isPending) {
      return;
    }
    if (blocked) {
      setAttempted(true);
      goTo(problems.classes !== null && problems.name === null && problems.description === null ? "classes" : "basics");
      return;
    }
    mutation.mutate(
      { draft, existingId: draft.projectId },
      {
        onSuccess: (id) => {
          saveProjectMeta(id, { description: draft.description.trim(), template: draft.template });
          leaving.current = true;
          discard();
          void navigate(`/p/${encodeURIComponent(id)}`);
        },
        onError: (error) => {
          if (error instanceof ApiError && (error.code === "project_not_found" || error.code === "project_archived")) {
            update({ projectId: null });
          }
          const { field } = describeError(error, t, stageNow());
          if (field === "name") {
            goTo("basics");
          } else if (field === "classes") {
            goTo("classes");
          }
        },
      },
    );
  };
  return {
    step,
    draft,
    restored,
    problems,
    attempted,
    blocked,
    pending: mutation.isPending,
    projectId: draft.projectId,
    failure: mutation.error === null ? null : describeError(mutation.error, t, stage),
    change: (change) => {
      mutation.reset();
      update(change);
    },
    goTo,
    next,
    submit,
    leave,
  };
}
