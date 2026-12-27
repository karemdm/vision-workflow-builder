import type { RouteObject } from "react-router";
import { CanvasPage } from "./CanvasPage";

/** The canvas route, `/p/:pid/canvas` (the redirect from `/p/:pid` is in `app/routes`). */
export const CANVAS_ROUTES: RouteObject[] = [{ path: "canvas", element: <CanvasPage /> }];
