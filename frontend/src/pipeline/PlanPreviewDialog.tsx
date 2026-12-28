/**
 * The plan preview before Run pipeline and Run from here (screen spec project-canvas §7.4, 10-project-pipeline §5.1):
 * every block that will run, in run order, ticked, with why it runs and what it needs (GPU, a person, a weights
 * download, a licence). Unticking a block skips it and the blocks after it ("Skipped"); up-to-date blocks reuse their
 * outputs and are named below the list.
 */
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Badge } from "../common/ui/Badge";
import { Dialog } from "../common/ui/Dialog";
import type { PlanBlock } from "./pipelineRunApi";
import { planReasons, runningBlocks, skippedBlocks, toggleTick, type PlanLink } from "./runPlan";

/** The flags of a plan block, in the order they are shown. */
const FLAGS = ["gpu", "human", "weights", "licence"] as const;

/** Props of {@link PlanPreviewDialog}. */
export interface PlanPreviewDialogProps {
  /** The title, naming what runs ("Run the pipeline?", "Run from Import?"). */
  title: string;
  /** The plan of the run, in run order. */
  plan: readonly PlanBlock[];
  /** The links of the planned canvas, to skip the blocks after an unticked one. */
  links: readonly PlanLink[];
  /** The shown title of a block, by node id. */
  name: (id: string) => string;
  /** True while the run starts: Run cannot be sent twice. */
  busy: boolean;
  /** Runs, skipping the unticked blocks. */
  onRun: (skip: string[]) => void;
  onClose: () => void;
}

/**
 * Says what one tick change did, for the polite status: a block skipped with the blocks after it, or ticked again
 * with the blocks before it.
 * @param title - The block ticked or unticked.
 * @param others - How many other blocks changed with it.
 * @param on - Whether it was ticked.
 * @param t - The translation function.
 * @returns The sentence.
 */
function tickSaying(title: string, others: number, on: boolean, t: TFunction): string {
  return t(on ? "canvas.plan.ticked" : "canvas.plan.unticked", { block: title, count: others });
}

/**
 * One block of the plan: its tick, its title, why it runs, its flags and "Skipped" when unticked.
 * @param props - The block, its title, whether it is ticked and the tick handler.
 * @returns The row.
 */
function PlanRow({ block, title, ticked, onTick }: { block: PlanBlock; title: string; ticked: boolean; onTick: (on: boolean) => void }): ReactNode {
  const { t } = useTranslation();
  const reasons = planReasons(block, t);
  return (
    <li className={ticked ? "plan-row" : "plan-row plan-row--skipped"}>
      <label className="plan-row__label">
        <input type="checkbox" checked={ticked} onChange={(event) => onTick(event.target.checked)} />
        <span className="plan-row__title">{title}</span>
      </label>
      {!ticked && <Badge>{t("canvas.plan.skipped")}</Badge>}
      {reasons !== "" && <span className="plan-row__reasons">{reasons}</span>}
      {FLAGS.filter((flag) => block.flags[flag]).map((flag) => (
        <Badge key={flag} tone="info">
          {t(`canvas.plan.flags.${flag}`)}
        </Badge>
      ))}
    </li>
  );
}

/**
 * The plan preview: tick the blocks to run, then Run. Run is disabled while nothing is ticked.
 * @param props - The title, the plan and its links, the block names and the handlers.
 * @returns The dialog.
 */
export function PlanPreviewDialog({ title, plan, links, name, busy, onRun, onClose }: PlanPreviewDialogProps): ReactNode {
  const { t } = useTranslation();
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set(runningBlocks(plan)));
  const [saying, setSaying] = useState("");
  const running = plan.filter((block) => block.will_run);
  const reused = plan.filter((block) => !block.will_run).map((block) => name(block.block_id));
  const onTick = (blockId: string, on: boolean): void => {
    const next = toggleTick(plan, links, ticked, blockId, on);
    const changed = running.filter((block) => next.has(block.block_id) !== ticked.has(block.block_id)).length;
    setTicked(next);
    setSaying(tickSaying(name(blockId), Math.max(changed - 1, 0), on, t));
  };
  const count = running.length - skippedBlocks(plan, ticked).length;
  return (
    <Dialog
      open
      onClose={onClose}
      title={title}
      description={t("canvas.plan.intro")}
      primaryAction={{ label: t("canvas.plan.confirm", { count }), onClick: () => onRun(skippedBlocks(plan, ticked)), disabled: count === 0, busy }}
    >
      <ol className="plan-list" aria-label={t("canvas.plan.list")}>
        {running.map((block) => (
          <PlanRow key={block.block_id} block={block} title={name(block.block_id)} ticked={ticked.has(block.block_id)} onTick={(on) => onTick(block.block_id, on)} />
        ))}
      </ol>
      {reused.length > 0 && <p className="plan-reused">{t("canvas.plan.reused", { count: reused.length, blocks: reused.join(", ") })}</p>}
      {count === 0 && <p className="plan-none">{t("canvas.plan.noneTicked")}</p>}
      <p className="visually-hidden" role="status">
        {saying}
      </p>
    </Dialog>
  );
}
