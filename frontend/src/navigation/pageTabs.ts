import type { TFunction } from "i18next";
import type { TabItem } from "../components/Tabs";
import { getPage, pageHref, tabsOfGroup, type PageId } from "./pages";
import { pickTab, withSearchParam, type PathParams } from "./paths";

/** The two tab rows a page can have: path tabs of its group and query tabs of the page. */
export interface PageTabs {
  pathTabs: TabItem[];
  queryTabs: TabItem[];
  /** The current query tab, or undefined when the page has none. */
  currentQueryTab: string | undefined;
}

/**
 * Builds the tabs of a page from the URL, so refresh and Back restore the selected tab.
 * @param id - The page id.
 * @param params - Route parameters (pid, itemId...).
 * @param search - The current query string.
 * @param t - The translation function.
 * @returns Path tabs, query tabs and the current query tab.
 */
export function buildPageTabs(id: PageId, params: PathParams, search: string, t: TFunction): PageTabs {
  const page = getPage(id);
  const highlighted = page.tabOf ?? id;
  const pathTabs: TabItem[] =
    page.tabGroup === undefined
      ? []
      : tabsOfGroup(page.tabGroup).map((tabId) => ({
          id: tabId,
          label: t(`pages.${tabId}.tab`),
          to: pageHref(tabId, params),
          current: tabId === highlighted,
        }));
  const { queryTabs } = page;
  if (queryTabs === undefined) {
    return { pathTabs, queryTabs: [], currentQueryTab: undefined };
  }
  const current = pickTab(new URLSearchParams(search).get(queryTabs.param), queryTabs.ids);
  return {
    pathTabs,
    currentQueryTab: current,
    queryTabs: queryTabs.ids.map((tab) => ({
      id: tab,
      label: t(`pages.${id}.tabs.${tab}`),
      to: { search: withSearchParam(search, queryTabs.param, tab) },
      current: tab === current,
    })),
  };
}
