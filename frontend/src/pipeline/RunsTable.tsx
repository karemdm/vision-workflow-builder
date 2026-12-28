import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { formatBytes } from "../common/format/formatters";
import type { Paged } from "../common/query/paging";
import { Button } from "../common/ui/Button";
import { BlockStateChip } from "./BlockStateChip";
import { BLOCK_STATES, type BlockState } from "./blockStates";
import { runBytes, type RunRow } from "./runFilesApi";
import { formatWhen, runDuration, runErrorText, runName, runNumber } from "./runText";
import "./RunFiles.css";

/** Props of {@link RunsTable}. */
export interface RunsTableProps {
  /** The page on screen, or undefined while the first one loads. */
  page: Paged<RunRow> | undefined;
  /** Rows before the page on screen, to number its runs. */
  offset: number;
  /** The run whose files are shown above the history. */
  selectedId: string | null;
  onSelect: (run: RunRow) => void;
  hasPrevious: boolean;
  onPrevious: () => void;
  /** Opens the next page; undefined on the last one. */
  onNext?: () => void;
  /** True when the history could not be read. */
  failed: boolean;
  onRetry: () => void;
}

/**
 * Tells whether a run state has a word in the block state map.
 * @param state - The run state.
 * @returns True for a known state.
 */
function isBlockState(state: string): state is BlockState {
  return (BLOCK_STATES as readonly string[]).includes(state);
}

/**
 * One run of the history: its number, state, start time, duration or error, and total size. Pressing it shows its
 * files above the history.
 * @param props - The run, its number and whether it is the one shown.
 * @returns The row.
 */
function RunsTableRow({ run, number, selected, onSelect }: { run: RunRow; number: number | null; selected: boolean; onSelect: (run: RunRow) => void }): ReactNode {
  const { t, i18n } = useTranslation();
  const name = runName(run, number, t, i18n.language);
  const detail = runErrorText(run, t) ?? runDuration(run);
  return (
    <li className="runs-table__row">
      <button type="button" className="runs-table__select" aria-pressed={selected} aria-label={t("canvas.lastRun.select", { run: name })} onClick={() => onSelect(run)}>
        <span className="runs-table__line">
          <span className="runs-table__name">{number === null ? name : t("canvas.lastRun.short", { number })}</span>
          {isBlockState(run.state) && <BlockStateChip state={run.state} />}
          <span className="runs-table__size">{formatBytes(runBytes(run), i18n.language)}</span>
        </span>
        <span className="runs-table__detail">
          {formatWhen(run.created_at, i18n.language)}
          {detail !== null && ` \u00b7 ${detail}`}
        </span>
      </button>
    </li>
  );
}

/**
 * The compact run history of a block (screen spec project-canvas §6.2): newest first, ten per page with Previous and
 * Next, each row selectable to show its files. A run whose output was deleted says so with its state word.
 * @param props - The page, its place, the selected run and the pager.
 * @returns The history.
 */
export function RunsTable({ page, offset, selectedId, onSelect, hasPrevious, onPrevious, onNext, failed, onRetry }: RunsTableProps): ReactNode {
  const { t } = useTranslation();
  const titleId = useId();
  if (failed) {
    return (
      <div className="runs-table__error">
        <p>{t("canvas.lastRun.loadError")}</p>
        <Button onClick={onRetry}>{t("common.retry")}</Button>
      </div>
    );
  }
  if (page === undefined) {
    return <p className="runs-table__note">{t("common.loading")}</p>;
  }
  return (
    <section className="runs-table" aria-labelledby={titleId}>
      <h3 id={titleId} className="run-files__title">
        {t("canvas.lastRun.history", { count: page.total })}
      </h3>
      {page.items.length === 0 ? (
        <p className="runs-table__note">{t("canvas.lastRun.historyEmpty")}</p>
      ) : (
        <ol className="runs-table__list">
          {page.items.map((run, index) => (
            <RunsTableRow key={run.id} run={run} number={runNumber(page.total, page.total_is_estimate, offset + index)} selected={run.id === selectedId} onSelect={onSelect} />
          ))}
        </ol>
      )}
      {(hasPrevious || onNext !== undefined) && (
        <nav className="runs-table__pager" aria-label={t("canvas.lastRun.pager")}>
          {hasPrevious && (
            <Button variant="ghost" icon={ChevronLeft} onClick={onPrevious}>
              {t("canvas.lastRun.previous")}
            </Button>
          )}
          {onNext !== undefined && (
            <Button variant="ghost" icon={ChevronRight} onClick={onNext}>
              {t("canvas.lastRun.next")}
            </Button>
          )}
        </nav>
      )}
    </section>
  );
}
