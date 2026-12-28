import type { ReactNode } from "react";
import type { RouteObject } from "react-router";
import { RedirectKeepingLocation } from "../app/RedirectKeepingLocation";
import type { PageId } from "../navigation/pages";
import { ImagesPage } from "./ImagesPage";
import { TaskPage } from "./TaskPage";
import { TasksPage } from "./TasksPage";

/**
 * Screens of the Data pages that replace the catalog placeholders, by page id: `/p/:pid/data` opens the default Tasks
 * tab of the project-wide Data page (stage-data.md §5.0), keeping its query string. Import is a block screen now.
 */
export const DATA_ELEMENTS: Partial<Record<PageId, ReactNode>> = {
  dataItems: <RedirectKeepingLocation key="dataItems" to="tasks" />,
};

/** Data routes that are not in the page catalog: the Tasks and Images tabs and the detail of a task (its URL kept). */
export const DATA_EXTRA_ROUTES: RouteObject[] = [
  { path: "data/tasks", element: <TasksPage /> },
  { path: "data/images", element: <ImagesPage /> },
  { path: "data/tasks/:taskId", element: <TaskPage /> },
];
