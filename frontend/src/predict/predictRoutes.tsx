import type { ReactNode } from "react";
import type { RouteObject } from "react-router";
import type { PageId } from "../navigation/pages";
import { PredictPage } from "./PredictPage";
import { RunDetailPage } from "./RunDetailPage";
import { RUN_ROUTE } from "./predictPaths";

/** Screens of Predict that replace the catalog placeholders, by page id. */
export const PREDICT_ELEMENTS: Partial<Record<PageId, ReactNode>> = {
  deployPredict: <PredictPage key="deployPredict" />,
};

/** Predict routes that are not in the page catalog (the detail of a run). */
export const PREDICT_EXTRA_ROUTES: RouteObject[] = [{ path: RUN_ROUTE, element: <RunDetailPage /> }];
