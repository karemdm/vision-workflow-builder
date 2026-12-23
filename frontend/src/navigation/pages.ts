import {
  Activity,
  BarChart3,
  Boxes,
  Database,
  FileVideo,
  FlaskConical,
  FolderKanban,
  FolderPlus,
  GitBranch,
  HeartPulse,
  Image,
  Layers,
  LayoutDashboard,
  ListTodo,
  type LucideIcon,
  Package,
  PenTool,
  Rocket,
  ScanSearch,
  Settings,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  Upload,
  Workflow,
} from "lucide-react";
import { fillPath, type PathParams } from "./paths";

/** Groups of pages shown as path tabs (one sidebar entry, several tabs). */
export type TabGroupId = "workflow" | "data" | "label" | "train" | "deploy" | "appSettings";

/** Tabs kept in a query parameter, such as ?tab=metrics. */
export interface QueryTabs {
  param: string;
  ids: readonly string[];
}

/** One screen of 01-product §3. Texts are the i18n keys `pages.<id>.*`. */
export interface PageDef {
  scope: "app" | "project";
  /** Route path relative to the scope root ("/" or "/p/:pid"); "" is the index. */
  path: string;
  icon: LucideIcon;
  tabGroup?: TabGroupId;
  /** Page id of the tab this page highlights, when it is not a tab itself (a detail page). */
  tabOf?: string;
  queryTabs?: QueryTabs;
  /** Where the empty-state primary action goes; without it the action says it arrives later. */
  actionTo?: string;
  /** Where the empty-state link goes. */
  linkTo: string;
}

const P = "/p/:pid";

/** Every placeholder screen of the shell. */
export const PAGES = {
  projects: { scope: "app", path: "", icon: FolderKanban, actionTo: "/projects/new", linkTo: "/p/sample" },
  setup: { scope: "app", path: "setup", icon: Sparkles, actionTo: "/", linkTo: "/settings/health" },
  wizard: {
    scope: "app",
    path: "projects/new",
    icon: FolderPlus,
    queryTabs: { param: "step", ids: ["basics", "template", "classes", "review"] },
    linkTo: "/",
  },
  appSettings: { scope: "app", path: "settings", icon: Settings, tabGroup: "appSettings", linkTo: "/settings/health" },
  systemHealth: { scope: "app", path: "settings/health", icon: HeartPulse, tabGroup: "appSettings", linkTo: "/settings" },
  overview: { scope: "project", path: "", icon: LayoutDashboard, actionTo: `${P}/workflow`, linkTo: `${P}/data/import` },
  workflowEditor: { scope: "project", path: "workflow", icon: Workflow, tabGroup: "workflow", linkTo: `${P}/workflow/versions` },
  workflowVersions: {
    scope: "project",
    path: "workflow/versions",
    icon: GitBranch,
    tabGroup: "workflow",
    actionTo: `${P}/workflow`,
    linkTo: `${P}/workflow/test`,
  },
  workflowTest: { scope: "project", path: "workflow/test", icon: FlaskConical, tabGroup: "workflow", linkTo: `${P}/workflow` },
  dataItems: {
    scope: "project",
    path: "data",
    icon: Database,
    tabGroup: "data",
    actionTo: `${P}/data/import`,
    linkTo: `${P}/data/quality`,
  },
  dataImport: {
    scope: "project",
    path: "data/import",
    icon: Upload,
    tabGroup: "data",
    queryTabs: { param: "step", ids: ["source", "settings", "confirm"] },
    linkTo: `${P}/data`,
  },
  dataQuality: { scope: "project", path: "data/quality", icon: ScanSearch, tabGroup: "data", linkTo: `${P}/data` },
  dataItem: {
    scope: "project",
    path: "data/items/:itemId",
    icon: Image,
    tabGroup: "data",
    tabOf: "dataItems",
    actionTo: `${P}/label/annotate/:itemId`,
    linkTo: `${P}/data`,
  },
  dataVideo: {
    scope: "project",
    path: "data/videos/:videoId",
    icon: FileVideo,
    tabGroup: "data",
    tabOf: "dataItems",
    linkTo: `${P}/data`,
  },
  labelAnnotate: {
    scope: "project",
    path: "label/annotate",
    icon: PenTool,
    tabGroup: "label",
    actionTo: `${P}/label/next`,
    linkTo: `${P}/label/review`,
  },
  labelAnnotateItem: {
    scope: "project",
    path: "label/annotate/:itemId",
    icon: PenTool,
    tabGroup: "label",
    tabOf: "labelAnnotate",
    linkTo: `${P}/data`,
  },
  labelReview: { scope: "project", path: "label/review", icon: ListTodo, tabGroup: "label", linkTo: `${P}/label/annotate` },
  labelNext: {
    scope: "project",
    path: "label/next",
    icon: Sparkles,
    tabGroup: "label",
    actionTo: `${P}/label/annotate`,
    linkTo: `${P}/label/review`,
  },
  trainRuns: { scope: "project", path: "train", icon: TrendingUp, tabGroup: "train", linkTo: `${P}/train/datasets` },
  trainRun: {
    scope: "project",
    path: "train/runs/:runId",
    icon: Activity,
    tabGroup: "train",
    tabOf: "trainRuns",
    linkTo: `${P}/train`,
  },
  trainDatasets: { scope: "project", path: "train/datasets", icon: Layers, tabGroup: "train", linkTo: `${P}/train` },
  trainDataset: {
    scope: "project",
    path: "train/datasets/:dsId",
    icon: Layers,
    tabGroup: "train",
    tabOf: "trainDatasets",
    linkTo: `${P}/train/datasets`,
  },
  results: {
    scope: "project",
    path: "results",
    icon: BarChart3,
    queryTabs: { param: "tab", ids: ["metrics", "errors", "compare"] },
    linkTo: `${P}/models`,
  },
  models: {
    scope: "project",
    path: "models",
    icon: Boxes,
    queryTabs: { param: "tab", ids: ["versions", "import"] },
    actionTo: `${P}/train`,
    linkTo: `${P}/models?tab=import`,
  },
  modelVersion: { scope: "project", path: "models/:modelId", icon: Package, linkTo: `${P}/models` },
  deployPredict: { scope: "project", path: "deploy/predict", icon: Rocket, tabGroup: "deploy", linkTo: `${P}/deploy/export` },
  deployExport: {
    scope: "project",
    path: "deploy/export",
    icon: Package,
    tabGroup: "deploy",
    queryTabs: { param: "tab", ids: ["dataset", "model", "workflow", "archive"] },
    linkTo: `${P}/deploy/predict`,
  },
  projectSettings: { scope: "project", path: "settings", icon: SlidersHorizontal, linkTo: P },
} as const satisfies Record<string, PageDef>;

/** Id of one placeholder screen. */
export type PageId = keyof typeof PAGES;

/** Every page id, in catalog order. */
export const PAGE_IDS = Object.keys(PAGES) as PageId[];

/**
 * Reads a page definition with its full type.
 * @param id - The page id.
 * @returns The definition.
 */
export function getPage(id: PageId): PageDef {
  return PAGES[id];
}

/**
 * Builds the absolute path template of a page, such as "/p/:pid/data".
 * @param id - The page id.
 * @returns The template with its ":name" segments.
 */
export function pageTemplate(id: PageId): string {
  const page = getPage(id);
  const root = page.scope === "app" ? "" : P;
  return page.path === "" ? root || "/" : `${root}/${page.path}`;
}

/**
 * Builds the concrete path of a page.
 * @param id - The page id.
 * @param params - Route parameters such as pid.
 * @returns The absolute path.
 */
export function pageHref(id: PageId, params: PathParams): string {
  return fillPath(pageTemplate(id), params);
}

/**
 * Lists the pages of a tab group that are tabs themselves (detail pages are left out).
 * @param group - The tab group.
 * @returns The page ids, in catalog order.
 */
export function tabsOfGroup(group: TabGroupId): PageId[] {
  return PAGE_IDS.filter((id) => {
    const page = getPage(id);
    return page.tabGroup === group && page.tabOf === undefined;
  });
}
