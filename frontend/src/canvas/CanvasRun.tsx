/**
 * The canvas's run controls (screen spec §4.1, §7.4 and §8.2): the shared `pipeline/RunMenu` fed with the canvas
 * editor, its local draft and the selected block; the run shortcuts; and the refusals in the canvas's words (block
 * titles, port and parameter names). Run saves unsaved changes first (`pipeline/useRunActions.ts`); Run pipeline and
 * Run from here then show the plan preview (`pipeline/PlanPreviewDialog`). Stop… opens the Stop dialog of the active
 * pipeline run (`CanvasStop.tsx`).
 */
import { useState, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import type { TFunction } from "i18next";
import { useToast } from "../common/ui/ToastContext";
import { PlanPreviewDialog } from "../pipeline/PlanPreviewDialog";
import { RunMenu } from "../pipeline/RunMenu";
import { runNotice, type RunFix, type RunNames } from "../pipeline/runRefusals";
import { usePipelineState } from "../pipeline/usePipeline";
import type { RunActions, RunCanvas, RunPreview, RunTarget } from "../pipeline/useRunActions";
import { useStopRun } from "../pipeline/useStopRun";
import { blockHref } from "../stage/blockPaths";
import type { CanvasGraph } from "./canvasGraph";
import { paramName } from "./canvasIssues";
import { CanvasStopDialog } from "./CanvasStop";
import { graphTitle, portName } from "./canvasText";
import type { CanvasDraft } from "./useCanvasDraft";
import type { CanvasEditing } from "./useCanvasEditor";

/** Props of {@link CanvasRun}. */
export interface CanvasRunProps {
  projectId: string;
  /** The run actions, kept above the canvas so a run outlives the editor a save opens. */
  actions: RunActions;
  editing: CanvasEditing;
  draft: CanvasDraft;
  /** The open version, or null when the project has no saved canvas yet. */
  base: number | null;
  /** Selects a block and moves the focus to it (Show me). */
  onShow: (id: string) => void;
}

/**
 * How a refusal names blocks, ports and parameters on this canvas.
 * @param graph - The canvas graph.
 * @param t - The translation function.
 * @returns The names.
 */
export function canvasRunNames(graph: CanvasGraph, t: TFunction): RunNames {
  return {
    block: (id) => graphTitle(graph, id, t),
    port: (name) => portName(name, t),
    field: (blockId, name) => {
      const block = graph.nodes.get(blockId)?.block;
      return block === undefined ? t(`canvas.param.${name}`, { defaultValue: name }) : paramName(block, name, t);
    },
  };
}

/**
 * The one selected block, if exactly one block and no link is selected.
 * @param editing - The canvas editor.
 * @returns Its node id, or undefined.
 */
export function selectedBlock(editing: CanvasEditing): string | undefined {
  const { nodes, edges } = editing.selection;
  return nodes.size === 1 && edges.size === 0 ? [...nodes][0] : undefined;
}

/**
 * Refuses a run or an open under the draft lock (the restore banner waits for an answer), as a save is, and says so.
 * @param editing - The canvas editor.
 * @param message - The translated refusal.
 * @param showToast - Shows a toast.
 * @returns True when the request is refused.
 */
function refusedByLock(editing: CanvasEditing, message: string, showToast: (message: string, tone: "warning") => void): boolean {
  if (!editing.locked || editing.readOnly) {
    return false;
  }
  editing.announce(message);
  showToast(message, "warning");
  return true;
}

/**
 * Runs from the canvas: refused under the draft lock (the restore banner waits for an answer), as a save is; else
 * the canvas with its unsaved changes goes to the run actions. Without run actions it does nothing.
 * @param props - The run actions (or undefined while the canvas cannot run), the editor, its draft and the open
 *   version.
 * @returns The run.
 */
export function useCanvasRun({ actions, editing, draft, base }: Omit<CanvasRunProps, "onShow" | "actions" | "projectId"> & { actions: RunActions | undefined }): (target: RunTarget) => void {
  const { t } = useTranslation();
  const { showToast } = useToast();
  return (target) => {
    if (actions === undefined) {
      return;
    }
    if (refusedByLock(editing, t("canvas.draft.locked"), showToast)) {
      return;
    }
    const canvas: RunCanvas = { document: editing.document, dirty: draft.dirty, base, startedFrom: draft.startedFrom, clear: draft.clear };
    actions.run(target, canvas);
  };
}

/** How an Open differs from the plain one: no "Saved as canvas vN" toast, and a tab other than the default. */
export interface CanvasOpenOptions {
  /** Leaves out the toast of the save that comes first. */
  silent?: boolean;
  /** The tab to land on, such as `parameters`; none lands on the block's default tab. */
  tab?: string;
}

/** Opens a block's screen from the canvas, by node id. */
export type CanvasOpen = (blockId: string, options?: CanvasOpenOptions) => void;

/**
 * Opens a block's screen from the canvas (screen spec §7.3): refused under the draft lock, as a run is; else unsaved
 * changes are saved first by the run actions, then the block screen opens. Without run actions (an older canvas, an
 * archived project) there is nothing to save and the block screen opens at once. After a save the navigation waits a
 * task: the leave guard of the editor that saved still holds its unsaved state until the new version renders.
 * @param props - The project, the run actions (or undefined), the editor, its draft and the open version.
 * @returns The open action, by node id, with its options.
 */
export function useCanvasOpen({ projectId, actions, editing, draft, base }: Omit<CanvasRunProps, "onShow" | "actions"> & { actions: RunActions | undefined }): CanvasOpen {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const navigate = useNavigate();
  return (blockId, options = {}) => {
    const go = (id: string): void => void navigate(blockHref(projectId, id, options.tab));
    const goLater = (id: string): void => void window.setTimeout(() => go(id), 0);
    if (actions === undefined) {
      go(blockId);
      return;
    }
    if (refusedByLock(editing, t("canvas.draft.locked"), showToast)) {
      return;
    }
    actions.open(blockId, { document: editing.document, dirty: draft.dirty, base, startedFrom: draft.startedFrom, clear: draft.clear }, goLater, options.silent);
  };
}

/**
 * The run shortcuts (screen spec §8.2): Ctrl/⌘+Enter runs the selected block, Ctrl/⌘+Shift+Enter runs from it and
 * Ctrl/⌘+Alt+Enter runs the pipeline. Without a selected block the block keys say to select one.
 * @param event - The keydown event of the canvas screen.
 * @param run - Runs a target.
 * @param selected - The one selected block, or undefined.
 * @param announce - Says something politely.
 * @param t - The translation function.
 * @returns True when the key was handled.
 */
export function runShortcut(event: KeyboardEvent<HTMLElement>, run: (target: RunTarget) => void, selected: string | undefined, announce: (message: string) => void, t: TFunction): boolean {
  if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) {
    return false;
  }
  event.preventDefault();
  if (event.altKey) {
    run({ scope: "all" });
  } else if (selected === undefined) {
    announce(t("canvas.run.selectFirst"));
  } else {
    run({ scope: event.shiftKey ? "from" : "block", blockId: selected });
  }
  return true;
}

/**
 * The title of the plan preview: "Run the pipeline?" or "Run from Import?".
 * @param preview - The previewed run.
 * @param name - The shown title of a block, by node id.
 * @param t - The translation function.
 * @returns The title.
 */
export function planTitle(preview: RunPreview, name: (id: string) => string, t: TFunction): string {
  const { blockId } = preview.target;
  return preview.target.scope === "from" && blockId !== undefined ? t("canvas.plan.titleFrom", { block: name(blockId) }) : t("canvas.plan.titleAll");
}

/** Props of {@link RunControls}. */
export interface RunControlsProps {
  projectId: string;
  actions: RunActions;
  /** Runs a target (saving first on the canvas). */
  run: (target: RunTarget) => void;
  /** How refusals and the plan name blocks, ports and parameters. */
  names: RunNames;
  /** The block Run block and Run from here act on, or undefined. */
  selected: string | undefined;
  /** Shows a block that is not ready (Show me). */
  onShow: (id: string) => void;
  /** Whether Run pipeline is offered; the block screen leaves it to the canvas. */
  pipeline?: boolean;
}

/**
 * The run controls shared by the canvas and the block screen frame: the reason of the last refused run and its fix
 * (Run from the block before it, or Show me on the block that is not ready), the plan preview of a pipeline or
 * from-here run, and Stop… with its dialog while a pipeline run is active.
 * @param props - The project, the run actions and run, the names, the selected block, Show me and Run pipeline.
 * @returns The controls and their dialogs.
 */
export function RunControls({ projectId, actions, run, names, selected, onShow, pipeline = true }: RunControlsProps): ReactNode {
  const { t } = useTranslation();
  const state = usePipelineState(projectId).data;
  const stopper = useStopRun(projectId);
  const [stopping, setStopping] = useState(false);
  const active = state?.active_pipeline_run ?? null;
  const notice = actions.failure === null ? null : runNotice(actions.failure, names, t);
  const onFix = (fix: RunFix): void => {
    actions.dismiss();
    if (fix.kind === "runFrom") {
      run({ scope: "from", blockId: fix.blockId });
    } else {
      onShow(fix.blockId);
    }
  };
  const { preview } = actions;
  return (
    <>
      <RunMenu
        selected={selected === undefined ? undefined : { id: selected, title: names.block(selected) }}
        busy={actions.busy}
        onRun={run}
        notice={notice}
        onFix={onFix}
        onDismiss={actions.dismiss}
        onStop={active === null ? undefined : () => setStopping(true)}
        pipeline={pipeline}
      />
      {preview !== null && (
        <PlanPreviewDialog
          title={planTitle(preview, names.block, t)}
          plan={preview.plan}
          links={preview.links}
          name={names.block}
          busy={actions.busy}
          onRun={actions.confirm}
          onClose={actions.cancel}
        />
      )}
      {stopping && active !== null && <CanvasStopDialog run={active} state={state} names={names} stopper={stopper} onClose={() => setStopping(false)} />}
    </>
  );
}

/**
 * The run controls of the canvas ({@link RunControls}) for its selected block, saving the canvas's unsaved changes
 * before a run.
 * @param props - The project, the run actions, the editor, its draft, the open version and Show me.
 * @returns The controls and their dialogs.
 */
export function CanvasRun({ projectId, actions, editing, draft, base, onShow }: CanvasRunProps): ReactNode {
  const { t } = useTranslation();
  const run = useCanvasRun({ actions, editing, draft, base });
  return <RunControls projectId={projectId} actions={actions} run={run} names={canvasRunNames(editing.graph, t)} selected={selectedBlock(editing)} onShow={onShow} />;
}
