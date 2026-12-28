/**
 * The tabs of the project-wide Data page (stage-data.md §5.0): Tasks (the default, and the tab of a task's detail) and
 * Images. Each tab is a path, so refresh and Back keep it; the Measure set tab comes with slice 2.
 */
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Tabs } from "../common/ui/Tabs";
import { dataPaths } from "./dataPaths";

/** The tabs of the Data page, in display order. */
export const DATA_TABS = ["tasks", "images"] as const;

/** One tab of the Data page. */
export type DataTab = (typeof DATA_TABS)[number];

/** Props of {@link DataTabs}. */
export interface DataTabsProps {
  projectId: string;
  /** The tab on screen. */
  current: DataTab;
}

/**
 * The Tasks and Images tabs of the Data page.
 * @param props - The project and the tab on screen.
 * @returns The tab navigation.
 */
export function DataTabs({ projectId, current }: DataTabsProps): ReactNode {
  const { t } = useTranslation();
  const items = DATA_TABS.map((id) => ({
    id,
    label: t(`data.page.tabs.${id}`),
    to: id === "tasks" ? dataPaths.tasks(projectId) : dataPaths.images(projectId),
    current: id === current,
  }));
  return <Tabs label={t("data.page.tabsLabel")} items={items} />;
}
