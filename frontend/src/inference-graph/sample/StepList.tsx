import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Ban, CircleCheck, CircleDashed, CircleX, History, LoaderCircle, SkipForward, type LucideIcon } from "lucide-react";
import { K } from "../nodeText";
import { formatRunTime, type Step, type StepStatus } from "./sampleSteps";

/** Key prefix of the test texts. */
const T = `${K}.test`;

/** Icon of each status (the status word is always written next to it). */
const STATUS_ICONS: Readonly<Record<StepStatus, LucideIcon>> = {
  waiting: CircleDashed,
  running: LoaderCircle,
  ran: CircleCheck,
  cached: History,
  skipped: SkipForward,
  failed: CircleX,
  notRun: Ban,
};

/** Props of {@link StepList}. */
export interface StepListProps {
  steps: readonly Step[];
  /** Title of each node id. */
  titles: Readonly<Record<string, string>>;
  /** The failed block, named by the blocks not run after it. */
  failedNode: string | null;
  /** Selects a block on the canvas. */
  onSelect: (node: string) => void;
}

/**
 * The second part of a step: why it was skipped or not run, how many outputs it gave and its time.
 * @param props - The step, the titles and the failed block.
 * @returns The details text, or nothing.
 */
function StepDetails({ step, titles, failedNode }: { step: Step; titles: Readonly<Record<string, string>>; failedNode: string | null }): ReactNode {
  const { t, i18n } = useTranslation();
  const parts: string[] = [];
  if (step.status === "skipped" && step.skippedBy !== null) {
    parts.push(t(`${T}.skippedBy`, { gate: titles[step.skippedBy] ?? step.skippedBy }));
  }
  if (step.status === "notRun" && failedNode !== null) {
    parts.push(t(`${T}.notRunAfter`, { block: titles[failedNode] ?? failedNode }));
  }
  if (step.count !== null && step.status !== "skipped") {
    parts.push(t(`${T}.outputs`, { count: step.count }));
  }
  if (step.seconds !== null && step.status !== "skipped") {
    parts.push(formatRunTime(step.seconds, i18n.language));
  }
  return parts.length === 0 ? null : <span className="wf-step__details">{parts.join(" · ")}</span>;
}

/**
 * The blocks in run order with their status word and time (screen spec §6.3); a block is a button that selects it on
 * the canvas. The list scrolls sideways and is reached with Tab like any list of buttons.
 * @param props - The steps, the titles and the select callback.
 * @returns The list.
 */
export function StepList({ steps, titles, failedNode, onSelect }: StepListProps): ReactNode {
  const { t } = useTranslation();
  return (
    <ol className="wf-steps" aria-label={t(`${T}.blocks`)}>
      {steps.map((step) => {
        const Icon = step.status === null ? null : STATUS_ICONS[step.status];
        return (
          <li key={step.node} className={`wf-step${step.status === null ? "" : ` wf-step--${step.status}`}`}>
            <button type="button" className="wf-step__button" onClick={() => onSelect(step.node)}>
              {Icon !== null && <Icon aria-hidden="true" className="wf-step__icon" />}
              <span className="wf-step__name">{titles[step.node] ?? step.node}</span>
              {step.status !== null && <span className="wf-step__status">{t(`${T}.status.${step.status}`)}</span>}
              <StepDetails step={step} titles={titles} failedNode={failedNode} />
            </button>
          </li>
        );
      })}
    </ol>
  );
}
