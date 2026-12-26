import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router";
import { ArrowLeft, Rocket } from "lucide-react";
import { EmptyState } from "../components/EmptyState";
import { Tabs } from "../components/Tabs";
import { buildPageTabs } from "../navigation/pageTabs";
import { useProjectId } from "../navigation/useProjectId";
import { PageHeader } from "../pages/PageHeader";
import { predictPaths } from "./predictPaths";

/**
 * The detail of one run. Its progress, results and viewer arrive in later steps (screen spec §12, F3 and F4); until
 * then the page names itself and leads back to the runs.
 * @returns The screen.
 */
export function RunDetailPage(): ReactNode {
  const { t } = useTranslation();
  const projectId = useProjectId() ?? "";
  const { search } = useLocation();
  const tabs = buildPageTabs("deployPredict", { pid: projectId }, search, t);
  const runs = predictPaths.runs(projectId);
  return (
    <div className="page predict-page">
      <Link className="link predict-back" to={runs}>
        <ArrowLeft aria-hidden="true" className="predict-back__icon" />
        {t("predict.detail.back")}
      </Link>
      <PageHeader title={t("predict.detail.title")} purpose={t("predict.detail.purpose")} />
      <Tabs label={t("common.sections")} items={tabs.pathTabs} />
      <EmptyState icon={Rocket} message={t("predict.detail.later")} link={{ label: t("predict.detail.back"), to: runs }} />
    </div>
  );
}
