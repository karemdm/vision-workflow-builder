/**
 * What each first-run card puts on the empty canvas (screen spec first-run §2, decision 24): Import images adds an
 * Import block; Import a model to predict adds Import and Predict linked, with the chosen model in Predict's
 * `model_id` (13-slice1-contracts §5.2). Pure: each takes a document and returns a new one, built with the canvas edits.
 */
import type { Point } from "../../graph/types";
import type { PipelineBlockType, PipelineDocument } from "../../pipeline/pipelineApi";
import { FRAME_TABS } from "../../stage/blockPaths";
import { addAfter, addNode } from "../canvasEdit";

/** Block type of Import, which every card adds first. */
export const IMPORT_TYPE = "import_data";

/** Block type of Predict, which the model card adds after Import. */
export const PREDICT_TYPE = "predict";

/** The Predict parameter that holds the model linked to the project. */
export const MODEL_PARAM = "model_id";

/** The tab of Predict where the chosen model shows. */
const PARAMETERS_TAB = FRAME_TABS[0];

/** Where the first block of a card goes. */
const ORIGIN: Point = { x: 0, y: 0 };

/** What a card puts on the canvas: the new document, the block whose screen opens, and the block the step is named after. */
export interface FirstRunStart {
  document: PipelineDocument;
  /** The node whose block screen opens once the canvas is saved. */
  open: string;
  /** The tab of that screen; none lands on the default tab. */
  tab?: string;
  block: PipelineBlockType;
}

/**
 * Finds the catalogue block of a type.
 * @param catalogue - The block catalogue.
 * @param type - The block type.
 * @returns The block, or undefined when it is not registered.
 */
export function blockOfType(catalogue: readonly PipelineBlockType[], type: string): PipelineBlockType | undefined {
  return catalogue.find((block) => block.type === type);
}

/**
 * The Import images card: one Import block, whose screen opens.
 * @param document - The canvas document.
 * @param catalogue - The block catalogue.
 * @param importBlock - The Import block.
 * @returns The start.
 */
export function importStart(document: PipelineDocument, catalogue: readonly PipelineBlockType[], importBlock: PipelineBlockType): FirstRunStart {
  const added = addNode(document, catalogue, importBlock, ORIGIN);
  return { document: added.document, open: added.id, block: importBlock };
}

/**
 * The Import a model to predict card: Import, then Predict linked after it with the model picked, whose screen opens on its Parameters tab.
 * @param document - The canvas document.
 * @param catalogue - The block catalogue.
 * @param blocks - The Import and Predict blocks.
 * @param modelId - The model linked to the project.
 * @returns The start.
 */
export function modelStart(
  document: PipelineDocument,
  catalogue: readonly PipelineBlockType[],
  blocks: { importBlock: PipelineBlockType; predictBlock: PipelineBlockType },
  modelId: string,
): FirstRunStart {
  const first = addNode(document, catalogue, blocks.importBlock, ORIGIN);
  const second = addAfter(first.document, catalogue, blocks.predictBlock, first.id);
  const nodes = second.document.nodes.map((node) => (node.id === second.id ? { ...node, params: { ...node.params, [MODEL_PARAM]: modelId } } : node));
  return { document: { ...second.document, nodes }, open: second.id, tab: PARAMETERS_TAB, block: blocks.predictBlock };
}
