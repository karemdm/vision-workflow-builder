import type { ReactNode } from "react";
import type { PageId } from "../../navigation/pages";
import { SettingsPage } from "./SettingsPage";

/** Screens of Project settings that replace the catalog placeholders, by page id. */
export const SETTINGS_ELEMENTS: Partial<Record<PageId, ReactNode>> = {
  projectSettings: <SettingsPage key="projectSettings" />,
};
