import type { ReactNode } from "react";
import { Outlet } from "react-router";
import { MainRegion } from "./MainRegion";

/**
 * Layout of the screens outside a project (projects, setup, wizard, activity, app settings): no sidebar.
 * @returns The layout.
 */
export function AppLayout(): ReactNode {
  return (
    <MainRegion>
      <Outlet />
    </MainRegion>
  );
}
