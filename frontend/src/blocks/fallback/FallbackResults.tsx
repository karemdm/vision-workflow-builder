import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { FileQuestion } from "lucide-react";
import { EmptyState } from "../../common/ui/EmptyState";

/**
 * The Results view of a block without its own UI: one sentence saying there is no results view yet.
 * @returns The note.
 */
export function FallbackResults(): ReactNode {
  const { t } = useTranslation();
  return <EmptyState size="inline" icon={FileQuestion} message={t("blocks.fallback.noResults")} />;
}
