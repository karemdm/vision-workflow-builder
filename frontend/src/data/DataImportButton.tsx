/**
 * The Import button of the project-wide Data page (stage-data.md §5.0): importing is a block's job, so the button opens
 * the Import tab of an Import block of the latest canvas. With one Import block it is a link to it; with several it
 * is a menu that asks which one; with none it offers the canvas, where one is added. While the canvas loads (or
 * when it cannot be read) it links to the old import URL, whose redirect picks the first Import block.
 */
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { Download, Plus, Upload } from "lucide-react";
import { importTabHref } from "../blocks/import_data/importPaths";
import { IMPORT_TYPE } from "../canvas/CanvasShell";
import { graphTitle } from "../canvas/canvasText";
import { ButtonLink } from "../common/ui/Button";
import { canvasHref } from "../stage/blockPaths";
import { blockType, useLatestGraph, type LatestGraph } from "../stage/useBlockScreen";
import { EditorMoreMenu, type MoreAction } from "../inference-graph/EditorMoreMenu";
import { dataPaths } from "./dataPaths";

/**
 * The Import blocks of the latest canvas, in run order.
 * @param latest - The latest canvas as a graph.
 * @returns Their node ids; none while the canvas loads or when none is saved.
 */
export function importBlocksOf(latest: LatestGraph): string[] {
  if (latest.status !== "ready") {
    return [];
  }
  const { graph } = latest;
  return graph.model.nodes
    .map((node) => node.id)
    .filter((id) => {
      const entry = graph.nodes.get(id);
      return entry !== undefined && blockType(entry) === IMPORT_TYPE;
    });
}

/** Props of {@link DataImportButton}. */
export interface DataImportButtonProps {
  projectId: string;
}

/**
 * The Import button: a link to the one Import block, a menu of several, or the way to the canvas when there is none.
 * @param props - The project.
 * @returns The button, link or menu.
 */
export function DataImportButton({ projectId }: DataImportButtonProps): ReactNode {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const latest = useLatestGraph(projectId);
  if (latest.status === "loading" || latest.status === "error") {
    return (
      <ButtonLink variant="primary" icon={Upload} to={dataPaths.import(projectId)}>
        {t("data.import")}
      </ButtonLink>
    );
  }
  const blocks = importBlocksOf(latest);
  const [only] = blocks;
  if (only === undefined || latest.status !== "ready") {
    return (
      <ButtonLink variant="primary" icon={Plus} to={canvasHref(projectId)}>
        {t("data.page.addImport")}
      </ButtonLink>
    );
  }
  if (blocks.length === 1) {
    return (
      <ButtonLink variant="primary" icon={Upload} to={importTabHref(projectId, only, "import")}>
        {t("data.import")}
      </ButtonLink>
    );
  }
  const actions: MoreAction[] = blocks.map((id) => ({
    id,
    label: graphTitle(latest.graph, id, t),
    icon: Download,
    onSelect: () => void navigate(importTabHref(projectId, id, "import")),
  }));
  return <EditorMoreMenu actions={actions} text={t("data.import")} label={t("data.page.chooseImport")} inToolbar={false} />;
}
