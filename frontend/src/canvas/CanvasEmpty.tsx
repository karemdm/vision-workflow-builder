import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Plus, Workflow } from "lucide-react";
import { Button } from "../common/ui/Button";

/** Props of {@link CanvasEmpty}. */
export interface CanvasEmptyProps {
  /** Shows the block palette, to see every block. */
  onBrowse: () => void;
  /** Adds the Import block; absent when the canvas cannot be edited or the catalogue has no Import. */
  onAddImport?: () => void;
}

/**
 * The empty canvas (10-project-pipeline §0, screen spec §0): it says it is empty and where to start, with Add Import
 * as the first step, never a template. The first-run cards (F9) join it later.
 * @param props - The browse and add callbacks.
 * @returns The guidance.
 */
export function CanvasEmpty({ onBrowse, onAddImport }: CanvasEmptyProps): ReactNode {
  const { t } = useTranslation();
  return (
    <div className="canvas-empty">
      <Workflow aria-hidden="true" className="canvas-empty__icon" />
      <h2 className="canvas-empty__title">{t("canvas.empty.title")}</h2>
      <p className="canvas-empty__body">{t("canvas.empty.body")}</p>
      <div className="canvas-empty__actions">
        {onAddImport !== undefined && (
          <Button variant="primary" icon={Plus} onClick={onAddImport}>
            {t("canvas.empty.addImport")}
          </Button>
        )}
        <Button variant="secondary" onClick={onBrowse}>
          {t("canvas.empty.browse")}
        </Button>
      </div>
    </div>
  );
}
