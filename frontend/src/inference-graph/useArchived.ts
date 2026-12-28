import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { projectKeys, useProject } from "../projects/useProjects";

/**
 * The project's archived state: the project's own, or what a refused save said (refreshed from the server then).
 * @param projectId - The project.
 * @returns Whether the project is archived, and the callback of a save refused as archived.
 */
export function useArchived(projectId: string): { archived: boolean; onArchived: () => void } {
  const client = useQueryClient();
  const [refused, setRefused] = useState(false);
  const archived = useProject(projectId).data?.archived === true || refused;
  const onArchived = (): void => {
    setRefused(true);
    void client.invalidateQueries({ queryKey: projectKeys.detail(projectId) });
  };
  return { archived, onArchived };
}
