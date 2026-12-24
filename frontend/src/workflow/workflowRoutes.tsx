import type { RouteObject } from "react-router";
import { WorkflowEditorPage } from "./WorkflowEditorPage";

/** The Workflow routes that have their real screen (Versions and Test on a sample are still placeholders). */
export const WORKFLOW_ROUTES: RouteObject[] = [{ path: "workflow", element: <WorkflowEditorPage /> }];
