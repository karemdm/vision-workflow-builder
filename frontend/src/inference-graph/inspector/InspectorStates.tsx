import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../common/ui/Button";
import { paramText } from "../BlockNode";
import { savedPosition, type NodeView } from "../graphModel";
import { K, linkText, titlesOf } from "../nodeText";
import { tidyLayout } from "../graphEdit";
import { NO_SELECTION, type GraphEditor } from "../useGraphEditor";
import type { BlockType, WorkflowVersion } from "../workflowApi";
import { UNSAVED_NUMBER } from "../workflowVersions";

/**
 * The inspector states other than one known block (screen spec §6.1.9): nothing selected (the workflow summary),
 * several blocks, one connection, and an unknown block.
 */

/**
 * Nothing selected: the workflow summary (blocks, model blocks, version and its note; "Not saved yet" for an unsaved
 * first draft, which has no version number).
 * @param props - The editor and the open version.
 * @returns The summary.
 */
export function NothingSelected({ editor, version }: { editor: GraphEditor; version: WorkflowVersion }): ReactNode {
  const { t } = useTranslation();
  const models = editor.graph.nodes.filter((node) => node.block?.class_slot === true).length;
  return (
    <div className="wf-inspector__state">
      <p>{t(`${K}.inspector.summaryBlocks`, { blocks: editor.graph.nodes.length, models })}</p>
      <p className="wf-field__help">
        {version.number === UNSAVED_NUMBER ? t(`${K}.toolbar.versionUnsaved`) : t(`${K}.inspector.summaryVersion`, { number: version.number })}
      </p>
      {version.note !== null && version.note !== "" && <p className="wf-field__help">{version.note}</p>}
      <p>{t(`${K}.inspector.nothing`)}</p>
    </div>
  );
}

/**
 * Several blocks selected: their names (each selects only that block), Tidy up selection and Delete. No shared
 * editing of params in v1 (decision D4).
 * @param props - The editor and the catalog.
 * @returns The selection summary.
 */
export function SeveralSelected({ editor, blocks }: { editor: GraphEditor; blocks: readonly BlockType[] }): ReactNode {
  const { t } = useTranslation();
  const titles = titlesOf(editor.graph.nodes, t);
  const ids = editor.graph.nodes.filter((node) => editor.selection.nodes.has(node.id)).map((node) => node.id);
  const tidy = (): void => {
    const tidied = tidyLayout(editor.document, blocks, editor.selection.nodes);
    const positions = new Map(tidied.nodes.flatMap((node) => {
      const position = savedPosition(node.ui);
      return editor.selection.nodes.has(node.id) && position !== undefined ? [[node.id, position] as const] : [];
    }));
    editor.move(positions);
  };
  return (
    <div className="wf-inspector__state">
      <h3 className="wf-inspector__state-title">{t(`${K}.inspector.severalSelected`, { count: ids.length })}</h3>
      <ul aria-label={t(`${K}.inspector.selectionList`)} className="wf-inspector__names">
        {ids.map((id) => (
          <li key={id}>
            <button type="button" className="link" onClick={() => editor.setSelection({ nodes: new Set([id]), edges: new Set() })}>
              {titles[id]}
            </button>
          </li>
        ))}
      </ul>
      {!editor.readOnly && (
        <div className="wf-inspector__actions">
          <Button onClick={tidy}>{t(`${K}.inspector.tidySelection`)}</Button>
          <Button variant="danger" onClick={editor.deleteSelection}>
            {t(`${K}.inspector.delete`)}
          </Button>
        </div>
      )}
    </div>
  );
}

/**
 * One connection selected: its two ends, its kind, the adapter chip when it converts, and Disconnect.
 * @param props - The editor and the edge id.
 * @returns The connection summary.
 */
export function EdgeSelected({ editor, edgeId }: { editor: GraphEditor; edgeId: string }): ReactNode {
  const { t } = useTranslation();
  const edge = editor.graph.edges.find((candidate) => candidate.id === edgeId);
  if (edge === undefined) {
    return null;
  }
  const titles = titlesOf(editor.graph.nodes, t);
  const check = editor.check(edge.source, edge.target);
  return (
    <div className="wf-inspector__state">
      <h3 className="wf-inspector__state-title">{t(`${K}.inspector.connection`)}</h3>
      <p>{t(`${K}.inspector.connectionPath`, { source: linkText(edge.source, titles, t), target: linkText(edge.target, titles, t) })}</p>
      {check.sourceKind !== undefined && <p className="wf-field__help">{check.sourceKind}</p>}
      {check.adapter === true && <p className="wf-chip">{t(`${K}.connect.adapter`)}</p>}
      {!editor.readOnly && (
        <Button
          onClick={() => {
            editor.disconnect(edge.id);
            editor.setSelection(NO_SELECTION);
          }}
        >
          {t("graph.connect.disconnect")}
        </Button>
      )}
    </div>
  );
}

/**
 * An unknown block (`workflow_unknown_block`): its reference, its raw params read-only, and what to do.
 * @param props - The node.
 * @returns The unknown block view.
 */
export function UnknownBlock({ node }: { node: NodeView }): ReactNode {
  const { t } = useTranslation();
  const params = Object.entries(node.params);
  return (
    <div className="wf-inspector__state">
      <h3 className="wf-inspector__state-title">{t(`${K}.node.unknownBlock`, { ref: node.ref })}</h3>
      {params.length > 0 && (
        <dl className="wf-inspector__raw">
          {params.map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{paramText(value)}</dd>
            </div>
          ))}
        </dl>
      )}
      <p>{t(`${K}.inspector.unknownBlock`)}</p>
    </div>
  );
}
