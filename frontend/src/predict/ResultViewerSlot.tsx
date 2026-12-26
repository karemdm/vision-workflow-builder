import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { ScanSearch } from "lucide-react";
import { EmptyState } from "../components/EmptyState";
import { RESULT_PARAMS } from "./ResultsGrid";

/**
 * Where the result viewer of the open item goes (screen spec §4.2). The viewer itself arrives in a later step (§12,
 * F4); until then the region says which item is open, or asks to pick one.
 * @returns The region.
 */
export function ResultViewerSlot(): ReactNode {
  const { t } = useTranslation();
  const titleId = useId();
  const [params] = useSearchParams();
  const item = params.get(RESULT_PARAMS.item);
  return (
    <section className="predict-viewer" aria-labelledby={titleId}>
      <h2 id={titleId} className="data-subtitle">
        {t("predict.viewer.title")}
      </h2>
      <EmptyState icon={ScanSearch} size="inline" message={t(item === null ? "predict.viewer.none" : "predict.viewer.later")} />
    </section>
  );
}
