import type { TFunction } from "i18next";
import type { TabItem } from "../common/ui/Tabs";
import { getPage, pageHref, tabsOfGroup, type PageId } from "./pages";

/**
 * Builds the path tabs of a page from its tab group, the page itself marked current.
 * @param id - The page id.
 * @param t - The translation function.
 * @returns The tabs; none when the page has no group.
 */
export function buildPageTabs(id: PageId, t: TFunction): TabItem[] {
  const { tabGroup } = getPage(id);
  return tabGroup === undefined
    ? []
    : tabsOfGroup(tabGroup).map((tabId) => ({
        id: tabId,
        label: t(`pages.${tabId}.tab`),
        to: pageHref(tabId),
        current: tabId === id,
      }));
}
