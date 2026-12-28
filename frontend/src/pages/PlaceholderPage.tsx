import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button, ButtonLink } from "../common/ui/Button";
import { EmptyState } from "../common/ui/EmptyState";
import { Tabs } from "../common/ui/Tabs";
import { useToast } from "../common/ui/ToastContext";
import { buildPageTabs } from "../navigation/pageTabs";
import { getPage, type PageId } from "../navigation/pages";
import { PageHeader } from "./PageHeader";

/** Props of {@link PlaceholderPage}. */
export interface PlaceholderPageProps {
  pageId: PageId;
}

/**
 * An app screen before its feature exists: title, purpose, the tabs of its group and the empty state with one primary
 * action and one link.
 * @param props - The page id of the catalog.
 * @returns The screen.
 */
export function PlaceholderPage({ pageId }: PlaceholderPageProps): ReactNode {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const page = getPage(pageId);
  const tabs = buildPageTabs(pageId, t);
  const actionLabel = t(`pages.${pageId}.action`);
  const action =
    page.actionTo === undefined ? (
      <Button variant="primary" onClick={() => showToast(t("common.later"))}>
        {actionLabel}
      </Button>
    ) : (
      <ButtonLink variant="primary" to={page.actionTo}>
        {actionLabel}
      </ButtonLink>
    );
  return (
    <div className="page">
      <PageHeader title={t(`pages.${pageId}.title`)} purpose={t(`pages.${pageId}.purpose`)} />
      {tabs.length > 0 && <Tabs label={t("common.sections")} items={tabs} />}
      <EmptyState
        icon={page.icon}
        message={t(`pages.${pageId}.empty`)}
        action={action}
        link={{ label: t(`pages.${pageId}.link`), to: page.linkTo }}
      />
    </div>
  );
}
