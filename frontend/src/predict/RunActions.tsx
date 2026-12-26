import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { RefreshCw, RotateCcw, Trash2, X } from "lucide-react";
import type { Activity } from "../activity/activityApi";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { useToast } from "../components/ToastContext";
import { predictPaths } from "./predictPaths";
import { retryRequest } from "./runDetailText";
import type { RunSummary } from "./runResultsApi";
import { useStartPrediction } from "./usePredict";
import { useRunAction } from "./useRunDetail";

/** Props of {@link RunActions}. */
export interface RunActionsProps {
  projectId: string;
  run: Activity;
  /** Counts of the run, for the numbers of the confirmations; `undefined` until they load. */
  summary: RunSummary | undefined;
}

/** Which confirmation is open. */
type Confirm = "cancel" | "discard" | null;

/**
 * Starts the failed run again on the same task or job and version, then opens the new run.
 * @param props - The project and the failed run.
 * @returns The Retry button, or nothing when the scope cannot be rebuilt (picked items).
 */
function RetryButton({ projectId, run }: { projectId: string; run: Activity }): ReactNode {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const start = useStartPrediction(projectId);
  const request = retryRequest(run);
  if (request === null) {
    return null;
  }
  const retry = (): void =>
    start.mutate(request, {
      onSuccess: (next) => void navigate(predictPaths.run(projectId, next.id)),
      onError: () => showToast(t("predict.errors.generic"), "danger"),
    });
  return (
    <Button icon={RefreshCw} disabled={start.isPending} onClick={retry}>
      {t("predict.detail.retry")}
    </Button>
  );
}

/**
 * The action of the state of a run (screen spec §5.3): Cancel (asks first) while it waits or runs, Resume when it was
 * stopped or interrupted, Discard (asks first) when interrupted, Retry when it failed. Resume says how many images
 * are left.
 * @param props - The project, the run and its counts.
 * @returns The buttons and their confirmations.
 */
export function RunActions({ projectId, run, summary }: RunActionsProps): ReactNode {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const { send, busy } = useRunAction(projectId, run.id);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const finished = summary === undefined ? 0 : summary.done + summary.failed;
  const left = summary === undefined ? 0 : summary.pending + summary.failed;
  const close = (): void => setConfirm(null);
  const act = (type: "cancel" | "resume" | "discard"): void =>
    send({ type, activity: run }, () => {
      close();
      if (type === "resume") {
        showToast(t("predict.resumed", { count: left }), "info");
      }
    });
  const live = run.status === "waiting" || run.status === "running";
  const resumable = run.status === "interrupted" || (run.status === "cancelled" && run.resumable !== "no");
  return (
    <div className="predict-actions">
      {live && (
        <Button icon={X} disabled={busy || run.cancel_requested} onClick={() => setConfirm("cancel")}>
          {t(run.cancel_requested ? "activity.actions.cancelling" : "activity.actions.cancel")}
        </Button>
      )}
      {resumable && (
        <Button variant="primary" icon={RotateCcw} disabled={busy} onClick={() => act("resume")}>
          {t("predict.resume")}
        </Button>
      )}
      {run.status === "interrupted" && (
        <Button variant="danger" icon={Trash2} disabled={busy} onClick={() => setConfirm("discard")}>
          {t("activity.actions.discard")}
        </Button>
      )}
      {run.status === "failed" && <RetryButton projectId={projectId} run={run} />}
      <Dialog
        open={confirm === "cancel" && live}
        onClose={close}
        title={t("predict.cancel.title")}
        description={t("predict.cancel.body", { done: finished, next: finished + 1 })}
        primaryAction={{ label: t("predict.cancel.confirm"), variant: "danger", busy, onClick: () => act("cancel") }}
      />
      <Dialog
        open={confirm === "discard" && run.status === "interrupted"}
        onClose={close}
        title={t("predict.discard.title")}
        description={t("predict.discard.body", { done: finished })}
        primaryAction={{ label: t("predict.discard.confirm"), variant: "danger", busy, onClick: () => act("discard") }}
      />
    </div>
  );
}
