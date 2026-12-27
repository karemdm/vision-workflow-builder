import { useEffect, useRef, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { useToast } from "../../common/ui/ToastContext";
import { describeError } from "../apiErrors";
import type { ProjectSummary } from "./listApi";
import { useRestoreProject } from "../useTrash";

/** How long the Undo toast stays (12 section 2), in milliseconds. */
export const UNDO_MS = 10_000;

/** Which project left the list, and the row that takes the focus. */
interface Pending {
  id: string;
  neighbour: string | null;
}

/**
 * Finds the row of a project in the page, by its id.
 * @param id - Project id.
 * @returns The row, or null.
 */
function rowOf(id: string): HTMLElement | null {
  return Array.from(document.querySelectorAll<HTMLElement>("[data-project-id]")).find((row) => row.dataset.projectId === id) ?? null;
}

/**
 * What follows a move to the trash (home.md sections 5.1 and 6): a toast with Undo, and the focus going to the
 * neighbour row's name link once the row has left the list (else to the search).
 * @param items - The rows on screen.
 * @param searchRef - The search field.
 * @returns The function to call when the server has moved a project.
 */
export function useAfterTrash(
  items: readonly ProjectSummary[] | undefined,
  searchRef: RefObject<HTMLInputElement | null>,
): (project: ProjectSummary) => void {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const restore = useRestoreProject();
  const pending = useRef<Pending | null>(null);
  useEffect(() => {
    const waiting = pending.current;
    if (waiting === null || items === undefined || items.some((item) => item.id === waiting.id)) {
      return;
    }
    const target = waiting.neighbour === null ? null : rowOf(waiting.neighbour)?.querySelector<HTMLElement>("a");
    (target ?? searchRef.current)?.focus();
    pending.current = null;
  }); // After every render: the list may already have refreshed when the move is reported.
  const undo = (project: ProjectSummary): void => {
    restore.mutate(project.id, {
      onSuccess: () => showToast(t("home.restored", { name: project.name }), "success"),
      onError: (error) => showToast(describeError(error, t).message, "danger"),
    });
  };
  return (project) => {
    const list = items ?? [];
    const index = list.findIndex((item) => item.id === project.id);
    pending.current = { id: project.id, neighbour: (list[index + 1] ?? list[index - 1])?.id ?? null };
    showToast(t("home.deleted", { name: project.name }), "success", {
      label: t("home.undo"),
      onClick: () => undo(project),
      durationMs: UNDO_MS,
    });
  };
}
