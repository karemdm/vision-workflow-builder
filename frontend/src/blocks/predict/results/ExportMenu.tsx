import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, Download } from "lucide-react";
import { exportUrl } from "./runResultsApi";

/** Props of {@link ExportMenu}. */
export interface ExportMenuProps {
  runId: string;
  /** Whether the run still goes on, so the exports hold only the items finished so far. */
  live: boolean;
}

const K = "blocks.predict.results.export";

/**
 * The Export menu of a run (spec §4.3, predict.md §5.6): the whole run as CSV or JSON Lines, streamed as plain
 * downloads. While the run goes on it says the files hold the items finished so far. The files of one image are in the
 * viewer.
 * @param props - The run and whether it goes on.
 * @returns The disclosure menu.
 */
export function ExportMenu({ runId, live }: ExportMenuProps): ReactNode {
  const { t } = useTranslation();
  return (
    <details className="predict-export">
      <summary className="btn predict-export__button">
        <Download aria-hidden="true" className="predict-export__icon" />
        {t(`${K}.button`)}
        <ChevronDown aria-hidden="true" className="predict-export__icon" />
      </summary>
      <div className="predict-export__menu">
        <a className="link" href={exportUrl(runId, "csv")} download>
          {t(`${K}.csv`)}
        </a>
        <a className="link" href={exportUrl(runId, "jsonl")} download>
          {t(`${K}.jsonl`)}
        </a>
        {live && <p className="data-muted">{t(`${K}.soFar`)}</p>}
      </div>
    </details>
  );
}
