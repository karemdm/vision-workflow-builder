import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { REGION_ATTRIBUTE } from "../../graph/react/editorKeys";
import { K, nodeTitle } from "../nodeText";
import type { GraphEditor } from "../useGraphEditor";
import type { BlockType, WorkflowVersion } from "../workflowApi";
import { BlockInspector } from "./BlockInspector";
import type { WorkflowIssue } from "./inspectorApi";
import { EdgeSelected, NothingSelected, SeveralSelected, UnknownBlock } from "./InspectorStates";

/** Props of {@link InspectorContent} and {@link Inspector}. */
export interface InspectorProps {
  editor: GraphEditor;
  blocks: readonly BlockType[];
  version: WorkflowVersion;
  projectId: string;
  /** The issues of the last live check. */
  issues: readonly WorkflowIssue[];
  /** The block whose first field should take the focus (Enter on it), until {@link onFocused} runs. */
  focusNode: string | undefined;
  onFocused: () => void;
  onClose: () => void;
  /**
   * Whether the inspector is inside the tablet drawer, which has its own title and ✕: the block header then has no ✕,
   * and the second Esc of a field closes the drawer (back to the block) instead of leaving it open.
   */
  drawer?: boolean;
}

/**
 * The accessible name of the inspector: "Block settings: {block}" with one block selected, "Block settings" otherwise.
 * @param editor - The graph editor.
 * @param t - The translation function.
 * @returns The name.
 */
export function inspectorLabel(editor: GraphEditor, t: ReturnType<typeof useTranslation>["t"]): string {
  const only = editor.selection.nodes.size === 1 && editor.selection.edges.size === 0 ? [...editor.selection.nodes][0] : undefined;
  const node = editor.graph.nodes.find((candidate) => candidate.id === only);
  return node === undefined ? t(`${K}.inspector.regionPlain`) : t(`${K}.inspector.region`, { block: nodeTitle(node, t) });
}

/**
 * What the inspector shows for the selection (screen spec §6.1.9): the workflow summary, one block, several blocks,
 * one connection, or an unknown block.
 * @param props - The editor, catalog, version, project, issues, focus requests and close handler.
 * @returns The content.
 */
export function InspectorContent(props: InspectorProps): ReactNode {
  const { editor, blocks, version } = props;
  const { nodes, edges } = editor.selection;
  if (nodes.size > 1) {
    return <SeveralSelected editor={editor} blocks={blocks} />;
  }
  if (nodes.size === 1) {
    const node = editor.graph.nodes.find((candidate) => nodes.has(candidate.id));
    if (node !== undefined) {
      return node.block === undefined ? <UnknownBlock node={node} /> : <BlockInspector key={node.id} {...props} node={node} focusFirst={props.focusNode === node.id} />;
    }
  }
  if (edges.size === 1) {
    return <EdgeSelected editor={editor} edgeId={[...edges][0] ?? ""} />;
  }
  return <NothingSelected editor={editor} version={version} />;
}

/**
 * The inspector column of desktops (screen spec §2.1, §8.1): an `<aside>` region F6 reaches, 360 px wide.
 * @param props - The editor, catalog, version, project, issues, focus requests and close handler.
 * @returns The region.
 */
export function Inspector(props: InspectorProps): ReactNode {
  const { t } = useTranslation();
  return (
    <aside className="wf-inspector" aria-label={inspectorLabel(props.editor, t)} {...{ [REGION_ATTRIBUTE]: "inspector" }}>
      <InspectorContent {...props} />
    </aside>
  );
}
