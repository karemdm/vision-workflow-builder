import {
  Boxes,
  Database,
  LayoutDashboard,
  type LucideIcon,
  Rocket,
  Settings,
  Tags,
  Target,
  TrendingUp,
  Workflow,
} from "lucide-react";

/** The work stages of a project, in the order the person meets them (01-product §2). */
export type StageId =
  | "overview"
  | "workflow"
  | "data"
  | "label"
  | "train"
  | "results"
  | "models"
  | "deploy"
  | "settings";

/** One sidebar entry. */
export interface Stage {
  id: StageId;
  icon: LucideIcon;
  /** Path inside the project; "" is the overview. */
  path: string;
}

/** Sidebar entries, in order. Labels are the i18n keys `nav.<id>`. */
export const STAGES: readonly Stage[] = [
  { id: "overview", icon: LayoutDashboard, path: "" },
  { id: "workflow", icon: Workflow, path: "workflow" },
  { id: "data", icon: Database, path: "data" },
  { id: "label", icon: Tags, path: "label" },
  { id: "train", icon: TrendingUp, path: "train" },
  { id: "results", icon: Target, path: "results" },
  { id: "models", icon: Boxes, path: "models" },
  { id: "deploy", icon: Rocket, path: "deploy" },
  { id: "settings", icon: Settings, path: "settings" },
];

/**
 * Builds the URL of a stage in a project.
 * @param projectId - The project id.
 * @param stage - The stage.
 * @returns The absolute path, such as "/p/demo/data".
 */
export function stagePath(projectId: string, stage: Stage): string {
  const base = `/p/${encodeURIComponent(projectId)}`;
  return stage.path === "" ? base : `${base}/${stage.path}`;
}

/**
 * Finds a stage by id.
 * @param id - The stage id.
 * @returns The stage.
 */
export function getStage(id: StageId): Stage {
  const stage = STAGES.find((candidate) => candidate.id === id);
  if (stage === undefined) {
    throw new Error(`Unknown stage: ${id}`);
  }
  return stage;
}
