import type { RouteObject } from "react-router";
import { RedirectKeepingLocation } from "../app/RedirectKeepingLocation";
import { ImagesPage } from "./ImagesPage";
import { TaskPage } from "./TaskPage";
import { TasksPage } from "./TasksPage";

/**
 * The routes of the project-wide Data page (stage-data.md §5.0): `/p/:pid/data` opens its default Tasks tab, keeping
 * the query string; then the Tasks and Images tabs and the detail of a task (its URL kept). Import is a block screen.
 */
export const DATA_ROUTES: RouteObject[] = [
  { path: "data", element: <RedirectKeepingLocation to="tasks" /> },
  { path: "data/tasks", element: <TasksPage /> },
  { path: "data/images", element: <ImagesPage /> },
  { path: "data/tasks/:taskId", element: <TaskPage /> },
];
