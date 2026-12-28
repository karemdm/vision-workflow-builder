/**
 * The import progress card of stage-data.md §6 ("Importing"): while the block's run is queued or running, its state
 * chip, the bar and "Canceling is safe…"; after a run, what it did (Show the tasks) or why it failed. It follows the
 * block state of the live events, not the activity, since the import is a block run. Moved from
 * `data/ImportProgress.tsx`; the card and its copy follow CL `import-card.js`
 * (adapted from karemdm/continuous-learning (Apache-2.0)).
 */
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ListChecks } from "lucide-react";
import { ButtonLink } from "../../common/ui/Button";
import { BlockStateChip } from "../../pipeline/BlockStateChip";
import type { BlockStateEntry } from "../../pipeline/pipelineStateApi";
import { importTabHref } from "./importPaths";

/** Props of {@link ImportProgress}. */
export interface ImportProgressProps {
  projectId: string;
  blockId: string;
  /** The block's state, when known. */
  entry: BlockStateEntry | undefined;
  /** Whether the outcome of the last run is shown too (the Import tab), or only a run in progress. */
  outcome?: boolean;
}

/**
 * Tells whether the block has a run on its way.
 * @param entry - The block's state.
 * @returns True while a run is queued, waiting or running.
 */
export function isImporting(entry: BlockStateEntry | undefined): boolean {
  return entry !== undefined && entry.active_run_id !== null;
}

/**
 * The outcome of the last finished run: done with a link to the tasks, or the reason it did not finish.
 * @param props - The project, the block and its state.
 * @returns The note, or nothing before the first run.
 */
function LastOutcome({ projectId, blockId, entry }: { projectId: string; blockId: string; entry: BlockStateEntry }): ReactNode {
  const { t, i18n } = useTranslation();
  const last = entry.last_run;
  if (last === null) {
    return null;
  }
  if (last.state === "done") {
    return (
      <div className="data-alert import-tab__done" role="status">
        <p>{t("blocks.import.lastDone")}</p>
        <ButtonLink icon={ListChecks} to={importTabHref(projectId, blockId, "tasks")}>
          {t("blocks.import.showTasks")}
        </ButtonLink>
      </div>
    );
  }
  const error = last.error;
  const key = error === null ? "" : `canvas.runErrors.${error.code}`;
  const reason = error === null ? t("blocks.import.lastFailed") : i18n.exists(key) ? t(key, { ...error.params, block: "" }) : error.message;
  return (
    <div className="data-alert" role="alert">
      <p>{reason}</p>
    </div>
  );
}

/**
 * The progress card of an Import block's run, or the outcome of its last run.
 * @param props - The project, the block, its state and whether the outcome is shown.
 * @returns The card, or nothing.
 */
export function ImportProgress({ projectId, blockId, entry, outcome = false }: ImportProgressProps): ReactNode {
  const { t } = useTranslation();
  if (entry === undefined) {
    return null;
  }
  if (!isImporting(entry)) {
    return outcome ? <LastOutcome projectId={projectId} blockId={blockId} entry={entry} /> : null;
  }
  return (
    <section className="data-step" role="status" aria-label={t("import.progress.title")}>
      <h2 className="data-section__title">{t("import.progress.title")}</h2>
      <p>
        <BlockStateChip state={entry.state} progress={entry.progress} />
      </p>
      <progress className="data-progress" max={1} value={entry.progress ?? undefined} aria-label={t("import.progress.bar")} />
      <p className="data-muted">{t("blocks.import.cancelSafe")}</p>
    </section>
  );
}
