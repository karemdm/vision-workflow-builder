import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { SquareArrowOutUpRight, X } from "lucide-react";
import { Button } from "../common/ui/Button";
import { IconButton } from "../common/ui/IconButton";
import { CanvasLastRun } from "./CanvasLastRun";
import { CanvasProjectFiles } from "./CanvasProjectFiles";
import { CanvasProjectSummary } from "./CanvasProjectSummary";
import "./CanvasPanel.css";

/** Props of {@link CanvasPanel}. */
export interface CanvasPanelProps {
  projectId: string;
  /** The one selected block, or undefined when none (or several) are selected. */
  blockId?: string;
  /** Names a block of the canvas by id. */
  blockTitle: (id: string) => string;
  /** Opens a block's screen (saving unsaved changes first). */
  onOpen: (id: string) => void;
  /** Clears the selection, which closes the block's panel. */
  onClose: () => void;
}

/**
 * The right panel of the canvas (screen spec project-canvas §4.1, §4.5 and §6.2): the Last run of the selected block,
 * or the project summary (name, counts, pipeline word, last pipeline run, tips) with its disk use when nothing is
 * selected. From 1024 to 1439 px it lies over the canvas while a block is selected and the summary stays hidden
 * (§4.2); Open ↗ opens the block's screen (§7.3) and the × closes the panel.
 * @param props - The project, the selected block, the open and the close handlers.
 * @returns The panel.
 */
export function CanvasPanel({ projectId, blockId, blockTitle, onOpen, onClose }: CanvasPanelProps): ReactNode {
  const { t } = useTranslation();
  const titleId = useId();
  if (blockId === undefined) {
    return (
      <aside className="canvas-panel canvas-panel--summary" aria-labelledby={titleId}>
        <h2 id={titleId} className="canvas-panel__title">
          {t("canvas.lastRun.summaryTitle")}
        </h2>
        <CanvasProjectSummary projectId={projectId} />
        <CanvasProjectFiles projectId={projectId} />
      </aside>
    );
  }
  const title = blockTitle(blockId);
  return (
    <aside className="canvas-panel" aria-labelledby={titleId}>
      <header className="canvas-panel__head">
        <div>
          <h2 id={titleId} className="canvas-panel__title">
            {t("canvas.lastRun.title")}
          </h2>
          <p className="canvas-panel__block">{title}</p>
        </div>
        <div className="canvas-panel__actions">
          <Button icon={SquareArrowOutUpRight} onClick={() => onOpen(blockId)}>
            {t("canvas.open")}
          </Button>
          <IconButton icon={X} label={t("canvas.lastRun.close")} onClick={onClose} />
        </div>
      </header>
      <CanvasLastRun key={blockId} projectId={projectId} blockId={blockId} title={title} blockTitle={blockTitle} />
    </aside>
  );
}
