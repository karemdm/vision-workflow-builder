import type { ReactNode } from "react";
import { Outlet, useLoaderData } from "react-router";
import type { ProjectRouteData } from "../app/projectLoader";
import { BottomBar } from "./BottomBar";
import { MainRegion } from "./MainRegion";
import { Sidebar } from "./Sidebar";

/**
 * Layout of the screens of a project: stage sidebar, content and, on phones, the bottom bar.
 * @returns The layout.
 */
export function ProjectLayout(): ReactNode {
  const { projectId } = useLoaderData<ProjectRouteData>();
  return (
    <div className="project-layout">
      <Sidebar projectId={projectId} />
      <MainRegion>
        <Outlet />
      </MainRegion>
      <BottomBar projectId={projectId} />
    </div>
  );
}
