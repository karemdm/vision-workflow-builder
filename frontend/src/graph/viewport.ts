import type { ReactFlowInstance } from "@xyflow/react";

/** Smallest zoom (25 %, screen spec §2.1). */
export const MIN_ZOOM = 0.25;

/** Largest zoom (200 %). */
export const MAX_ZOOM = 2;

/** Distance of one keyboard pan step, in screen pixels. */
export const PAN_STEP = 40;

/** Delay before the view is written to the URL after the last change, in milliseconds (screen spec §4.7). */
export const URL_WRITE_DELAY = 300;

/** Query parameters of the editor's URL state. */
export const PARAMS = { version: "v", zoom: "zoom", x: "x", y: "y", view: "view", dialog: "dialog" } as const;

/** The view of the canvas as kept in the URL: zoom and the canvas point at the centre of the screen. */
export interface ViewState {
  zoom: number;
  x: number;
  y: number;
}

/** A React Flow viewport: the translation of the canvas on screen and the zoom. */
export interface Transform {
  x: number;
  y: number;
  zoom: number;
}

/** A rectangle on the canvas, in canvas units. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Tells whether a rectangle lies wholly inside another (a new block inside the visible part of the canvas).
 * @param outer - The containing rectangle.
 * @param inner - The contained rectangle.
 * @returns True when no part of `inner` is outside `outer`.
 */
export function containsRect(outer: Rect, inner: Rect): boolean {
  return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;
}

/**
 * Pans the canvas so a rectangle is in view, when it is not (a new block or a copy may land off screen when its spot
 * is taken). The zoom stays.
 * @param flow - The React Flow instance.
 * @param element - The element the canvas fills.
 * @param rect - The rectangle to show, in canvas units.
 */
export function revealRect(flow: Pick<ReactFlowInstance, "screenToFlowPosition" | "setCenter" | "getZoom">, element: HTMLElement, rect: Rect): void {
  const box = element.getBoundingClientRect();
  const start = flow.screenToFlowPosition({ x: box.left, y: box.top });
  const end = flow.screenToFlowPosition({ x: box.right, y: box.bottom });
  const view = { x: start.x, y: start.y, width: end.x - start.x, height: end.y - start.y };
  if (!containsRect(view, rect)) {
    void flow.setCenter(rect.x + rect.width / 2, rect.y + rect.height / 2, { zoom: flow.getZoom() });
  }
}

/**
 * Keeps a zoom inside the allowed range.
 * @param zoom - Zoom factor (1 is 100 %).
 * @returns The clamped zoom.
 */
export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/**
 * Reads a finite number from a query parameter.
 * @param value - The raw parameter, or null when absent.
 * @returns The number, or undefined when the text is not one.
 */
function finite(value: string | null): number | undefined {
  if (value === null || value.trim() === "") {
    return undefined;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * Reads the view of the URL.
 * @param params - The query parameters.
 * @returns The view (zoom clamped), or null unless zoom, x and y are all valid numbers.
 */
export function parseView(params: URLSearchParams): ViewState | null {
  const zoom = finite(params.get(PARAMS.zoom));
  const x = finite(params.get(PARAMS.x));
  const y = finite(params.get(PARAMS.y));
  return zoom === undefined || x === undefined || y === undefined || zoom <= 0 ? null : { zoom: clampZoom(zoom), x, y };
}

/**
 * Rounds a number to 2 decimals for the URL.
 * @param value - The number.
 * @returns Its text, without trailing zeros.
 */
function short(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

/**
 * Writes a view into query parameters, keeping the others.
 * @param params - The current query parameters.
 * @param view - The view to keep.
 * @returns New parameters.
 */
export function withView(params: URLSearchParams, view: ViewState): URLSearchParams {
  const next = new URLSearchParams(params);
  next.set(PARAMS.zoom, short(view.zoom));
  next.set(PARAMS.x, short(view.x));
  next.set(PARAMS.y, short(view.y));
  return next;
}

/**
 * Removes the view from query parameters (a new graph is fitted to the screen).
 * @param params - The current query parameters.
 * @returns New parameters.
 */
export function withoutView(params: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(params);
  [PARAMS.zoom, PARAMS.x, PARAMS.y].forEach((key) => next.delete(key));
  return next;
}

/**
 * Finds the canvas point at the centre of the screen.
 * @param transform - The React Flow viewport.
 * @param width - Width of the canvas on screen.
 * @param height - Height of the canvas on screen.
 * @returns The view to keep in the URL.
 */
export function viewOf(transform: Transform, width: number, height: number): ViewState {
  return { zoom: transform.zoom, x: (width / 2 - transform.x) / transform.zoom, y: (height / 2 - transform.y) / transform.zoom };
}

/**
 * Reads the version number of the URL.
 * @param value - The raw `v` parameter, or null when absent.
 * @returns A positive integer, or null (meaning the latest version) when the value is not one.
 */
export function parseVersion(value: string | null): number | null {
  return value !== null && /^[1-9]\d{0,8}$/.test(value) ? Number(value) : null;
}

/**
 * Formats a zoom for people.
 * @param zoom - Zoom factor.
 * @param language - The interface language.
 * @returns A whole percent, such as "125 %" in the language's format.
 */
export function zoomPercent(zoom: number, language: string): string {
  return new Intl.NumberFormat(language, { style: "percent", maximumFractionDigits: 0 }).format(zoom);
}
