/**
 * The starters of the Prediction steps empty state (stage-predict.md §4.4, issue 142): the server's workflow templates
 * (`GET /workflow-templates`), opened as an unsaved first draft of the item graph.
 */
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "../../../api/client";
import { retryUnlessRefused } from "../../../common/query/paging";
import type { DocumentNode, WorkflowDocument, WorkflowVersion } from "../../../inference-graph/workflowApi";
import { UNSAVED_NUMBER } from "../../../inference-graph/workflowVersions";

/** A template node as the server stores it: only the id and the block are sure to be there. */
type TemplateNode = Pick<DocumentNode, "id" | "block"> & Partial<DocumentNode>;

/** A workflow template of the server (`WorkflowTemplateResponse`), with the fields a starter uses. */
export interface StepsStarter {
  id: string;
  /** Position in the catalog, ascending. */
  order: number;
  /** Whether the template is the recommended starting point. */
  recommended: boolean;
  /** The template's workflow document. */
  document: Omit<WorkflowDocument, "nodes"> & { nodes: TemplateNode[] };
  /** Whether every block of the template is registered on this server. */
  available: boolean;
}

/** Query key of the starters, the same for every project. */
export const STARTERS_KEY = ["workflow", "templates"] as const;

/**
 * Loads the workflow templates.
 * @returns Every template, ordered by `order`.
 */
export async function listStarters(): Promise<StepsStarter[]> {
  const catalog = await apiRequest<{ items: StepsStarter[] }>("/workflow-templates");
  return [...catalog.items].sort((a, b) => a.order - b.order);
}

/**
 * Loads the starters this server can use, once per session: they only change with a release.
 * @returns The query; its data holds the available starters in catalog order.
 */
export function useStarters() {
  return useQuery({
    queryKey: STARTERS_KEY,
    queryFn: listStarters,
    staleTime: Infinity,
    retry: retryUnlessRefused,
    select: (items: StepsStarter[]) => items.filter((item) => item.available),
  });
}

/**
 * The editor document of a starter: every node gets the fields a saved document has (no params, no class set yet,
 * no position, so the editor tidies it).
 * @param starter - The starter.
 * @returns The document.
 */
export function starterDocument(starter: StepsStarter): WorkflowDocument {
  const nodes = starter.document.nodes.map(({ id, block, params, class_set, ui }) => ({ id, block, params: params ?? {}, class_set: class_set ?? null, ui: ui ?? {} }));
  return { schema_version: starter.document.schema_version, nodes, edges: starter.document.edges };
}

/**
 * The unsaved first draft the editor opens: number {@link UNSAVED_NUMBER}, so it is never read-only and its save
 * creates version 1.
 * @param projectId - The project.
 * @param document - The starter's document.
 * @returns The version-shaped draft.
 */
export function unsavedVersion(projectId: string, document: WorkflowDocument): WorkflowVersion {
  return { id: "", project_id: projectId, number: UNSAVED_NUMBER, content_hash: "", note: null, created_at: "", document };
}
