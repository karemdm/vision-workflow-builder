/**
 * Stop of the active pipeline run from the canvas (screen spec §7.4, issue 166): the shared `common/dialogs/StopDialog` with
 * what the stop keeps and what it stops, block by block, by title: finished blocks keep their outputs, running blocks
 * stop, blocks waiting for the blocks before them do not run.
 */
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { StopDialog } from "../common/dialogs/StopDialog";
import type { BlockState } from "../pipeline/blockStates";
import type { ActivePipelineRun, PipelineState } from "../pipeline/pipelineStateApi";
import { runNotice, type RunNames } from "../pipeline/runRefusals";
import type { StopRun } from "../pipeline/useStopRun";

/** Block states of a run that a stop interrupts: the block run has started or waits in a queue or for a person. */
const STOPPING: ReadonlySet<BlockState> = new Set(["queued", "running", "waiting_user"]);

/**
 * What a stop keeps and what it stops, one sentence each: finished blocks keep their outputs; the running blocks stop;
 * the blocks waiting for blocks before them do not run.
 * @param state - The pipeline state.
 * @param name - The shown title of a block, by node id.
 * @param t - The translation function.
 * @returns The sentences.
 */
export function stopLines(state: PipelineState | undefined, name: (id: string) => string, t: TFunction): string[] {
  const active = Object.entries(state?.blocks ?? {}).filter(([, entry]) => entry.active_run_id !== null);
  const stopping = active.filter(([, entry]) => STOPPING.has(entry.state)).map(([id]) => name(id));
  const waiting = active.filter(([, entry]) => entry.state === "waiting_deps").map(([id]) => name(id));
  const lines = [t("canvas.stop.kept")];
  if (stopping.length > 0) {
    lines.push(t("canvas.stop.running", { count: stopping.length, blocks: stopping.join(", ") }));
  }
  if (waiting.length > 0) {
    lines.push(t("canvas.stop.waiting", { count: waiting.length, blocks: waiting.join(", ") }));
  }
  return lines;
}

/** Props of {@link CanvasStopDialog}. */
export interface CanvasStopDialogProps {
  /** The pipeline run to stop. */
  run: ActivePipelineRun;
  /** The pipeline state, for what the stop keeps and stops. */
  state: PipelineState | undefined;
  /** How blocks are named on this canvas. */
  names: RunNames;
  stopper: StopRun;
  onClose: () => void;
}

/**
 * The Stop dialog of the active pipeline run: "Stop the pipeline run started at 14:02?", what is kept, Keep running
 * and Stop run. A refused stop (the run already ended) says why in the dialog.
 * @param props - The run, the state, the block names, the stop action and Close.
 * @returns The dialog.
 */
export function CanvasStopDialog({ run, state, names, stopper, onClose }: CanvasStopDialogProps): ReactNode {
  const { t, i18n } = useTranslation();
  const time = new Intl.DateTimeFormat(i18n.language, { timeStyle: "short" }).format(new Date(run.created_at));
  const close = (): void => {
    stopper.reset();
    onClose();
  };
  return (
    <StopDialog
      title={t("canvas.stop.title", { time })}
      lines={stopLines(state, names.block, t)}
      keepLabel={t("canvas.stop.keep")}
      stopLabel={t("canvas.stop.confirm")}
      onStop={() => stopper.stop(run.id, close)}
      onClose={close}
      busy={stopper.busy}
      failure={stopper.failure === null ? null : runNotice(stopper.failure, names, t).message}
    />
  );
}
