import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import type { Activity } from "../../../activity/activityApi";
import { Button } from "../../../common/ui/Button";
import { Dialog } from "../../../common/ui/Dialog";
import type { RunSummary } from "./runResultsApi";
import { useRunAction } from "./useRunDetail";

/** Props of {@link RunActions}. */
export interface RunActionsProps {
  projectId: string;
  run: Activity;
  /** Counts of the run, for the numbers of the confirmation; `undefined` until they load. */
  summary: RunSummary | undefined;
}

/**
 * The action of a live run on the block screen (screen spec §5.3): Cancel, which asks first and says what is kept.
 * Resume and Discard of a stopped or interrupted activity are slice 2 (13-slice1-contracts §4), and running the block
 * again is the frame's Run block, so a finished run shows no action here.
 * @param props - The project, the run and its counts.
 * @returns The button and its confirmation, or nothing when the run has ended.
 */
export function RunActions({ projectId, run, summary }: RunActionsProps): ReactNode {
  const { t } = useTranslation();
  const { send, busy } = useRunAction(projectId, run.id);
  const [open, setOpen] = useState(false);
  const finished = summary === undefined ? 0 : summary.done + summary.failed;
  const live = run.status === "waiting" || run.status === "running";
  if (!live) {
    return null;
  }
  return (
    <div className="predict-actions">
      <Button icon={X} disabled={busy || run.cancel_requested} onClick={() => setOpen(true)}>
        {t(run.cancel_requested ? "activity.actions.cancelling" : "activity.actions.cancel")}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={t("predict.cancel.title")}
        description={t("predict.cancel.body", { done: finished, next: finished + 1 })}
        primaryAction={{ label: t("predict.cancel.confirm"), variant: "danger", busy, onClick: () => send({ type: "cancel", activity: run }, () => setOpen(false)) }}
      />
    </div>
  );
}
