import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { FolderX } from "lucide-react";
import { ButtonLink } from "../components/Button";
import { EmptyState } from "../components/EmptyState";
import { MainRegion } from "../layout/MainRegion";
import { PageHeader } from "./PageHeader";

/**
 * The "project not found or archived" screen, shown by the project route when its loader fails with 404.
 * @returns The screen.
 */
export function ProjectNotFoundPage(): ReactNode {
  const { t } = useTranslation();
  return (
    <MainRegion>
      <div className="page">
        <PageHeader title={t("errors.projectNotFound.title")} purpose={t("errors.projectNotFound.purpose")} />
        <EmptyState
          icon={FolderX}
          message={t("errors.projectNotFound.empty")}
          action={
            <ButtonLink variant="primary" to="/">
              {t("errors.goToProjects")}
            </ButtonLink>
          }
          link={{ label: t("errors.projectNotFound.newProject"), to: "/projects/new" }}
        />
      </div>
    </MainRegion>
  );
}
