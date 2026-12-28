import type { ReactNode } from "react";
import type { RouteObject } from "react-router";
import type { PageId } from "../navigation/pages";
import { TaskPage } from "./TaskPage";
import { TasksPage } from "./TasksPage";

/** Screens of the Data pages that replace the catalog placeholders, by page id (Import is a block screen now). */
export const DATA_ELEMENTS: Partial<Record<PageId, ReactNode>> = {
  dataItems: <TasksPage key="dataItems" />,
};

/** Data routes that are not in the page catalog (the detail of a task). */
export const DATA_EXTRA_ROUTES: RouteObject[] = [{ path: "data/tasks/:taskId", element: <TaskPage /> }];
