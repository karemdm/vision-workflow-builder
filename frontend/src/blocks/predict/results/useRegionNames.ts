import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { retryUnlessRefused } from "../../../common/query/paging";
import type { ProjectClass } from "../../../projects/projectsApi";
import { buildGraph } from "../../../inference-graph/graphModel";
import { nodeTitle } from "../../../inference-graph/nodeText";
import { useBlockCatalog, workflowKeys } from "../../../inference-graph/useWorkflow";
import { getWorkflowVersion, type BlockType } from "../../../inference-graph/workflowApi";

/** What the viewer names regions and steps with. */
export interface RegionNames {
  /** The title of each node of the run's workflow version (empty for a run without one, such as the implicit graph). */
  titles: ReadonlyMap<string, string>;
  catalog: readonly BlockType[];
  /** The colour of each project class that has one. */
  colours: ReadonlyMap<string, string>;
}

/**
 * Loads what names the steps and colours the classes of a run: the node titles of its workflow version, the block
 * catalog and the project class colours.
 * @param projectId - The project.
 * @param version - The workflow version the run used, or null when it used none.
 * @param classes - The project classes.
 * @returns The names; empty until loaded.
 */
export function useRegionNames(projectId: string, version: number | null, classes: readonly ProjectClass[]): RegionNames {
  const { t } = useTranslation();
  const catalog = useBlockCatalog().data;
  const saved = useQuery({
    queryKey: workflowKeys.version(projectId, version),
    queryFn: () => getWorkflowVersion(projectId, version),
    enabled: version !== null,
    retry: retryUnlessRefused,
  }).data;
  return useMemo(() => {
    const blocks = catalog ?? [];
    const nodes = saved === undefined || version === null ? [] : buildGraph(saved.document, blocks).nodes;
    return {
      titles: new Map(nodes.map((node) => [node.id, nodeTitle(node, t)])),
      catalog: blocks,
      colours: new Map(classes.flatMap((item) => (item.color === null ? [] : [[item.id, item.color] as const]))),
    };
  }, [catalog, saved, version, classes, t]);
}
