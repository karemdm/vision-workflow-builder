import type { RouteObject } from "react-router";
import type { PageId } from "../navigation/pages";
import { RedirectToBlock } from "../stage/RedirectToBlock";

/**
 * Old stage pages retired by the project pipeline (10-project-pipeline §9, 12-ui-conventions §5): their content
 * returns as block screens, so their URLs go to the canvas. The pages that moved into a block (Import, Predict, the
 * workflow editor) get their redirect in the PR that moves them.
 */
export const RETIRED_PAGES: readonly PageId[] = [
  "labelAnnotate",
  "labelAnnotateItem",
  "labelReview",
  "labelNext",
  "trainRuns",
  "trainRun",
  "trainDatasets",
  "trainDataset",
  "results",
  "deployExport",
  "dataQuality",
  "dataItem",
  "dataVideo",
];

/** The old URLs that go to the canvas (`replace`), relative to `/p/:pid`; the table of 12 §5. */
export const CANVAS_REDIRECT_PATHS: readonly string[] = ["label/*", "train/*", "results", "deploy/export", "data/quality", "data/items/*", "data/videos/*"];

/** The redirect routes of the retired stage pages. */
export const STAGE_REDIRECTS: RouteObject[] = CANVAS_REDIRECT_PATHS.map((path) => ({ path, element: <RedirectToBlock /> }));
