import type { RouteObject } from "react-router";
import { SettingsPage } from "./SettingsPage";

/** The route of Project settings, one page whose sections are in-page anchors (project-settings spec). */
export const SETTINGS_ROUTES: RouteObject[] = [{ path: "settings", element: <SettingsPage /> }];
