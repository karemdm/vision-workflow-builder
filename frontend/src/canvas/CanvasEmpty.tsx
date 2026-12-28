import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Workflow } from "lucide-react";
import { Button } from "../common/ui/Button";
import { FirstRunCards, type FirstRunCardsProps } from "./firstRun/FirstRunCards";

/** Props of {@link CanvasEmpty}. */
export interface CanvasEmptyProps {
  /** Shows the block palette, to see every block; absent on a phone, where the palette cannot add (issue 325). */
  onBrowse?: () => void;
  /** The first-run cards; absent when the canvas cannot be edited. */
  firstRun?: FirstRunCardsProps;
}

/**
 * The empty canvas (10-project-pipeline §0 decision 24, screen spec first-run §1): while it can be edited it shows the first-run cards under their own title and no "empty" heading; never a template. A canvas that cannot be edited says where to start.
 * @param props - The browse callback and the cards.
 * @returns The guidance.
 */
export function CanvasEmpty({ onBrowse, firstRun }: CanvasEmptyProps): ReactNode {
  const { t } = useTranslation();
  return (
    <div className="canvas-empty">
      <Workflow aria-hidden="true" className="canvas-empty__icon" />
      {firstRun === undefined ? (
        <>
          <h2 className="canvas-empty__title">{t("canvas.empty.title")}</h2>
          <p className="canvas-empty__body">{t("canvas.empty.body")}</p>
        </>
      ) : (
        <FirstRunCards {...firstRun} />
      )}
      {onBrowse !== undefined && (
        <div className="canvas-empty__actions">
          <Button variant="secondary" onClick={onBrowse}>
            {t("canvas.empty.browse")}
          </Button>
        </div>
      )}
    </div>
  );
}
