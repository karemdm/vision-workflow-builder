import { useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";
import { ReactFlowProvider } from "@xyflow/react";
import { Blocks, Info, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { IconButton } from "../components/IconButton";
import { BlockPalette } from "./BlockPalette";
import { cycleRegion } from "./editorKeys";
import { EditorToolbar } from "./EditorToolbar";
import { GraphListView } from "./GraphListView";
import { buildGraph } from "./graphModel";
import { K } from "./nodeText";
import { PHONE_QUERY, TABLET_QUERY, useMediaQuery } from "./useMediaQuery";
import { PARAMS, withoutView } from "./viewport";
import type { BlockType, WorkflowVersion, WorkflowVersionSummary } from "./workflowApi";
import { WorkflowCanvas } from "./WorkflowCanvas";

/** Props of {@link WorkflowEditor}. */
export interface WorkflowEditorProps {
  version: WorkflowVersion;
  /** The saved versions, newest first (may still be loading: empty). */
  versions: readonly WorkflowVersionSummary[];
  blocks: readonly BlockType[];
}

/**
 * An information banner at the top of the editor: icon, sentence and an optional action.
 * @param props - The message and the action.
 * @returns The banner.
 */
export function EditorBanner({ message, action }: { message: string; action?: ReactNode }): ReactNode {
  return (
    <div className="wf-banner" role="status">
      <Info aria-hidden="true" className="wf-banner__icon" />
      <p>{message}</p>
      {action}
    </div>
  );
}

/**
 * The palette beside the canvas on desktops, with its hide button in the header; it collapses to a rail that only holds the button to open it again.
 * @param props - The catalog.
 * @returns The side panel.
 */
function PalettePanel({ blocks }: { blocks: readonly BlockType[] }): ReactNode {
  const { t } = useTranslation();
  const [open, setOpen] = useState(true);
  const toggle = (
    <IconButton
      label={t(open ? `${K}.regions.hidePalette` : `${K}.regions.showPalette`)}
      icon={open ? PanelLeftClose : PanelLeftOpen}
      aria-expanded={open}
      tooltipPlacement={open ? "bottom-end" : "right"}
      onClick={() => setOpen(!open)}
    />
  );
  return open ? (
    <div className="wf-side">
      <div className="wf-side__panel">
        <div className="wf-side__head">
          <span className="wf-side__title" aria-hidden="true">
            {t(`${K}.regions.palette`)}
          </span>
          {toggle}
        </div>
        <BlockPalette blocks={blocks} />
      </div>
    </div>
  ) : (
    <div className="wf-side wf-side--rail">{toggle}</div>
  );
}

/**
 * Builds the URL query that opens a version: the newest one opens as "latest" (no number), and the view of the
 * previous graph is dropped so the new one fits the screen.
 * @param current - The current query.
 * @param number - The version to open.
 * @param newest - The newest version number.
 * @returns The new query.
 */
export function versionQuery(current: URLSearchParams, number: number, newest: number): URLSearchParams {
  const next = withoutView(current);
  if (number === newest) {
    next.delete(PARAMS.version);
  } else {
    next.set(PARAMS.version, String(number));
  }
  return next;
}

/**
 * The loaded editor, read-only for now (issue #62): banners, toolbar, palette (beside the canvas on desktops, a
 * drawer on tablets, hidden on phones) and the canvas or the list view. F6 moves between its regions.
 * @param props - The open version, the version list and the block catalog.
 * @returns The editor.
 */
export function WorkflowEditor({ version, versions, blocks }: WorkflowEditorProps): ReactNode {
  const { t, i18n } = useTranslation();
  const [params, setParams] = useSearchParams();
  const phone = useMediaQuery(PHONE_QUERY);
  const tablet = useMediaQuery(TABLET_QUERY);
  const [drawer, setDrawer] = useState(false);
  const graph = useMemo(() => buildGraph(version.document, blocks), [version.document, blocks]);
  const listView = phone || params.get(PARAMS.view) === "list";
  const newest = Math.max(version.number, versions[0]?.number ?? 0);
  const toggleList = (): void =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (listView) {
        next.delete(PARAMS.view);
      } else {
        next.set(PARAMS.view, "list");
      }
      return next;
    });
  return (
    <ReactFlowProvider>
      {/* F6 is a shortcut over the whole editor; each region keeps its own keyboard behaviour. */}
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions */}
      <div className="wf-editor" onKeyDown={(event) => cycleRegion(event)}>
        {phone && <EditorBanner message={t(`${K}.readOnly.phone`)} />}
        {version.number < newest && (
          <EditorBanner
            message={t(`${K}.readOnly.older`, { number: version.number, latest: newest })}
            action={
              <Link className="link" to={{ search: versionQuery(params, newest, newest).toString() }}>
                {t(`${K}.readOnly.openLatest`)}
              </Link>
            }
          />
        )}
        <EditorToolbar
          number={version.number}
          versions={versions}
          onOpenVersion={(number) => setParams((current) => versionQuery(current, number, newest))}
          listView={listView}
          onToggleListView={toggleList}
          listOnly={phone}
        />
        <div className="wf-editor__body">
          {!phone && !tablet && <PalettePanel blocks={blocks} />}
          <div className="wf-editor__main">
            {tablet && (
              <Button className="wf-editor__blocks" icon={Blocks} onClick={() => setDrawer(true)}>
                {t(`${K}.regions.palette`)}
              </Button>
            )}
            {listView ? <GraphListView graph={graph} /> : <WorkflowCanvas key={`${version.number}-${i18n.language}`} graph={graph} />}
          </div>
        </div>
        <Dialog open={tablet && drawer} onClose={() => setDrawer(false)} title={t(`${K}.regions.palette`)} variant="drawer-start">
          <BlockPalette blocks={blocks} />
        </Dialog>
      </div>
    </ReactFlowProvider>
  );
}
