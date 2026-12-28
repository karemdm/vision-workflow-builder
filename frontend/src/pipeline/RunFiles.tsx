/**
 * The files of one block run (screen spec project-canvas §6.2, decision 12): Input, Output and Temporary files with
 * their sizes and what can be done to each. The line layout (name, size, action) is adapted from karemdm/continuous-learning
 * (Apache-2.0), `web/static/js/components/storage-card.js`.
 */
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Eraser, Trash2 } from "lucide-react";
import { formatBytes } from "../common/format/formatters";
import { Button } from "../common/ui/Button";
import { isActiveRun, type RunRow } from "./runFilesApi";
import "./RunFiles.css";

/** The files a person may delete from a run, each behind its dependents dialog. */
export type DeletableFiles = "output" | "input";

/** Props of {@link RunFiles}. */
export interface RunFilesProps {
  run: RunRow;
  /** The run's name ("run #4"). */
  name: string;
  onClear: (run: RunRow) => void;
  onDelete: (run: RunRow, files: DeletableFiles) => void;
  /** True while a removal is sent: the buttons wait. */
  busy: boolean;
}

/**
 * One kind of file: its name, its size or a word, and its action.
 * @param props - The texts and the action.
 * @returns The line.
 */
function FileLine({ label, value, action }: { label: string; value: string; action?: ReactNode }): ReactNode {
  return (
    <li className="run-files__line">
      <span className="run-files__label">{label}</span>
      <span className="run-files__value">{value}</span>
      {action}
    </li>
  );
}

/**
 * The output line's value: its size, or "output deleted" once it went.
 * @param run - The run.
 * @param size - The formatted size.
 * @param t - The translation function.
 * @returns The text.
 */
function outputValue(run: RunRow, size: string, t: (key: string) => string): string {
  return run.state === "output_removed" ? t("canvas.lastRun.removed") : size;
}

/**
 * The files of a run with Clear (temporary files), Delete output files and, under Advanced, Delete input files. A
 * run that has not finished says its files wait for its end; an output that is the project's data (Import) has no
 * size and no delete. Clear does not ask: slice 1 runs cannot resume, so nothing is lost.
 * @param props - The run, its name, the handlers and the busy flag.
 * @returns The files section.
 */
export function RunFiles({ run, name, onClear, onDelete, busy }: RunFilesProps): ReactNode {
  const { t, i18n } = useTranslation();
  const titleId = useId();
  const size = (bytes: number): string => formatBytes(bytes, i18n.language);
  const active = isActiveRun(run);
  const waiting = busy ? true : undefined;
  const canDeleteOutput = !active && run.state === "done" && run.bytes_output > 0;
  const canClear = !active && run.bytes_tmp > 0;
  const canDeleteInput = !active && run.bytes_input > 0;
  return (
    <section className="run-files" aria-labelledby={titleId}>
      <h3 id={titleId} className="run-files__title">
        {t("canvas.lastRun.files", { run: name })}
      </h3>
      <ul className="run-files__lines">
        <FileLine label={t("canvas.lastRun.input")} value={size(run.bytes_input)} />
        <FileLine
          label={t("canvas.lastRun.output")}
          value={outputValue(run, size(run.bytes_output), t)}
          action={
            canDeleteOutput && (
              <Button variant="ghost" icon={Trash2} aria-disabled={waiting} onClick={() => !busy && onDelete(run, "output")}>
                {t("canvas.lastRun.deleteOutput")}
              </Button>
            )
          }
        />
        <FileLine
          label={t("canvas.lastRun.tmp")}
          value={run.bytes_tmp > 0 ? size(run.bytes_tmp) : t("canvas.lastRun.noTmp")}
          action={
            canClear && (
              <Button variant="ghost" icon={Eraser} aria-disabled={waiting} onClick={() => !busy && onClear(run)}>
                {t("canvas.lastRun.clear")}
              </Button>
            )
          }
        />
      </ul>
      {active && <p className="run-files__note">{t("canvas.lastRun.runActive")}</p>}
      {canDeleteInput && (
        <details className="run-files__advanced">
          <summary>{t("canvas.lastRun.advanced")}</summary>
          <Button variant="ghost" icon={Trash2} aria-disabled={waiting} onClick={() => !busy && onDelete(run, "input")}>
            {t("canvas.lastRun.deleteInput")}
          </Button>
        </details>
      )}
    </section>
  );
}
