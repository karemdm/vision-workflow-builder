/** The state chip of a canvas block: {@link StatusChip} with the word, token and icon of the block state map. */
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { StatusChip } from "../common/status/StatusChip";
import { BLOCK_STATE_LOOKS, blockStateWord, type BlockState } from "./blockStates";

/** Props of {@link BlockStateChip}. */
export interface BlockStateChipProps {
  state: BlockState;
  /** Share done between 0 and 1 while running, or null when unknown. */
  progress?: number | null;
  /** Translated longer text on hover, such as the stale reasons. */
  description?: string;
}

/**
 * Shows a block state as a chip.
 * @param props - The state, its progress and an optional description.
 * @returns The chip.
 */
export function BlockStateChip({ state, progress = null, description }: BlockStateChipProps): ReactNode {
  const { t } = useTranslation();
  const look = BLOCK_STATE_LOOKS[state];
  const word = blockStateWord(state, progress);
  return <StatusChip token={look.token} icon={look.icon} label={t(word.key, word.values)} description={description} spinning={look.spinning} />;
}
