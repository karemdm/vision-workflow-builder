import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { MapPinOff } from "lucide-react";
import { ButtonLink } from "../components/Button";
import { EmptyState } from "../components/EmptyState";
import { PageHeader } from "./PageHeader";

/**
 * The 404 screen: the address does not match any screen.
 * @returns The screen.
 */
export function NotFoundPage(): ReactNode {
  const { t } = useTranslation();
  return (
    <div className="page">
      <PageHeader title={t("errors.notFound.title")} purpose={t("errors.notFound.purpose")} />
      <EmptyState
        icon={MapPinOff}
        message={t("errors.notFound.empty")}
        action={
          <ButtonLink variant="primary" to="/">
            {t("errors.goToProjects")}
          </ButtonLink>
        }
        link={{ label: t("activity.title"), to: "/activity" }}
      />
    </div>
  );
}
