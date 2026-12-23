import { data, type LoaderFunctionArgs } from "react-router";
import { isProjectId } from "../navigation/paths";

/** Data of the project route. */
export interface ProjectRouteData {
  projectId: string;
}

/**
 * Loader of /p/:pid. Until the projects API exists it only checks the id shape; a bad id is a 404 that the
 * route's error element shows as "project not found".
 * @param args - Loader arguments with the route params.
 * @returns The project id.
 * @throws A 404 response when the id cannot be a project id.
 */
export function projectLoader({ params }: Pick<LoaderFunctionArgs, "params">): ProjectRouteData {
  const { pid } = params;
  if (!isProjectId(pid)) {
    // eslint-disable-next-line @typescript-eslint/only-throw-error -- React Router expects a thrown data response
    throw data(null, { status: 404 });
  }
  return { projectId: pid };
}
