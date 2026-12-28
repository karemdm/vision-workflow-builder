/**
 * The block screen frame of stage-data.md §3 (12-ui-conventions §4): the back link to the canvas with the block
 * selected (`node=`), the block switcher, the state chip with the block's key line, Run block and Run from here (the
 * canvas's own run controls, on the saved canvas), the stale banner, the tabs (the block's work tabs, then Parameters
 * and Runs and files) and the body slot. A work tab whose input never ran shows the blocked card instead of its body,
 * unless the tab needs no input (an editor).
 */
import type { KeyboardEvent, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { ChevronLeft, Lock, Play } from "lucide-react";
import type { BlockUi } from "../blocks/_registry";
import { canvasRunNames, RunControls } from "../canvas/CanvasRun";
import { graphTitle, keyLine, staleText } from "../canvas/canvasText";
import { Button, ButtonLink } from "../common/ui/Button";
import { EmptyState } from "../common/ui/EmptyState";
import { Tabs } from "../common/ui/Tabs";
import { BlockStateChip } from "../pipeline/BlockStateChip";
import type { PipelineVersion } from "../pipeline/pipelineApi";
import type { PipelineState } from "../pipeline/pipelineStateApi";
import { usePipelineState } from "../pipeline/usePipeline";
import { useRunActions, type RunCanvas, type RunTarget } from "../pipeline/useRunActions";
import { useArchived } from "../inference-graph/useArchived";
import { blockHref, canvasHref, isFrameTab } from "./blockPaths";
import { BlockSwitcher, neighbour } from "./BlockSwitcher";
import type { BlockScreenReady } from "./useBlockScreen";
import { frameTabs } from "./useBlockUi";
import "./BlockFrame.css";

/** Props of {@link BlockFrame}. */
export interface BlockFrameProps {
  projectId: string;
  screen: BlockScreenReady;
  /** The block's UI from the registry: its work tabs. */
  ui: BlockUi;
  /** The tab on screen. */
  tab: string;
  /** The body of the tab. */
  children: ReactNode;
}

/**
 * The saved canvas as the run actions take it: a block screen has no unsaved changes, so nothing is saved first.
 * @param version - The latest saved canvas.
 * @returns The canvas of a run.
 */
export function savedCanvas(version: PipelineVersion): RunCanvas {
  return { document: version.document, dirty: false, base: version.number, startedFrom: () => version.number, clear: () => undefined };
}

/**
 * The blocks that feed a block and have not run yet: their output is not there, so the block has nothing to show.
 * @param screen - The block screen.
 * @param state - The block states, when loaded.
 * @returns Their node ids, in run order.
 */
export function blockedBy(screen: BlockScreenReady, state: PipelineState | undefined): string[] {
  const id = screen.entry.node.id;
  const sources = new Set(screen.graph.model.edges.filter((edge) => edge.target.node === id).map((edge) => edge.source.node));
  return screen.order.filter((source) => sources.has(source) && state?.blocks[source]?.state === "never_run");
}

/**
 * The label key of a tab: a frame tab's own, or the one the block gives its work tab.
 * @param ui - The block's UI.
 * @param tab - The tab id.
 * @returns The i18n key.
 */
function tabLabelKey(ui: BlockUi, tab: string): string {
  return isFrameTab(tab) ? `stage.tabs.${tab}` : (ui.tabs.find((item) => item.id === tab)?.labelKey ?? tab);
}

/**
 * The header row: back link, switcher, state chip with the key line, and the run controls (none on an archived
 * project).
 * @param props - The project, the block screen, the block states and the run.
 * @returns The header.
 */
function FrameHeader({ projectId, screen, state, run }: { projectId: string; screen: BlockScreenReady; state: PipelineState | undefined; run: ReactNode }): ReactNode {
  const { t } = useTranslation();
  const id = screen.entry.node.id;
  const entry = state?.blocks[id];
  const line = keyLine(entry, t);
  return (
    <header className="block-frame__head">
      <ButtonLink variant="ghost" icon={ChevronLeft} to={canvasHref(projectId, id)} className="block-frame__back">
        {t("stage.back")}
      </ButtonLink>
      <h1 className="visually-hidden">{graphTitle(screen.graph, id, t)}</h1>
      <BlockSwitcher projectId={projectId} screen={screen} state={state} />
      {entry !== undefined && (
        <div className="block-frame__status">
          <BlockStateChip state={entry.state} progress={entry.progress} />
          {line !== "" && entry.state !== "stale" && <span className="block-frame__key">{line}</span>}
        </div>
      )}
      <div className="block-frame__run">{run}</div>
    </header>
  );
}

/**
 * The frame of one block screen.
 * @param props - The project, the block screen, the block's UI, the tab on screen and its body.
 * @returns The frame with the body in it.
 */
export function BlockFrame({ projectId, screen, ui, tab, children }: BlockFrameProps): ReactNode {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const actions = useRunActions(projectId);
  const state = usePipelineState(projectId).data;
  const { archived } = useArchived(projectId);
  const id = screen.entry.node.id;
  const title = (block: string): string => graphTitle(screen.graph, block, t);
  const run = (target: RunTarget): void => actions.run(target, savedCanvas(screen.version));
  const open = (block: string): void => void navigate(blockHref(projectId, block));
  const entry = state?.blocks[id];
  const blocker = isFrameTab(tab) || ui.tabs.some((item) => item.id === tab && item.needsNoInput === true) ? undefined : blockedBy(screen, state)[0];
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const step = event.altKey && !event.ctrlKey && !event.metaKey ? { ArrowUp: -1 as const, ArrowDown: 1 as const }[event.key] : undefined;
    const next = step === undefined ? undefined : neighbour(screen.order, id, step);
    if (next !== undefined) {
      event.preventDefault();
      open(next);
    }
  };
  const controls = archived ? null : <RunControls projectId={projectId} actions={actions} run={run} names={canvasRunNames(screen.graph, t)} selected={id} onShow={open} pipeline={false} />;
  const items = frameTabs(ui).map((item) => ({ id: item, label: t(tabLabelKey(ui, item)), to: blockHref(projectId, id, item), current: item === tab }));
  return (
    // Alt+↑ / Alt+↓ walk the blocks in run order from anywhere on the screen.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div className="block-frame" onKeyDown={onKeyDown}>
      <FrameHeader projectId={projectId} screen={screen} state={state} run={controls} />
      {entry?.state === "stale" && (
        <div className="block-frame__stale" role="status">
          <p>
            {t("stage.stale")} {staleText(entry.stale_reasons, t)}
          </p>
          {!archived && (
            <Button icon={Play} onClick={() => run({ scope: "block", blockId: id })}>
              {t("canvas.run.block")}
            </Button>
          )}
        </div>
      )}
      <Tabs label={t("stage.tabs.label", { block: title(id) })} items={items} />
      <div className="block-frame__body">
        {blocker === undefined ? (
          children
        ) : (
          <EmptyState
            icon={Lock}
            message={t("stage.blocked", { block: title(blocker) })}
            action={
              archived ? undefined : (
                <Button variant="primary" icon={Play} onClick={() => run({ scope: "block", blockId: blocker })}>
                  {t("stage.runBlocked", { block: title(blocker) })}
                </Button>
              )
            }
          />
        )}
      </div>
    </div>
  );
}
