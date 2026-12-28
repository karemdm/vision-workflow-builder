import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Eraser } from "lucide-react";
import { formatBytes } from "../common/format/formatters";
import { Button } from "../common/ui/Button";
import { useToast } from "../common/ui/ToastContext";
import { ClearAllDialog } from "../pipeline/RunFileDialogs";
import { useClearAllTemporary, useProjectStorage, useRunTotals, useRunsFollowState } from "../pipeline/useBlockRuns";
import type { BlockStateEntry } from "../pipeline/pipelineStateApi";
import { usePipelineState } from "../pipeline/usePipeline";

/**
 * A text that changes when a block run starts or ends: each block's state and last run.
 * @param blocks - The block states, or undefined while they load.
 * @returns The text, or undefined while the states load.
 */
export function runSignature(blocks: Readonly<Record<string, BlockStateEntry>> | undefined): string | undefined {
  return blocks === undefined ? undefined : Object.values(blocks).map((entry) => `${entry.state}:${entry.last_run?.id ?? ""}`).join(",");
}

/**
 * Asks before clearing the temporary files of every block: it reads the project's runs when it opens, leaves out a
 * run still going, and says how much it freed.
 * @param props - The project and the close handler.
 * @returns The dialog.
 */
function ClearProjectDialog({ projectId, onClose }: { projectId: string; onClose: () => void }): ReactNode {
  const { t, i18n } = useTranslation();
  const { showToast } = useToast();
  const totals = useRunTotals(projectId, undefined);
  const clearAll = useClearAllTemporary(projectId);
  const runs = totals.data?.clearable;
  const confirm = (): void =>
    clearAll.mutate(runs ?? [], {
      onSuccess: (freed) => {
        showToast(t("canvas.lastRun.cleared", { size: formatBytes(freed, i18n.language) }), "success");
        onClose();
      },
    });
  return <ClearAllDialog title={t("canvas.lastRun.project.clearTitle")} runs={runs} onConfirm={confirm} onClose={onClose} busy={clearAll.isPending} error={clearAll.error ?? totals.error} />;
}

/**
 * The project's disk use when no block is selected (screen spec project-canvas §4.5): inputs, outputs, temporary
 * files and items with their total, and Clear temporary files of all blocks when there are any. It reads them again
 * when a block run starts or ends.
 * @param props - The project.
 * @returns The section.
 */
export function CanvasProjectFiles({ projectId }: { projectId: string }): ReactNode {
  const { t, i18n } = useTranslation();
  const storage = useProjectStorage(projectId);
  const blocks = usePipelineState(projectId).data?.blocks;
  useRunsFollowState(projectId, runSignature(blocks));
  const [asking, setAsking] = useState(false);
  const size = (bytes: number): string => formatBytes(bytes, i18n.language);
  if (storage.isError) {
    return (
      <div className="runs-table__error">
        <p>{t("canvas.lastRun.project.loadError")}</p>
        <Button onClick={() => void storage.refetch()}>{t("common.retry")}</Button>
      </div>
    );
  }
  if (storage.data === undefined) {
    return <p className="runs-table__note">{t("common.loading")}</p>;
  }
  const { bytes_input, bytes_output, bytes_tmp, bytes_items } = storage.data;
  const lines = [
    [t("canvas.lastRun.project.items"), bytes_items],
    [t("canvas.lastRun.project.inputs"), bytes_input],
    [t("canvas.lastRun.project.outputs"), bytes_output],
    [t("canvas.lastRun.tmp"), bytes_tmp],
  ] as const;
  return (
    <section className="run-files" aria-label={t("canvas.lastRun.project.title")}>
      <h3 className="run-files__title">{t("canvas.lastRun.project.title")}</h3>
      <ul className="run-files__lines">
        {lines.map(([label, bytes]) => (
          <li key={label} className="run-files__line">
            <span className="run-files__label">{label}</span>
            <span className="run-files__value">{size(bytes)}</span>
          </li>
        ))}
      </ul>
      <p>{t("canvas.lastRun.project.total", { size: size(bytes_input + bytes_output + bytes_tmp + bytes_items) })}</p>
      {bytes_tmp > 0 && (
        <Button icon={Eraser} onClick={() => setAsking(true)}>
          {t("canvas.lastRun.project.clearAll", { size: size(bytes_tmp) })}
        </Button>
      )}
      {asking && <ClearProjectDialog projectId={projectId} onClose={() => setAsking(false)} />}
    </section>
  );
}
