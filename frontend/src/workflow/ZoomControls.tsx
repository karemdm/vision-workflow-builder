import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useReactFlow, useViewport } from "@xyflow/react";
import { Maximize, ZoomIn, ZoomOut } from "lucide-react";
import { IconButton } from "../components/IconButton";
import { K } from "./nodeText";
import { MAX_ZOOM, MIN_ZOOM, zoomPercent } from "./viewport";

/** Fit options of the editor: a 32 px margin around the workflow, and never larger than 100 %. */
export const FIT_OPTIONS = { padding: "32px", maxZoom: 1 } as const;

/**
 * The current zoom as a percent, for the toolbar and the floating controls.
 * @returns The text, such as "100 %".
 */
export function ZoomValue(): ReactNode {
  const { i18n } = useTranslation();
  const { zoom } = useViewport();
  return <span className="wf-zoom__value">{zoomPercent(zoom, i18n.language)}</span>;
}

/**
 * The floating zoom control at the bottom left of the canvas (screen spec §2.1): −, the zoom, + and Fit. It repeats
 * the toolbar for pointer users near the canvas.
 * @returns The control group.
 */
export function ZoomControls(): ReactNode {
  const { t } = useTranslation();
  const flow = useReactFlow();
  const { zoom } = useViewport();
  return (
    <div className="wf-zoom" role="group" aria-label={t(`${K}.canvas.zoomControls`)}>
      <IconButton
        label={t(`${K}.toolbar.zoomOut`)}
        icon={ZoomOut}
        tooltipPlacement="top"
        disabled={zoom <= MIN_ZOOM}
        onClick={() => void flow.zoomOut()}
      />
      <ZoomValue />
      <IconButton label={t(`${K}.toolbar.zoomIn`)} icon={ZoomIn} tooltipPlacement="top" disabled={zoom >= MAX_ZOOM} onClick={() => void flow.zoomIn()} />
      <IconButton label={t(`${K}.toolbar.fit`)} icon={Maximize} tooltipPlacement="top" onClick={() => void flow.fitView(FIT_OPTIONS)} />
    </div>
  );
}
