import { NODE_WIDTH, buildGraph, nodeHeight } from "./graphModel";
import type { BlockType, WorkflowDocument } from "./workflowApi";

/**
 * Where blocks go on the canvas (screen spec §4.1, split from graphEdit): the snap grid, and the search for a free
 * spot that keeps one grid step between blocks, for added and duplicated blocks.
 */

/** Grid that dropped and moved blocks snap to, in canvas units. */
export const GRID = 8;

/**
 * Step of the search for a free spot (a block added where another one already is, a duplicate), and the gap kept
 * between a new block and the others (one grid step, screen spec §4.1).
 */
export const ADD_OFFSET = 24;

/** A point on the canvas. */
export interface Point {
  x: number;
  y: number;
}

/**
 * Snaps a point to the grid.
 * @param point - The point.
 * @returns The nearest grid point.
 */
export function snap(point: Point): Point {
  return { x: Math.round(point.x / GRID) * GRID, y: Math.round(point.y / GRID) * GRID };
}

/** The box a block takes on the canvas. */
export interface Box extends Point {
  width: number;
  height: number;
}

/**
 * Tells whether two boxes overlap or come closer than a gap.
 * @param a - One box.
 * @param b - The other box.
 * @param gap - The space that must stay between them.
 * @returns True when they share some area or are less than `gap` apart.
 */
function crowds(a: Box, b: Box, gap: number): boolean {
  return a.x < b.x + b.width + gap && b.x < a.x + a.width + gap && a.y < b.y + b.height + gap && b.y < a.y + a.height + gap;
}

/**
 * The boxes of the blocks of a document.
 * @param document - The document.
 * @param catalog - The block catalog (the height of a block depends on its ports).
 * @returns The box of each node, by node id.
 */
export function blockBoxes(document: WorkflowDocument, catalog: readonly BlockType[]): Map<string, Box> {
  return new Map(buildGraph(document, catalog).nodes.map((view) => [view.id, { x: view.x, y: view.y, width: NODE_WIDTH, height: nodeHeight(view) }]));
}

/** How many rings of {@link ADD_OFFSET} steps {@link freeSpot} searches around the wished spot. */
const SEARCH_RINGS = 40;

/**
 * Lists the grid steps on one square ring around a point, below and right first, so ties go there.
 * @param ring - The ring (0 is the point itself).
 * @returns The steps (dx, dy) whose larger coordinate is `ring`.
 */
function ringSteps(ring: number): Point[] {
  const steps: Point[] = [];
  for (let dy = ring; dy >= -ring; dy -= 1) {
    for (let dx = ring; dx >= -ring; dx -= 1) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) === ring) {
        steps.push({ x: dx, y: dy });
      }
    }
  }
  return steps;
}

/**
 * Finds a free spot for a box near a point: the point itself, else the nearest spot on a 24-unit grid around it where
 * the box keeps a 24-unit gap from every taken box (below and to the right win ties), so it stays close to where it was
 * asked for. A ring holds no spot nearer than ring × 24, so the search stops once one is nearer than that. Past the
 * search range it walks down and right until it is free.
 * @param taken - The boxes already on the canvas.
 * @param point - The wished top-left corner.
 * @param size - The width and height of the box to place.
 * @returns The spot, snapped to the grid.
 */
export function nearestFree(taken: readonly Box[], point: Point, size: { width: number; height: number }): Point {
  const free = (spot: Point): boolean => !taken.some((box) => crowds(box, { ...spot, ...size }, ADD_OFFSET));
  const start = snap(point);
  let best: Point | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let ring = 0; ring <= SEARCH_RINGS && ring * ADD_OFFSET < bestDistance; ring += 1) {
    for (const step of ringSteps(ring)) {
      const spot = { x: start.x + step.x * ADD_OFFSET, y: start.y + step.y * ADD_OFFSET };
      const distance = Math.hypot(step.x, step.y) * ADD_OFFSET;
      if (distance < bestDistance && free(spot)) {
        best = spot;
        bestDistance = distance;
      }
    }
  }
  let spot = best ?? start;
  for (; !free(spot); spot = { x: spot.x + ADD_OFFSET, y: spot.y + ADD_OFFSET });
  return spot;
}

/**
 * Finds a free spot for a new block near a point (screen spec §4.1): the nearest one that keeps one grid step (24
 * units) between its box and every other block, so blocks never sit flush against each other.
 * @param document - The document.
 * @param catalog - The block catalog (the height of a block depends on its ports).
 * @param point - The wished spot.
 * @param block - The block to place.
 * @returns The spot, snapped to the grid.
 */
export function freeSpot(document: WorkflowDocument, catalog: readonly BlockType[], point: Point, block: BlockType): Point {
  const height = nodeHeight({ inputs: block.inputs, outputs: block.outputs, classSet: block.class_slot ? [] : null });
  return nearestFree([...blockBoxes(document, catalog).values()], point, { width: NODE_WIDTH, height });
}

/**
 * The smallest box around some boxes.
 * @param boxes - The boxes (at least one).
 * @returns The box around them.
 */
export function boundingBox(boxes: readonly Box[]): Box {
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}
