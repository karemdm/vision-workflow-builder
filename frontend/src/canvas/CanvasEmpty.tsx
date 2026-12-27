import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Workflow } from "lucide-react";
import { Button } from "../common/ui/Button";

/** Props of {@link CanvasEmpty}. */
export interface CanvasEmptyProps {
  /** Shows the block palette: the one way to see every block before the canvas can add them. */
  onBrowse: () => void;
}

/**
 * The empty canvas (10-project-pipeline §0, screen spec §0): it says it is empty and where to start, never a
 * template. The first-run cards (F9) and "Add Import" (F8b) join it later.
 * @param props - The browse callback.
 * @returns The guidance.
 */
export function CanvasEmpty({ onBrowse }: CanvasEmptyProps): ReactNode {
  const { t } = useTranslation();
  return (
    <div className="canvas-empty">
      <Workflow aria-hidden="true" className="canvas-empty__icon" />
      <h2 className="canvas-empty__title">{t("canvas.empty.title")}</h2>
      <p className="canvas-empty__body">{t("canvas.empty.body")}</p>
      <Button variant="secondary" onClick={onBrowse}>
        {t("canvas.empty.browse")}
      </Button>
    </div>
  );
}
