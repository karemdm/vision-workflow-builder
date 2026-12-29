import { Activity, Database, type LucideIcon, Settings, Workflow } from "lucide-react";
import { fillPath } from "./paths";

/** The entries of the project sidebar (12-ui-conventions §5): Canvas, Data, Activity and Project settings. */
export type ProjectNavId = "canvas" | "data" | "activity" | "settings";

/** The entries that are pages of the project (Activity opens the drawer instead). */
export type ProjectPageId = Exclude<ProjectNavId, "activity">;

/** One entry of the project sidebar, and the phone bottom bar. */
export interface ProjectNavItem {
  id: ProjectNavId;
  icon: LucideIcon;
  /** The i18n key of its label. */
  labelKey: string;
  /** The i18n key of a shorter label for the narrow phone bottom bar, when the label does not fit there. */
  shortLabelKey?: string;
  /** The first path segments inside `/p/:pid` it is current on, child routes included; empty for Activity. */
  segments: readonly string[];
}

/** The entries, in order; the first segment of a page entry is its own path. */
export const PROJECT_NAV: readonly ProjectNavItem[] = [
  { id: "canvas", icon: Workflow, labelKey: "nav.canvas", segments: ["canvas", "blocks"] },
  { id: "data", icon: Database, labelKey: "nav.data", segments: ["data"] },
  { id: "activity", icon: Activity, labelKey: "activity.title", segments: [] },
  { id: "settings", icon: Settings, labelKey: "nav.settings", shortLabelKey: "nav.settingsShort", segments: ["settings"] },
];

/**
 * The URL of a project page of the sidebar.
 * @param projectId - The project.
 * @param id - The page entry.
 * @param hash - An in-page anchor without "#", such as `models` on Project settings.
 * @returns The absolute path, such as "/p/demo/data".
 */
export function projectPageHref(projectId: string, id: ProjectPageId, hash?: string): string {
  const path = fillPath(`/p/:pid/${id}`, { pid: projectId });
  return hash === undefined ? path : `${path}#${hash}`;
}

/**
 * Finds the entry that is current on a path: the one owning the first segment after `/p/:pid`, so a block screen
 * highlights Canvas.
 * @param pathname - The location path.
 * @returns The entry id, or undefined outside a project or on an unknown screen.
 */
export function currentProjectNav(pathname: string): ProjectNavId | undefined {
  const segment = /^\/p\/[^/]+\/([^/]+)/.exec(pathname)?.[1];
  return PROJECT_NAV.find((item) => segment !== undefined && item.segments.includes(segment))?.id;
}
