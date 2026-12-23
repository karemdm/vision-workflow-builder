import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { isRouteErrorResponse, useRouteError } from "react-router";
import { TriangleAlert } from "lucide-react";
import { ButtonLink } from "../components/Button";
import { EmptyState } from "../components/EmptyState";
import { MainRegion } from "../layout/MainRegion";
import { PageHeader } from "./PageHeader";
import { ProjectNotFoundPage } from "./ProjectNotFoundPage";

/**
 * Error element of the project route: a 404 is "project not found"; anything else is a generic error with a
 * way back (never a bare status code or a stack trace).
 * @returns The error screen.
 */
export function RouteErrorPage(): ReactNode {
  const { t } = useTranslation();
  const error = useRouteError();
  if (isRouteErrorResponse(error) && error.status === 404) {
    return <ProjectNotFoundPage />;
  }
  return (
    <MainRegion>
      <div className="page">
        <PageHeader title={t("errors.unexpected.title")} purpose={t("errors.unexpected.purpose")} />
        <EmptyState
          icon={TriangleAlert}
          message={t("errors.unexpected.empty")}
          action={
            <ButtonLink variant="primary" to="/">
              {t("errors.goToProjects")}
            </ButtonLink>
          }
          link={{ label: t("menu.systemHealth"), to: "/settings/health" }}
        />
      </div>
    </MainRegion>
  );
}
