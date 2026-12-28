import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronsRight, Play, Square, X } from "lucide-react";
import { Button } from "../common/ui/Button";
import type { RunFix, RunNotice } from "./runRefusals";
import type { RunTarget } from "./useRunActions";

/** Keys of the run controls (screen spec project-canvas §8.2), for `aria-keyshortcuts`. */
export const RUN_KEYS = {
  block: "Control+Enter Meta+Enter",
  from: "Control+Shift+Enter Meta+Shift+Enter",
  all: "Control+Alt+Enter Meta+Alt+Enter",
} as const;

/** Props of {@link RunMenu}. */
export interface RunMenuProps {
  /** The one selected block, for Run block and Run from here; undefined when none or several are selected. */
  selected?: { id: string; title: string };
  /** Whether a save or a run is being started. */
  busy: boolean;
  onRun: (target: RunTarget) => void;
  /** Why the last run did not start, or null. */
  notice: RunNotice | null;
  /** Applies the fix of the notice. */
  onFix: (fix: RunFix) => void;
  onDismiss: () => void;
  /** Opens the Stop dialog; given only while a pipeline run is active. */
  onStop?: () => void;
  /** Whether Run pipeline is shown (true by default; the block screen shows only Run block and Run from here). */
  pipeline?: boolean;
}

/**
 * Why the last run did not start, with its fix (Run from the block before it, or Show me) and Dismiss.
 * @param props - The notice and its handlers.
 * @returns The notice.
 */
function RunRefusal({ notice, onFix, onDismiss }: { notice: RunNotice; onFix: (fix: RunFix) => void; onDismiss: () => void }): ReactNode {
  const { t } = useTranslation();
  const { fix } = notice;
  return (
    <div className="run-refusal" role="alert">
      <p className="run-refusal__text">{notice.message}</p>
      <div className="run-refusal__actions">
        {fix !== undefined && (
          <Button icon={fix.kind === "runFrom" ? ChevronsRight : undefined} onClick={() => onFix(fix)}>
            {fix.label}
          </Button>
        )}
        <Button variant="ghost" icon={X} onClick={onDismiss}>
          {t("common.dismiss")}
        </Button>
      </div>
    </div>
  );
}

/**
 * The run controls (screen spec project-canvas §4.1 and §7.4): Run block and Run from here for the selected block,
 * Stop… while a pipeline run is active, Run pipeline (the primary action, left out on the block screen), a polite "Starting the run…" while a save or
 * a run starts, and the reason when a run was refused. A control stays focusable with `aria-disabled` while a run starts, so its name can be read.
 * @param props - The selected block, the busy state, the run handler, the refusal with its handlers and Stop.
 * @returns The controls.
 */
export function RunMenu({ selected, busy, onRun, notice, onFix, onDismiss, onStop, pipeline = true }: RunMenuProps): ReactNode {
  const { t } = useTranslation();
  const ask = (target: RunTarget): void => {
    if (!busy) {
      onRun(target);
    }
  };
  return (
    <div className="run-menu">
      <div className="run-menu__controls" role="group" aria-label={t("canvas.run.region")}>
        {busy && (
          <span className="run-menu__status" role="status">
            {t("canvas.run.starting")}
          </span>
        )}
        {selected !== undefined && (
          <div className="run-menu__block" role="group" aria-label={t("canvas.run.blockGroup", { block: selected.title })}>
            <Button icon={Play} aria-disabled={busy} aria-keyshortcuts={RUN_KEYS.block} onClick={() => ask({ scope: "block", blockId: selected.id })}>
              {t("canvas.run.block")}
            </Button>
            <Button icon={ChevronsRight} aria-disabled={busy} aria-keyshortcuts={RUN_KEYS.from} onClick={() => ask({ scope: "from", blockId: selected.id })}>
              {t("canvas.run.fromHere")}
            </Button>
          </div>
        )}
        {onStop !== undefined && (
          <Button icon={Square} aria-haspopup="dialog" onClick={onStop}>
            {t("canvas.stop.trigger")}
          </Button>
        )}
        {pipeline && (
          <Button variant="primary" icon={Play} aria-disabled={busy} aria-keyshortcuts={RUN_KEYS.all} onClick={() => ask({ scope: "all" })}>
            {t("canvas.run.pipeline")}
          </Button>
        )}
      </div>
      {notice !== null && <RunRefusal notice={notice} onFix={onFix} onDismiss={onDismiss} />}
    </div>
  );
}
