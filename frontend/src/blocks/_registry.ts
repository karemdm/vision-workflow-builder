/**
 * The block UI registry of docs/design/12-ui-conventions.md §4: one lazy map from a block type to its screens. The
 * frame (`stage/`), the canvas and the routes reach a block's views only through this file, so a block's code loads
 * when its first view opens. A type without an entry gets the schema-only fallback block.
 */
import { lazy, type ComponentType, type LazyExoticComponent, type ReactNode } from "react";
import type { PipelineBlockType } from "../pipeline/pipelineApi";
import type { BlockStateEntry } from "../pipeline/pipelineStateApi";

/** A work tab of a block screen (the frame adds `parameters` and `files` itself). */
export interface BlockTab {
  /** Path segment of the tab, such as `results`. */
  id: string;
  /** i18n key of the tab label. */
  labelKey: string;
  /** Whether the tab opens before the blocks that feed the block have run (an editor, such as Prediction steps). */
  needsNoInput?: boolean;
}

/** One row of the block runs table, as the runs endpoint answers it. */
export type BlockRunRow = Record<string, unknown>;

/** A column a block adds to the runs table. */
export interface RunsColumn {
  id: string;
  /** i18n key of the column header. */
  labelKey: string;
  /** Renders the cell of a run. */
  cell: (run: BlockRunRow) => ReactNode;
}

/** Props of a block's Parameters view. */
export interface ParametersProps {
  /** The catalogue entry of the block, with its params JSON schema. */
  manifest: PipelineBlockType;
  /** The current parameter values of the node. */
  params: Record<string, unknown>;
  /** Called with the whole next parameter object on every edit. */
  onChange: (next: Record<string, unknown>) => void;
  disabled?: boolean;
}

/** Props of a block's Results view. */
export interface ResultsProps {
  manifest: PipelineBlockType;
  projectId: string;
  blockId: string;
}

/** What a block gives the frame. */
export interface BlockUi {
  /** Work tabs in display order, before the frame's Parameters and Runs and files. */
  tabs: BlockTab[];
  /** The tab id the block's route lands on (`parameters` is valid). */
  defaultView: string;
  /** The tab the route lands on given the block's state, when it depends on it (Import: `import` until it has run). */
  landing?: (entry: BlockStateEntry | undefined) => string;
  Results: ComponentType<ResultsProps>;
  Parameters: ComponentType<ParametersProps>;
  /** The view of each work tab other than `results`, by tab id; the frame draws it in its body slot. */
  work?: Readonly<Record<string, ComponentType<ResultsProps>>>;
  /** Whether a work tab already is the parameters form (Import's `import` tab), so the frame shows no Parameters tab. */
  ownParameters?: boolean;
  /** Extra columns of the runs table. */
  runsColumns: RunsColumn[];
}

/** A view a block provides as a component. */
export type BlockView = "Results" | "Parameters";

/** Loads the module of a block; `default` is its {@link BlockUi}. */
export type BlockUiLoader = () => Promise<{ default: BlockUi }>;

/** The registry of a set of loaders. */
export interface BlockRegistry {
  /** Whether the type has its own UI (otherwise the fallback is used). */
  has: (type: string) => boolean;
  /** Loads the UI of a type once; an unknown type loads the fallback. */
  load: (type: string) => Promise<BlockUi>;
  /** A lazy component for one view of a type, the same object on every call. */
  view: <V extends BlockView>(type: string, view: V) => LazyExoticComponent<BlockUi[V]>;
}

/** The block UIs by type. */
const LOADERS: Readonly<Record<string, BlockUiLoader>> = {
  import_data: () => import("./import_data"),
  predict: () => import("./predict"),
};

/**
 * Builds a registry over a set of loaders.
 * @param loaders - Loader per block type.
 * @param fallback - Loader of the block used for a type without a loader.
 * @returns The registry.
 */
export function createBlockRegistry(loaders: Readonly<Record<string, BlockUiLoader>>, fallback: BlockUiLoader): BlockRegistry {
  const loaded = new Map<string, Promise<BlockUi>>();
  const views = new Map<string, unknown>();
  const load = (type: string): Promise<BlockUi> => {
    const own = Object.hasOwn(loaders, type) ? loaders[type] : undefined;
    const key = own === undefined ? "" : type;
    const cached = loaded.get(key);
    if (cached !== undefined) {
      return cached;
    }
    const promise = (own ?? fallback)().then((module) => module.default);
    loaded.set(key, promise);
    return promise;
  };
  const view = <V extends BlockView>(type: string, name: V): LazyExoticComponent<BlockUi[V]> => {
    const key = `${type}\u0000${name}`;
    const cached = views.get(key);
    if (cached !== undefined) {
      return cached as LazyExoticComponent<BlockUi[V]>;
    }
    const created = lazy(() => load(type).then((ui) => ({ default: ui[name] })));
    views.set(key, created);
    return created as LazyExoticComponent<BlockUi[V]>;
  };
  return { has: (type) => Object.hasOwn(loaders, type), load, view };
}

/** The app's registry. */
export const blockRegistry: BlockRegistry = createBlockRegistry(LOADERS, () => import("./fallback"));
