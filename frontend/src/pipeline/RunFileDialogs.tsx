import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { ImpactDialog, type ImpactBody } from "../common/dialogs/ImpactDialog";
import { formatBytes } from "../common/format/formatters";
import type { RunDependent, RunRow } from "./runFilesApi";
import type { DeletableFiles } from "./RunFiles";
import { fileErrorText } from "./runText";
import { useRunDependents, useRunFileAction } from "./useBlockRuns";

/** Props of {@link DeleteRunFilesDialog}. */
export interface DeleteRunFilesDialogProps {
  projectId: string;
  run: RunRow;
  /** The run's name ("run #4"). */
  name: string;
  files: DeletableFiles;
  /** The title of the block that ran. */
  block: string;
  /** Names a block of the canvas by id. */
  blockTitle: (id: string) => string;
  onClose: () => void;
  /** Called with the freed size after the server deleted the files, before the dialog closes. */
  onDeleted: (bytes: number) => void;
}

/**
 * Names the blocks that read a run, each once, in a sentence list.
 * @param dependents - The reading runs.
 * @param blockTitle - Names a block by id.
 * @param language - Interface language code.
 * @returns For example "Evaluate and Predict 2", or an empty text.
 */
export function dependentNames(dependents: readonly RunDependent[], blockTitle: (id: string) => string, language: string): string {
  const ids = [...new Set(dependents.flatMap((dependent) => (dependent.block_id === null ? [] : [dependent.block_id])))];
  return new Intl.ListFormat(language, { type: "conjunction" }).format(ids.map(blockTitle));
}

/**
 * The text of the delete dialog: what goes and its size, who reads it and will need a run, and that the run row and
 * its fingerprints stay. Deleting input files says the run can no longer be repeated exactly.
 * @param files - Output or input files.
 * @param bytes - Their size.
 * @param readers - The names of the blocks that read the output.
 * @param t - The translation function.
 * @param language - Interface language code.
 * @returns The body for the impact dialog.
 */
export function deleteBody(files: DeletableFiles, bytes: number, readers: string, t: TFunction, language: string): ImpactBody {
  const size = formatBytes(bytes, language);
  const recover = t("canvas.lastRun.delete.lineage");
  if (files === "input") {
    return { summary: t("canvas.lastRun.delete.inputBody", { size }), recover };
  }
  return {
    summary: readers === "" ? t("canvas.lastRun.delete.outputAlone", { size }) : t("canvas.lastRun.delete.outputBody", { size, blocks: readers }),
    recover,
  };
}

/**
 * Delete output files and Delete input files (screen spec project-canvas §6.3): the output dialog reads the blocks
 * that use the run first, then asks; a refusal (the run or a reader runs, the output is the project's data, a file is
 * open) stays in the dialog with its reason.
 * @param props - The run, the files, the names and the handlers.
 * @returns The dialog.
 */
export function DeleteRunFilesDialog({ projectId, run, name, files, block, blockTitle, onClose, onDeleted }: DeleteRunFilesDialogProps): ReactNode {
  const { t, i18n } = useTranslation();
  const output = files === "output";
  const dependents = useRunDependents(projectId, output ? run.id : null);
  const remove = useRunFileAction(projectId);
  const bytes = output ? run.bytes_output : run.bytes_input;
  const ready = !output || dependents.data !== undefined;
  const readers = dependents.data === undefined ? "" : dependentNames(dependents.data, blockTitle, i18n.language);
  const confirm = (): void => {
    remove.mutate(
      { run, action: output ? "delete-output" : "delete-input" },
      {
        onSuccess: () => {
          onDeleted(bytes);
          onClose();
        },
      },
    );
  };
  return (
    <ImpactDialog
      title={t(output ? "canvas.lastRun.delete.outputTitle" : "canvas.lastRun.delete.inputTitle", { block, run: name })}
      confirmLabel={t(output ? "canvas.lastRun.delete.confirmOutput" : "canvas.lastRun.delete.confirmInput")}
      onConfirm={confirm}
      onClose={onClose}
      loading={output && dependents.isPending}
      body={ready ? deleteBody(files, bytes, readers, t, i18n.language) : null}
      loadError={dependents.isError ? t("canvas.lastRun.delete.dependentsError") : null}
      onRetry={() => void dependents.refetch()}
      busy={remove.isPending}
      failure={remove.error === null ? null : fileErrorText(remove.error, t)}
    />
  );
}

/** Props of {@link ClearAllDialog}. */
export interface ClearAllDialogProps {
  title: string;
  /** The finished runs that have temporary files, or undefined while they are read. */
  runs: readonly RunRow[] | undefined;
  onConfirm: () => void;
  onClose: () => void;
  busy: boolean;
  /** The error of the last try, if any. */
  error: unknown;
}

/**
 * Asks before clearing the temporary files of several runs: how many runs and how much it frees; a run that is still
 * going is left out. The button waits while the runs are read.
 * @param props - The title, the runs and the handlers.
 * @returns The dialog.
 */
export function ClearAllDialog({ title, runs, onConfirm, onClose, busy, error }: ClearAllDialogProps): ReactNode {
  const { t, i18n } = useTranslation();
  const size = formatBytes(
    (runs ?? []).reduce((sum, run) => sum + run.bytes_tmp, 0),
    i18n.language,
  );
  return (
    <ImpactDialog
      title={title}
      confirmLabel={t("canvas.lastRun.clearAll.confirm")}
      onConfirm={onConfirm}
      onClose={onClose}
      loading={runs === undefined}
      body={runs === undefined ? null : { summary: t("canvas.lastRun.clearAll.body", { count: runs.length, size }), recover: t("canvas.lastRun.clearAll.skipped") }}
      busy={busy}
      failure={error === null || error === undefined ? null : fileErrorText(error, t)}
    />
  );
}
