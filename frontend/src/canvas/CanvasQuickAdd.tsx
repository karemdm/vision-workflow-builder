import { useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Dialog } from "../common/ui/Dialog";
import { QuickAdd, type QuickAddGroup } from "../graph/react/QuickAdd";
import type { PipelineBlockType } from "../pipeline/pipelineApi";
import { blockRef } from "./canvasEdit";
import { groupBlocks } from "./CanvasPalette";
import { blockHelp, blockIcon, blockName } from "./canvasText";

/** What quick add offers: every block, or only those that can follow a block (More…). */
export interface QuickAddRequest {
  /** The blocks offered. */
  blocks: readonly PipelineBlockType[];
  /** The block a new one is added after, or undefined to add at the view centre. */
  after?: string;
}

/** Props of {@link CanvasQuickAdd}. */
export interface CanvasQuickAddProps {
  /** What to offer, or null when closed. */
  request: QuickAddRequest | null;
  /** Title of the block added after, for "Add after {block}". */
  afterTitle?: string;
  onAdd: (block: PipelineBlockType, after?: string) => void;
  onClose: () => void;
}

/**
 * The quick add results of a search, grouped by palette category.
 * @param blocks - The blocks offered.
 * @param query - The search text.
 * @param t - The translation function.
 * @returns The groups.
 */
export function quickAddGroups(blocks: readonly PipelineBlockType[], query: string, t: TFunction): QuickAddGroup[] {
  return groupBlocks(blocks, query, t).map((group) => ({
    key: group.category,
    label: t(`canvas.cat.${group.category}`),
    items: group.blocks.map((block) => ({ id: blockRef(block), icon: blockIcon(block), name: blockName(block, t), help: blockHelp(block, t) })),
  }));
}

/**
 * Quick add (`/` or `A`, and More… of the Next chips, screen spec §7.1, §7.2): a search over the blocks with the focus
 * in it, Enter adds the active result.
 * @param props - The request, the title of the block added after and the handlers.
 * @returns The dialog.
 */
export function CanvasQuickAdd({ request, afterTitle, onAdd, onClose }: CanvasQuickAddProps): ReactNode {
  const { t } = useTranslation();
  const search = useRef<HTMLInputElement>(null);
  return (
    <Dialog open={request !== null} onClose={onClose} title={t("canvas.quickAdd.title")} initialFocusRef={search} className="wf-quick-dialog">
      {request !== null && (
        <QuickAdd
          search={(query) => quickAddGroups(request.blocks, query, t)}
          onAdd={(id) => {
            const block = request.blocks.find((entry) => blockRef(entry) === id);
            if (block !== undefined) {
              onAdd(block, request.after);
            }
          }}
          after={request.after === undefined ? undefined : afterTitle}
          searchRef={search}
        />
      )}
    </Dialog>
  );
}
