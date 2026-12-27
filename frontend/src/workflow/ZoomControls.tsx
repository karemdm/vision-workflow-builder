import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useReactFlow, useViewport } from "@xyflow/react";
import { Maximize, ZoomIn, ZoomOut } from "lucide-react";
import { IconButton } from "../common/ui/IconButton";
import { Tooltip, type TooltipPlacement } from "../common/ui/Tooltip";
import { COMPACT_ZOOM } from "./BlockNode";
import { K } from "./nodeText";
import { MAX_ZOOM, MIN_ZOOM, zoomPercent } from "../graph/viewport";

/** Fit options of the editor: a 32 px margin around the workflow, and never larger than 100 %. */
export const FIT_OPTIONS = { padding: "32px", maxZoom: 1 } as const;

/**
 * The current zoom as a percent, for the toolbar and the floating controls. Below 60 %, where blocks show only their
 * titles, a tooltip suggests the list view (screen spec §8.4); only then does the value take focus (named "Zoom 45 %"),
 * so keyboard users reach that hint, and only then is it a toolbar item. Above 60 % it is plain text.
 * @param props - Where the tooltip opens (aligned to the value's end in the toolbar, to its start in the canvas, so the
 * canvas never clips it), and the attributes that make it a roving toolbar item.
 * @returns The text, such as "100 %".
 */
export function ZoomValue({ placement = "bottom-end", item }: { placement?: TooltipPlacement; item?: Record<string, string | number> }): ReactNode {
  const { t, i18n } = useTranslation();
  const { zoom } = useViewport();
  const percent = zoomPercent(zoom, i18n.language);
  if (zoom >= COMPACT_ZOOM) {
    return <span className="wf-zoom__value">{percent}</span>;
  }
  return (
    <Tooltip label={t(`${K}.toolbar.zoomList`)} placement={placement}>
      {/* A value that takes focus only so its tooltip can be read from the keyboard. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <span className="wf-zoom__value" role="note" aria-label={t(`${K}.toolbar.zoom`, { percent })} tabIndex={0} {...item}>
        {percent}
      </span>
    </Tooltip>
  );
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
      <ZoomValue placement="top-start" />
      <IconButton label={t(`${K}.toolbar.zoomIn`)} icon={ZoomIn} tooltipPlacement="top" disabled={zoom >= MAX_ZOOM} onClick={() => void flow.zoomIn()} />
      <IconButton label={t(`${K}.toolbar.fit`)} icon={Maximize} tooltipPlacement="top" onClick={() => void flow.fitView(FIT_OPTIONS)} />
    </div>
  );
}
