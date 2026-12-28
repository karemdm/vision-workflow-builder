import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { graphTitle } from "../canvas/canvasText";
import { BLOCK_STATE_LOOKS } from "../pipeline/blockStates";
import type { PipelineState } from "../pipeline/pipelineStateApi";
import { EditorMoreMenu, type MoreAction } from "../inference-graph/EditorMoreMenu";
import { blockHref } from "./blockPaths";
import type { BlockScreenReady } from "./useBlockScreen";

/** Props of {@link BlockSwitcher}. */
export interface BlockSwitcherProps {
  projectId: string;
  screen: BlockScreenReady;
  /** The block states, when loaded, for each block's state icon. */
  state: PipelineState | undefined;
}

/**
 * The block before or after one block in run order (Alt+↑ / Alt+↓ of stage-data.md §3).
 * @param order - The blocks in run order.
 * @param blockId - The block on screen.
 * @param step - -1 for the block before it, 1 for the one after.
 * @returns The block id, or undefined at either end.
 */
export function neighbour(order: readonly string[], blockId: string, step: -1 | 1): string | undefined {
  const index = order.indexOf(blockId);
  return index < 0 ? undefined : order[index + step];
}

/**
 * The block switcher of the frame (stage-data.md §3): the block's name is a menu button listing every block of the
 * canvas in run order with its state icon; choosing one opens its screen on its default tab.
 * @param props - The project, the block screen and the block states.
 * @returns The switcher.
 */
export function BlockSwitcher({ projectId, screen, state }: BlockSwitcherProps): ReactNode {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { graph, entry, order } = screen;
  const current = entry.node.id;
  const title = graphTitle(graph, current, t);
  const actions: MoreAction[] = order.map((id) => ({
    id,
    label: graphTitle(graph, id, t),
    icon: BLOCK_STATE_LOOKS[state?.blocks[id]?.state ?? "never_run"].icon,
    current: id === current,
    onSelect: () => void navigate(blockHref(projectId, id)),
  }));
  return (
    <div className="block-frame__switcher">
      <EditorMoreMenu actions={actions} text={title} label={t("stage.switcher", { block: title })} inToolbar={false} />
    </div>
  );
}
