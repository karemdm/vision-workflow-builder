import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { useToast } from "../../common/ui/ToastContext";
import { describeError, type DescribedError } from "../apiErrors";
import { createProject } from "../projectsApi";
import { useLeaveGuard, type LeaveGuard } from "../useLeaveGuard";
import { projectKeys } from "../useProjects";
import { checkDraft, type DraftProblems, type NewProjectDraft } from "./newProjectDraft";
import { useNewProjectDraft } from "./useNewProjectDraft";

/** Everything the New project page needs. */
export interface NewProject {
  draft: NewProjectDraft;
  restored: boolean;
  problems: DraftProblems;
  /** Whether client problems are shown (after a try to create). */
  attempted: boolean;
  pending: boolean;
  /** The server's answer to the last try, or null. */
  failure: DescribedError | null;
  change: (change: Partial<NewProjectDraft>) => void;
  submit: () => void;
  leave: LeaveGuard;
}

/**
 * The state and actions of the New project page: the draft in local storage, the guard that asks to keep or discard
 * it when leaving, and the create call; on success the empty canvas of the new project opens.
 * @returns The page state.
 */
export function useNewProject(): NewProject {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const { draft, restored, update, discard } = useNewProjectDraft();
  const [attempted, setAttempted] = useState(false);
  const { leave, leaving } = useLeaveGuard(draft, discard);
  const problems = checkDraft(draft);
  const mutation = useMutation({
    mutationFn: (value: NewProjectDraft) => createProject(value.name.trim(), value.description.trim()),
    onSettled: () => queryClient.invalidateQueries({ queryKey: projectKeys.all }),
  });
  const submit = (): void => {
    if (mutation.isPending) {
      return;
    }
    if (problems.name !== null || problems.description !== null) {
      setAttempted(true);
      return;
    }
    mutation.mutate(draft, {
      onSuccess: (created) => {
        leaving.current = true;
        discard();
        showToast(t("newProject.created", { name: created.name }), "success");
        void navigate(`/p/${encodeURIComponent(created.id)}/canvas`);
      },
    });
  };
  return {
    draft,
    restored,
    problems,
    attempted,
    pending: mutation.isPending,
    failure: mutation.error === null ? null : describeError(mutation.error, t),
    change: (change) => {
      mutation.reset();
      update(change);
    },
    submit,
    leave,
  };
}
