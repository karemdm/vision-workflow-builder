import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useParams } from "react-router";
import { Button, ButtonLink } from "../components/Button";
import { EmptyState } from "../components/EmptyState";
import { Tabs } from "../components/Tabs";
import { useToast } from "../components/ToastContext";
import { buildPageTabs } from "../navigation/pageTabs";
import { getPage, type PageId } from "../navigation/pages";
import { fillPath } from "../navigation/paths";
import { PageHeader } from "./PageHeader";

/** Props of {@link PlaceholderPage}. */
export interface PlaceholderPageProps {
  pageId: PageId;
}

/**
 * A screen of the shell before its feature exists: title, purpose, URL-driven tabs and the empty state with one
 * primary action and one link.
 * @param props - The page id of the catalog.
 * @returns The screen.
 */
export function PlaceholderPage({ pageId }: PlaceholderPageProps): ReactNode {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const params = useParams();
  const { search } = useLocation();
  const page = getPage(pageId);
  const tabs = buildPageTabs(pageId, params, search, t);
  const actionLabel = t(`pages.${pageId}.action`);
  const action =
    page.actionTo === undefined ? (
      <Button variant="primary" onClick={() => showToast(t("common.later"))}>
        {actionLabel}
      </Button>
    ) : (
      <ButtonLink variant="primary" to={fillPath(page.actionTo, params)}>
        {actionLabel}
      </ButtonLink>
    );
  return (
    <div className="page">
      <PageHeader title={t(`pages.${pageId}.title`)} purpose={t(`pages.${pageId}.purpose`)} />
      {tabs.pathTabs.length > 0 && <Tabs label={t("common.sections")} items={tabs.pathTabs} />}
      {tabs.queryTabs.length > 0 && <Tabs label={t("common.views")} items={tabs.queryTabs} />}
      <EmptyState
        icon={page.icon}
        message={t(`pages.${pageId}.empty`)}
        action={action}
        link={{ label: t(`pages.${pageId}.link`), to: fillPath(page.linkTo, params) }}
      />
    </div>
  );
}
