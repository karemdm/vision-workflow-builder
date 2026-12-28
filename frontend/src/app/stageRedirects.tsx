import type { RouteObject } from "react-router";
import { RedirectKeepingLocation } from "./RedirectKeepingLocation";
import { RedirectToBlock } from "../stage/RedirectToBlock";

/**
 * Old stage pages retired by the project pipeline (10-project-pipeline §9, 12-ui-conventions §5): their content
 * returns as block screens, so their URLs go to the canvas. The pages that moved into a block (Import, Predict, the
 * workflow editor) have their redirect in {@link IMPORT_REDIRECT} and {@link BLOCK_REDIRECTS}. These are the old URLs
 * that go to the canvas (`replace`), relative to `/p/:pid`; the table of 12 §5.
 */
export const CANVAS_REDIRECT_PATHS: readonly string[] = ["label/*", "train/*", "results", "deploy/export", "data/quality", "data/items/*", "data/videos/*"];

/** The old Import page goes to the Import tab of the first Import block, or to the canvas when there is none. */
export const IMPORT_REDIRECT: RouteObject = { path: "data/import", element: <RedirectToBlock type="import_data" tab="import" /> };

/**
 * The old URLs that moved into a block screen (`replace`), relative to `/p/:pid`. The rest of the old Predict path
 * follows the tab; `/workflow*` (editor, Versions, Test on a sample) goes to Prediction steps, keeping the query (`?v=`).
 */
export const BLOCK_REDIRECTS: RouteObject[] = [
  { path: "deploy/predict/*", element: <RedirectToBlock type="predict" tab="results" keepRest /> },
  { path: "workflow/*", element: <RedirectToBlock type="predict" tab="graph" /> },
];

/** The redirect routes of the retired stage pages and of the pages that moved into a block. */
export const STAGE_REDIRECTS: RouteObject[] = [...CANVAS_REDIRECT_PATHS.map((path) => ({ path, element: <RedirectToBlock /> })), IMPORT_REDIRECT, ...BLOCK_REDIRECTS];


/**
 * The Models page and a model's page are a slice-2 route (12-ui-conventions §5): until then they go to the Models
 * section of Project settings (`replace`), whatever follows `models/`.
 */
export const MODELS_REDIRECTS: RouteObject[] = [{ path: "models/*", element: <RedirectKeepingLocation to="../settings" hash="models" /> }];
