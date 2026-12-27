import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { StatusChip } from "../../common/status/StatusChip";
import type { PipelineWord } from "./listApi";
import { RUNNING_COUNT_KEY, pipelineLook } from "./pipelineWords";

/** Props of {@link PipelineStateChip}. */
export interface PipelineStateChipProps {
  word: PipelineWord;
  /** Blocks queued, waiting or running; the running word says how many. */
  running: number;
}

/**
 * The pipeline state of a project as the shared state chip: icon and word, never colour alone.
 * @param props - The word and the number of running blocks.
 * @returns The chip.
 */
export function PipelineStateChip({ word, running }: PipelineStateChipProps): ReactNode {
  const { t } = useTranslation();
  const look = pipelineLook(word);
  const label = word === "running" && running > 0 ? t(RUNNING_COUNT_KEY, { count: running }) : t(look.labelKey);
  return <StatusChip token={look.token} icon={look.icon} label={label} spinning={look.spinning} />;
}
