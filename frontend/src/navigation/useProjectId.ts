import { useMatch } from "react-router";

/**
 * Reads the project id from the URL, from any component (also those above the project route).
 * @returns The project id, or undefined outside a project.
 */
export function useProjectId(): string | undefined {
  const match = useMatch("/p/:pid/*");
  return match?.params.pid;
}
