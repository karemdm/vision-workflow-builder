import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router";
import { Tabs } from "../components/Tabs";
import { buildPageTabs } from "../navigation/pageTabs";
import { useProjectId } from "../navigation/useProjectId";
import { PageHeader } from "../pages/PageHeader";
import { NewPredictionForm } from "./NewPredictionForm";
import { RunsList } from "./RunsList";

/**
 * The Runs page of Predict (batch): the new-prediction form and the paged list of past runs (screen spec §4.1).
 * @returns The screen.
 */
export function PredictPage(): ReactNode {
  const { t } = useTranslation();
  const projectId = useProjectId() ?? "";
  const { search } = useLocation();
  const tabs = buildPageTabs("deployPredict", { pid: projectId }, search, t);
  return (
    <div className="page predict-page">
      <PageHeader title={t("pages.deployPredict.title")} purpose={t("pages.deployPredict.purpose")} />
      <Tabs label={t("common.sections")} items={tabs.pathTabs} />
      <NewPredictionForm key={projectId} projectId={projectId} />
      <RunsList projectId={projectId} />
    </div>
  );
}
