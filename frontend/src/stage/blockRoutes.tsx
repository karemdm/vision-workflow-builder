import type { RouteObject } from "react-router";
import { BLOCK_ROUTE } from "./blockPaths";
import { BlockLanding, BlockScreen } from "./BlockScreen";

/** The block screen routes inside a project: the landing on the default tab, and one tab with what follows it. */
export const BLOCK_ROUTES: RouteObject[] = [
  { path: BLOCK_ROUTE, element: <BlockLanding /> },
  { path: `${BLOCK_ROUTE}/:tab/*`, element: <BlockScreen /> },
];
