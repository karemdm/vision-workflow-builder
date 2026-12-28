import { HeartPulse, type LucideIcon, Settings, Sparkles } from "lucide-react";

/** Groups of pages shown as path tabs (several pages, one tab row). */
export type TabGroupId = "appSettings";

/** One app screen that is still a placeholder. Texts are the i18n keys `pages.<id>.*`. */
export interface PageDef {
  /** Route path relative to "/". */
  path: string;
  icon: LucideIcon;
  tabGroup?: TabGroupId;
  /** Where the empty-state primary action goes; without it the action says it arrives later. */
  actionTo?: string;
  /** Where the empty-state link goes. */
  linkTo: string;
}

/** The app screens that are still placeholders: setup and the app settings without a screen of their own. */
export const PAGES = {
  setup: { path: "setup", icon: Sparkles, actionTo: "/", linkTo: "/settings/health" },
  appSettings: { path: "settings", icon: Settings, tabGroup: "appSettings", linkTo: "/settings/health" },
  systemHealth: { path: "settings/health", icon: HeartPulse, tabGroup: "appSettings", linkTo: "/settings" },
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
 * Builds the absolute path of a page, such as "/settings/health".
 * @param id - The page id.
 * @returns The path.
 */
export function pageHref(id: PageId): string {
  return `/${getPage(id).path}`;
}

/**
 * Lists the pages of a tab group, in catalog order.
 * @param group - The tab group.
 * @returns The page ids.
 */
export function tabsOfGroup(group: TabGroupId): PageId[] {
  return PAGE_IDS.filter((id) => getPage(id).tabGroup === group);
}
