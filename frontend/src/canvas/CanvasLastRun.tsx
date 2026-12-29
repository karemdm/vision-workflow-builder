import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Eraser } from "lucide-react";
import { formatBytes } from "../common/format/formatters";
import { Button } from "../common/ui/Button";
import { Dialog } from "../common/ui/Dialog";
import { useToast } from "../common/ui/ToastContext";
import { BlockStateChip } from "../pipeline/BlockStateChip";
import type { BlockStateEntry } from "../pipeline/pipelineStateApi";
import type { RunRow } from "../pipeline/runFilesApi";
import { ClearAllDialog, DeleteRunFilesDialog } from "../pipeline/RunFileDialogs";
import { RunFiles, type DeletableFiles } from "../pipeline/RunFiles";
import { RunsTable } from "../pipeline/RunsTable";
import { fileErrorText, formatWhen, runName, runNumber } from "../pipeline/runText";
import { useBlockRunsPage, useClearAllTemporary, useRunFileAction, useRunPager, useRunTotals, useRunsFollowState } from "../pipeline/useBlockRuns";
import { useBlockState } from "../pipeline/usePipeline";
import { keyLine } from "./canvasText";

/** Props of {@link CanvasLastRun}. */
export interface CanvasLastRunProps {
  projectId: string;
  blockId: string;
  /** The block's title on the canvas. */
  title: string;
  /** Names a block of the canvas by id, for the dependents of a run. */
  blockTitle: (id: string) => string;
}

/** The run whose files are shown, with its number in the history. */
interface ShownRun {
  run: RunRow;
  number: number | null;
}

/** The open delete dialog. */
interface DeleteRequest extends ShownRun {
  files: DeletableFiles;
}

/**
 * The block's state, what it last said (why it needs a run, why it failed, or its key count) and when it last ran.
 * @param props - The block state, when known.
 * @returns The summary.
 */
function LastRunSummary({ entry }: { entry: BlockStateEntry | undefined }): ReactNode {
  const { t, i18n } = useTranslation();
  if (entry === undefined) {
    return null;
  }
  const line = keyLine(entry, t);
  const finished = entry.last_run?.finished_at ?? null;
  return (
    <div className="canvas-last-run__summary">
      <BlockStateChip state={entry.state} progress={entry.progress} />
      {line !== "" && <p>{line}</p>}
      <p className="canvas-last-run__when">{finished === null ? t("canvas.lastRun.never") : t("canvas.lastRun.when", { date: formatWhen(finished, i18n.language) })}</p>
    </div>
  );
}

/**
 * The block total and Clear temporary files of all runs, which asks first and leaves out a run still going.
 * @param props - The project, the block and its title.
 * @returns The total line.
 */
function BlockTotal({ projectId, blockId, title }: { projectId: string; blockId: string; title: string }): ReactNode {
  const { t, i18n } = useTranslation();
  const { showToast } = useToast();
  const totals = useRunTotals(projectId, blockId);
  const clearAll = useClearAllTemporary(projectId);
  const [asking, setAsking] = useState(false);
  if (totals.data === undefined) {
    return null;
  }
  const { bytes, clearable, clearableBytes } = totals.data;
  const close = (): void => {
    setAsking(false);
    clearAll.reset();
  };
  const confirm = (): void =>
    clearAll.mutate(clearable, {
      onSuccess: (freed) => {
        showToast(t("canvas.lastRun.cleared", { size: formatBytes(freed, i18n.language) }), "success");
        close();
      },
    });
  return (
    <div className="canvas-last-run__total">
      <p>{t("canvas.lastRun.blockTotal", { size: formatBytes(bytes, i18n.language) })}</p>
      {clearable.length > 0 && (
        <Button icon={Eraser} onClick={() => setAsking(true)}>
          {t("canvas.lastRun.clearAll.button", { size: formatBytes(clearableBytes, i18n.language) })}
        </Button>
      )}
      {asking && <ClearAllDialog title={t("canvas.lastRun.clearAll.title", { block: title })} runs={clearable} onConfirm={confirm} onClose={close} busy={clearAll.isPending} error={clearAll.error} />}
    </div>
  );
}

/**
 * The Last run panel of the selected block (screen spec project-canvas §6.2): its state and last run, the files of
 * the run picked in the history (the newest by default) with Clear and the delete dialogs, the block total with Clear
 * temporary files of all runs, and the history ten runs a page. It follows the block state, so a run that starts or
 * ends shows at once. The panel mounts again for another block, so its page and picked run start afresh.
 * @param props - The project, the block and how blocks are named.
 * @returns The panel body.
 */
export function CanvasLastRun({ projectId, blockId, title, blockTitle }: CanvasLastRunProps): ReactNode {
  const { t, i18n } = useTranslation();
  const { showToast } = useToast();
  const entry = useBlockState(projectId, blockId).data;
  useRunsFollowState(projectId, entry === undefined ? undefined : `${entry.state}|${entry.last_run?.id ?? ""}|${entry.active_run_id ?? ""}`);
  const pager = useRunPager();
  const page = useBlockRunsPage(projectId, blockId, pager.cursor);
  const clear = useRunFileAction(projectId);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<DeleteRequest | null>(null);
  const rows = page.data?.items ?? [];
  const numberAt = (index: number): number | null => (page.data === undefined ? null : runNumber(page.data.total, page.data.total_is_estimate, pager.offset + index));
  const index = pickedId === null ? (pager.offset === 0 ? 0 : -1) : rows.findIndex((row) => row.id === pickedId);
  const shown: ShownRun | null = index >= 0 && rows[index] !== undefined ? { run: rows[index], number: numberAt(index) } : null;
  const nameOf = (item: ShownRun): string => runName(item.run, item.number, t, i18n.language);
  const onClear = (run: RunRow): void =>
    clear.mutate(
      { run, action: "clear-tmp" },
      {
        onSuccess: (after) => showToast(t("canvas.lastRun.cleared", { size: formatBytes(run.bytes_tmp - after.bytes_tmp, i18n.language) }), "success"),
        onError: (error) => showToast(fileErrorText(error, t), "warning"),
      },
    );
  const next = page.data?.next_cursor ?? null;
  return (
    <div className="canvas-last-run">
      <LastRunSummary entry={entry} />
      {shown !== null && (
        <RunFiles run={shown.run} name={nameOf(shown)} busy={clear.isPending} onClear={onClear} onDelete={(_run, files) => setDeleting({ ...shown, files })} />
      )}
      <BlockTotal projectId={projectId} blockId={blockId} title={title} />
      <RunsTable
        page={page.data}
        offset={pager.offset}
        selectedId={shown?.run.id ?? null}
        onSelect={(run) => setPickedId(run.id)}
        hasPrevious={pager.hasPrevious}
        onPrevious={pager.previous}
        onNext={next === null ? undefined : () => pager.next(next, rows.length)}
        failed={page.isError && page.data === undefined}
        onRetry={() => void page.refetch()}
      />
      {deleting !== null && (
        <DeleteRunFilesDialog
          projectId={projectId}
          run={deleting.run}
          name={nameOf(deleting)}
          files={deleting.files}
          block={title}
          blockTitle={blockTitle}
          onClose={() => setDeleting(null)}
          onDeleted={(bytes) => showToast(t("canvas.lastRun.deleted", { size: formatBytes(bytes, i18n.language) }), "success")}
        />
      )}
    </div>
  );
}

/** Props of {@link CanvasLastRunSheet}. */
export interface CanvasLastRunSheetProps extends CanvasLastRunProps {
  open: boolean;
  onClose: () => void;
  /** Whether the screen is a phone: the sheet takes the whole screen and has a Back button. */
  phone: boolean;
}

/**
 * The Last run of a block in a sheet, where there is no side panel (screen spec project-canvas §4.4 and §8.3): a bottom
 * sheet on larger screens, the whole screen on a phone with **Back to the blocks** under it besides the header's ×.
 * On a phone the header stays pinned while the content scrolls, Back takes the whole width and the heading takes the
 * focus on open. The dialog returns the focus to what opened it.
 * @param props - Open, Close, whether it is a phone, the project, the block and how blocks are named.
 * @returns The sheet, or nothing while closed.
 */
export function CanvasLastRunSheet({ open, onClose, phone, ...block }: CanvasLastRunSheetProps): ReactNode {
  const { t } = useTranslation();
  const back = phone ? (
    <Button icon={ArrowLeft} onClick={onClose}>
      {t("canvas.lastRun.back")}
    </Button>
  ) : undefined;
  return (
    <Dialog open={open} onClose={onClose} title={t("canvas.lastRun.title")} description={block.title} variant={phone ? "fullscreen" : "sheet"} footer={back} focusTitle={phone}>
      {open && <CanvasLastRun {...block} />}
    </Dialog>
  );
}
