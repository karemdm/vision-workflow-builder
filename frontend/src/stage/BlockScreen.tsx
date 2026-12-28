/**
 * The block screen routes (12-ui-conventions §5): `/p/:pid/blocks/:bid` lands on the block's landing tab
 * (registry `landing`, else `defaultView`), and `/p/:pid/blocks/:bid/:tab/*` draws the frame with the tab's body: the
 * block's own view of a work tab, its Parameters, or its Runs and files. The Import and Predict screens fill the work tabs (F13a, F14a).
 */
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useLocation, useParams } from "react-router";
import { CircleAlert, FileQuestion, SearchX } from "lucide-react";
import type { BlockUi } from "../blocks/_registry";
import { CanvasLastRun } from "../canvas/CanvasLastRun";
import { Loading } from "../canvas/CanvasPage";
import { graphTitle } from "../canvas/canvasText";
import { Button } from "../common/ui/Button";
import { EmptyState } from "../common/ui/EmptyState";
import { useProjectId } from "../navigation/useProjectId";
import { usePipelineState } from "../pipeline/usePipeline";
import { usePipelineEvents } from "../pipeline/usePipelineEvents";
import { BlockFrame } from "./BlockFrame";
import { blockHref, canvasHref } from "./blockPaths";
import { useBlockScreen, type BlockScreenReady } from "./useBlockScreen";
import { frameTabs, landingTab, useBlockUi } from "./useBlockUi";

/** A block of the latest canvas with its UI, or what to show while there is none. */
type LoadedBlock = { ready: true; projectId: string; screen: BlockScreenReady; ui: BlockUi } | { ready: false; view: ReactNode };

/**
 * Loads the block of the URL and its UI; until both are there it gives the loading, failure or missing view.
 * @returns The loaded block, or the view to show instead.
 */
function useLoadedBlock(): LoadedBlock {
  const { t } = useTranslation();
  const projectId = useProjectId() ?? "";
  const blockId = useParams().bid ?? "";
  usePipelineEvents(projectId);
  const screen = useBlockScreen(projectId, blockId);
  const ui = useBlockUi(screen.status === "ready" ? screen.type : undefined);
  if (screen.status === "missing") {
    return { ready: false, view: <EmptyState icon={SearchX} message={t("stage.missing")} link={{ label: t("stage.toCanvas"), to: canvasHref(projectId) }} /> };
  }
  if (screen.status === "error" || ui.isError) {
    const retry = screen.status === "error" ? screen.retry : () => void ui.refetch();
    return { ready: false, view: <EmptyState icon={CircleAlert} message={t("stage.loadError")} action={<Button onClick={retry}>{t("canvas.retry")}</Button>} /> };
  }
  if (screen.status === "loading" || ui.data === undefined) {
    return { ready: false, view: <Loading /> };
  }
  return { ready: true, projectId, screen, ui: ui.data };
}

/**
 * The body of one tab: Runs and files, the read-only Parameters (unless the block draws its own Parameters work view,
 * as Predict does), or the block's view of a work tab (Results by default for `results`). A block that is not installed, or a tab without its view yet, says so.
 * @param props - The project, the block screen, its UI and the tab.
 * @returns The body.
 */
export function BlockBody({ projectId, screen, ui, tab }: { projectId: string; screen: BlockScreenReady; ui: BlockUi; tab: string }): ReactNode {
  const { t } = useTranslation();
  const { graph, entry } = screen;
  const blockId = entry.node.id;
  const name = (id: string): string => graphTitle(graph, id, t);
  if (tab === "files") {
    return <CanvasLastRun key={blockId} projectId={projectId} blockId={blockId} title={name(blockId)} blockTitle={name} />;
  }
  const manifest = entry.block;
  if (manifest === undefined) {
    return <EmptyState size="inline" icon={FileQuestion} message={t("canvas.node.unknownBlock", { ref: entry.node.block })} />;
  }
  const own = ui.work?.[tab];
  if (tab === "parameters" && own === undefined) {
    const { Parameters } = ui;
    return (
      <section className="block-frame__parameters" aria-label={t("stage.tabs.parameters")}>
        <p className="block-frame__note">{t("stage.parametersReadOnly")}</p>
        <Parameters manifest={manifest} params={entry.node.params} onChange={() => undefined} disabled />
      </section>
    );
  }
  const View = own ?? (tab === "results" ? ui.Results : undefined);
  return View === undefined ? <EmptyState size="inline" icon={FileQuestion} message={t("stage.tabLater")} /> : <View manifest={manifest} projectId={projectId} blockId={blockId} />;
}

/**
 * `/p/:pid/blocks/:bid`: replaces itself with the block's landing tab, keeping the query string. A block whose landing
 * depends on its state (Import) waits for the block states; when they cannot be read it lands on its default tab.
 * @returns The redirect, or the loading, failure or missing view.
 */
export function BlockLanding(): ReactNode {
  const loaded = useLoadedBlock();
  const { search } = useLocation();
  const state = usePipelineState(useProjectId() ?? "");
  if (!loaded.ready) {
    return <div className="page block-screen">{loaded.view}</div>;
  }
  const { projectId, screen, ui } = loaded;
  const id = screen.entry.node.id;
  if (ui.landing !== undefined && state.isPending) {
    return (
      <div className="page block-screen">
        <Loading />
      </div>
    );
  }
  return <Navigate to={{ pathname: blockHref(projectId, id, landingTab(ui, state.data?.blocks[id])), search }} replace />;
}

/**
 * `/p/:pid/blocks/:bid/:tab/*`: the frame with the tab's body. A tab the block does not have goes to its default tab.
 * @returns The block screen.
 */
export function BlockScreen(): ReactNode {
  const loaded = useLoadedBlock();
  const tab = useParams().tab ?? "";
  if (!loaded.ready) {
    return <div className="page block-screen">{loaded.view}</div>;
  }
  const { projectId, screen, ui } = loaded;
  if (!frameTabs(ui).includes(tab)) {
    return <Navigate to={blockHref(projectId, screen.entry.node.id)} replace />;
  }
  return (
    <div className="page block-screen">
      <BlockFrame projectId={projectId} screen={screen} ui={ui} tab={tab}>
        <BlockBody projectId={projectId} screen={screen} ui={ui} tab={tab} />
      </BlockFrame>
    </div>
  );
}
