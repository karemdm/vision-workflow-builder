/**
 * The block actions of a list view item (screen spec project-canvas §8.3) and of a phone row (§4.4): the shared
 * `pipeline/blockActions` list with the canvas's handlers. The list view shows them as buttons; a phone shows Open and
 * a `⋯` menu with the run actions, Stop block… and Last run. Parameters opens the block screen on its Parameters tab (wide
 * screens, editable canvas); runs go through the canvas run (`useCanvasRun`, which saves first); Stop block…, offered while
 * the block has an active run, asks first and stops that one block run over `pipeline/useStopRun`; Last run selects
 * the block for the side panel or, without one, shows `CanvasLastRunSheet` (the whole screen on a phone).
 */
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { SquareArrowOutUpRight } from "lucide-react";
import { StopDialog } from "../common/dialogs/StopDialog";
import { Button } from "../common/ui/Button";
import type { ConnectTarget } from "../graph/react/ConnectDialog";
import { EditorMoreMenu } from "../inference-graph/EditorMoreMenu";
import { BlockActionButtons } from "../pipeline/BlockActionButtons";
import { blockActions, type BlockActionHandlers } from "../pipeline/blockActions";
import type { PipelineState } from "../pipeline/pipelineStateApi";
import { usePipelineState } from "../pipeline/usePipeline";
import type { RunActions, RunTarget } from "../pipeline/useRunActions";
import { useStopRun } from "../pipeline/useStopRun";
import { runNotice } from "../pipeline/runRefusals";
import { CanvasLastRunSheet } from "./CanvasLastRun";
import { canvasRunNames } from "./CanvasRun";
import { graphTitle } from "./canvasText";
import type { CanvasEditing } from "./useCanvasEditor";

/** What the canvas screen lends the item actions. */
export interface CanvasItemOptions {
  /** Runs a target (saving first); undefined while the canvas cannot run. */
  run?: (target: RunTarget) => void;
  /** Whether a save or a run is starting. */
  busy: boolean;
  /** Opens the connect list of a port; undefined while the canvas cannot be edited. */
  onConnect?: (target: ConnectTarget) => void;
  /** Shows a block on the canvas; undefined when there is no canvas to go to (phones). */
  onShow?: (id: string) => void;
  /** Opens a block screen on its Parameters tab; undefined on a phone and while the canvas cannot be edited. */
  onParameters?: (id: string) => void;
  /** Whether the side panel shows the Last run of the selected block. */
  panel: boolean;
  /** Whether the screen is a phone: Open and a `⋯` menu instead of a row of buttons. */
  phone: boolean;
}

/** The item actions of a list without a canvas screen around it: Open, Last run and the edits only. */
export const NO_ITEM_OPTIONS: CanvasItemOptions = { busy: false, panel: false, phone: false };

/** What the canvas screen has for {@link itemOptions}. */
export interface ScreenItemParts extends Omit<CanvasItemOptions, "busy" | "onShow"> {
  /** The run actions, for their busy state; undefined while the canvas cannot run. */
  runs?: RunActions;
  /** The way back from the list to the canvas; undefined when there is no canvas to go to (phones, the canvas itself). */
  toCanvas?: { onToggleList: () => void; showMe: (id: string) => void };
}

/**
 * What the canvas screen lends the list items' actions: Show on canvas switches to the canvas and selects the block.
 * @param parts - The run, the run actions, the connect opener, the way back to the canvas, the panel and the phone.
 * @returns The options.
 */
export function itemOptions({ runs, toCanvas, ...rest }: ScreenItemParts): CanvasItemOptions {
  const onShow =
    toCanvas === undefined
      ? undefined
      : (id: string): void => {
          toCanvas.onToggleList();
          toCanvas.showMe(id);
        };
  return { ...rest, busy: runs?.busy ?? false, onShow };
}

/** What opens a dialog of an item, or the block screen. */
interface ItemOpeners {
  open?: () => void;
  stop?: () => void;
  sheet: () => void;
}

/** The block run Stop block… asks about. */
interface StopRequest {
  runId: string;
  block: string;
}

/**
 * The port Connect… opens the connect list from: the block's first input, else its first output.
 * @param editing - The canvas editor.
 * @param nodeId - The block.
 * @returns The port, or undefined when the block has none.
 */
export function connectTarget(editing: CanvasEditing, nodeId: string): ConnectTarget | undefined {
  const node = editing.graph.model.nodes.find((each) => each.id === nodeId);
  const input = node?.inputs[0];
  const output = node?.outputs[0];
  if (input !== undefined) {
    return { endpoint: { node: nodeId, port: input.name }, side: "input" };
  }
  return output === undefined ? undefined : { endpoint: { node: nodeId, port: output.name }, side: "output" };
}

/**
 * The block run Stop block… stops: the block's active run, queued, waiting or running.
 * @param state - The pipeline state.
 * @param nodeId - The block.
 * @returns The block run id, or null when the block has no active run (Stop block… is not offered).
 */
export function activeBlockRun(state: PipelineState | undefined, nodeId: string): string | null {
  return state?.blocks[nodeId]?.active_run_id ?? null;
}

/**
 * The handlers of one block's actions on the canvas screen; an action the screen cannot do now is left out.
 * @param nodeId - The block.
 * @param editing - The canvas editor.
 * @param options - What the screen lends.
 * @param openers - Open, Stop block… and the Last run sheet.
 * @returns The handlers.
 */
export function itemHandlers(nodeId: string, editing: CanvasEditing, options: CanvasItemOptions, openers: ItemOpeners): BlockActionHandlers {
  const { run, onConnect, onShow, onParameters } = options;
  const editable = !editing.readOnly && !editing.locked;
  const target = editable && onConnect !== undefined ? connectTarget(editing, nodeId) : undefined;
  return {
    open: openers.open,
    parameters: onParameters === undefined ? undefined : () => onParameters(nodeId),
    runBlock: run === undefined ? undefined : () => run({ scope: "block", blockId: nodeId }),
    runFrom: run === undefined ? undefined : () => run({ scope: "from", blockId: nodeId }),
    stop: openers.stop,
    lastRun: options.panel ? () => editing.setSelection({ nodes: new Set([nodeId]), edges: new Set() }) : openers.sheet,
    connect: target === undefined || onConnect === undefined ? undefined : () => onConnect(target),
    remove: editable ? () => editing.removeBlock(nodeId) : undefined,
    show: onShow === undefined ? undefined : () => onShow(nodeId),
  };
}

/** Props of {@link ItemStop}. */
interface ItemStopProps {
  projectId: string;
  editing: CanvasEditing;
  request: StopRequest;
  onClose: () => void;
  t: TFunction;
}

/**
 * The Stop dialog of one block run, opened from an item: "Stop Predict?", what is kept, Keep running and Stop block,
 * as the pipeline Stop asks (`common/dialogs/StopDialog`). A refused stop (the run already ended) says why in the dialog.
 * @param props - The project, the editor, the block run, Close and the translation function.
 * @returns The dialog.
 */
function ItemStop({ projectId, editing, request, onClose, t }: ItemStopProps): ReactNode {
  const stopper = useStopRun(projectId, "block");
  const close = (): void => {
    stopper.reset();
    onClose();
  };
  return (
    <StopDialog
      title={t("canvas.stopBlock.title", { block: request.block })}
      lines={[t("canvas.stopBlock.kept"), t("canvas.stopBlock.after")]}
      keepLabel={t("canvas.stop.keep")}
      stopLabel={t("canvas.stopBlock.confirm")}
      onStop={() => stopper.stop(request.runId, close)}
      onClose={close}
      busy={stopper.busy}
      failure={stopper.failure === null ? null : runNotice(stopper.failure, canvasRunNames(editing.graph, t), t).message}
    />
  );
}

/** Props of {@link CanvasItemActions}. */
export interface CanvasItemActionsProps {
  projectId: string;
  editing: CanvasEditing;
  nodeId: string;
  options: CanvasItemOptions;
  /** Opens the block's screen. */
  onOpen?: (id: string) => void;
}

/**
 * One item's actions: a group of buttons in the list view, or Open and a `⋯` menu on a phone, with the Last run sheet
 * and the block Stop dialog they open.
 * @param props - The project, the editor, the block, what the screen lends and Open.
 * @returns The actions and their dialogs.
 */
export function CanvasItemActions({ projectId, editing, nodeId, options, onOpen }: CanvasItemActionsProps): ReactNode {
  const { t } = useTranslation();
  const state = usePipelineState(projectId).data;
  const [sheet, setSheet] = useState(false);
  const [stopping, setStopping] = useState<StopRequest | null>(null);
  const block = graphTitle(editing.graph, nodeId, t);
  const open = onOpen === undefined ? undefined : () => onOpen(nodeId);
  const runId = activeBlockRun(state, nodeId);
  const stop = runId === null ? undefined : () => setStopping({ runId, block });
  const actions = blockActions(itemHandlers(nodeId, editing, options, { open, stop, sheet: () => setSheet(true) }), t, options.busy);
  const label = t("canvas.blockActions.group", { block });
  return (
    <>
      {options.phone ? (
        <div className="canvas-item-actions">
          {open !== undefined && (
            <Button icon={SquareArrowOutUpRight} aria-label={t("canvas.openBlock", { block })} onClick={open}>
              {t("canvas.open")}
            </Button>
          )}
          <EditorMoreMenu actions={actions.filter((action) => action.id !== "open")} label={label} inToolbar={false} />
        </div>
      ) : (
        <BlockActionButtons className="canvas-item-actions" label={label} actions={actions} />
      )}
      <CanvasLastRunSheet open={sheet} onClose={() => setSheet(false)} phone={options.phone} projectId={projectId} blockId={nodeId} title={block} blockTitle={(id) => graphTitle(editing.graph, id, t)} />
      {stopping !== null && <ItemStop projectId={projectId} editing={editing} request={stopping} onClose={() => setStopping(null)} t={t} />}
    </>
  );
}
