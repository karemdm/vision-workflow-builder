import type { ReactNode } from "react";
import { captionInk, hiddenByScore, regionCaption, regionColour, UNBOXED_SOURCES, type ScoreFormat } from "./regionText";
import type { Region } from "./runResultsApi";

/** Props of {@link RegionOverlay}. */
export interface RegionOverlayProps {
  regions: readonly Region[];
  /** Size of the original image, the coordinate space of the boxes. */
  width: number;
  height: number;
  colours: ReadonlyMap<string, string>;
  score: ScoreFormat;
  showBoxes: boolean;
  showLabels: boolean;
  /** "Hide below score" (display only). */
  minScore: number;
  /** Index of the selected region, or null. */
  selected: number | null;
  /** Index of the region under the pointer (here or in the table), or null. */
  hovered: number | null;
  onSelect: (index: number) => void;
  onHover: (index: number | null) => void;
}

/** Caption height as a share of the image's shorter side, so captions keep their size relative to the image. */
const CAPTION_SHARE = 0.035;

/**
 * One region: a box with a halo and, when labels are on, its caption in a filled tag of the class colour, placed
 * above the box or inside when the box touches the top edge.
 * @param props - The region, its look and the handlers.
 * @returns The SVG group.
 */
function RegionShape(props: { region: Region; size: number; strong: boolean; ink: string; colour: string; caption: string | null; onSelect: () => void; onHover: (on: boolean) => void }): ReactNode {
  const { region, size, strong, colour, caption, ink } = props;
  const [x0, y0, x1, y1] = region.box;
  const stroke = size * (strong ? 0.006 : 0.004);
  const top = y0 - size < 0 ? y0 : y0 - size;
  return (
    // The drawing repeats the region table, which is the keyboard and screen reader way to the same regions.
    <g className="predict-region" onClick={props.onSelect} onPointerEnter={() => props.onHover(true)} onPointerLeave={() => props.onHover(false)} aria-hidden="true">
      <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} className="predict-region__halo" strokeWidth={stroke * 2} />
      <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} className="predict-region__box" style={{ stroke: colour }} strokeWidth={stroke} />
      {caption !== null && (
        <>
          <rect x={x0} y={top} width={caption.length * size * 0.55 + size * 0.4} height={size} style={{ fill: colour }} />
          <text x={x0 + size * 0.2} y={top + size * 0.78} fontSize={size * 0.8} style={{ fill: ink }}>
            {caption}
          </text>
        </>
      )}
    </g>
  );
}

/**
 * The regions of an item drawn over its full image (spec §6.1): one SVG in the image's pixel space, so boxes stay crisp
 * at any size. Regions under the score filter and rows drawn without a box are left out; the selected or hovered
 * region is drawn last, on top, with a thicker outline.
 * @param props - The regions, the image size, the colours, the toggles and the linked selection.
 * @returns The overlay, or nothing when boxes are off.
 */
export function RegionOverlay(props: RegionOverlayProps): ReactNode {
  const { regions, width, height, showBoxes, showLabels, minScore, selected, hovered } = props;
  if (!showBoxes) {
    return null;
  }
  const size = Math.max(8, Math.min(width, height) * CAPTION_SHARE);
  const drawn = regions.map((region, index) => ({ region, index })).filter(({ region }) => !UNBOXED_SOURCES.has(region.source) && !hiddenByScore(region, minScore));
  const strong = (index: number): boolean => index === selected || index === hovered;
  const ordered = [...drawn.filter(({ index }) => !strong(index)), ...drawn.filter(({ index }) => strong(index))];
  return (
    <svg className="predict-overlay" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid meet">
      {ordered.map(({ region, index }) => {
        const colour = regionColour(region.class_id, props.colours);
        return (
          <RegionShape
            key={region.region_id}
            region={region}
            size={size}
            strong={strong(index)}
            colour={colour}
            ink={captionInk(colour)}
            caption={showLabels ? regionCaption(region, props.score) : null}
            onSelect={() => props.onSelect(index)}
            onHover={(on) => props.onHover(on ? index : null)}
          />
        );
      })}
    </svg>
  );
}
