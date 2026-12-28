import { useQuery } from "@tanstack/react-query";
import { blockRegistry, type BlockRegistry, type BlockUi } from "../blocks/_registry";
import type { BlockStateEntry } from "../pipeline/pipelineStateApi";
import { FRAME_TABS } from "./blockPaths";

/**
 * Loads the UI of a block type from the registry once per session (a type without its own UI gets the fallback).
 * @param type - The block type, such as `predict`; undefined while it is not known.
 * @param registry - The registry to load from; the app's by default.
 * @returns The query; its data is the block's UI.
 */
export function useBlockUi(type: string | undefined, registry: BlockRegistry = blockRegistry) {
  return useQuery({
    queryKey: ["blockUi", type],
    queryFn: () => registry.load(type ?? ""),
    enabled: type !== undefined,
    staleTime: Infinity,
  });
}

/**
 * The tabs of a block screen, in display order: the block's work tabs, then Parameters (unless a work tab already is
 * the parameters form) and Runs and files.
 * @param ui - The block's UI.
 * @returns The tab ids.
 */
export function frameTabs(ui: BlockUi): string[] {
  const own = ui.ownParameters === true;
  return [...ui.tabs.map((tab) => tab.id), ...FRAME_TABS.filter((tab) => !(own && tab === "parameters"))];
}

/**
 * The tab a block screen lands on: the one the block picks from its state, else its default tab.
 * @param ui - The block's UI.
 * @param entry - The block's state, when known.
 * @returns The tab id.
 */
export function landingTab(ui: BlockUi, entry: BlockStateEntry | undefined): string {
  return ui.landing?.(entry) ?? ui.defaultView;
}
