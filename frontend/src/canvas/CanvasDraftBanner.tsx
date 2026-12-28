import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../common/ui/Button";
import type { VersionedDraft } from "../graph/state/draftStorage";
import type { PipelineDocument } from "../pipeline/pipelineApi";
import { draftTime } from "../inference-graph/EditorDraft";

/** Props of {@link CanvasDraftBanner}. */
export interface CanvasDraftBannerProps {
  draft: VersionedDraft<PipelineDocument>;
  onRestore: () => void;
  onDiscard: () => void;
}

/**
 * Offers to restore the unsaved canvas edits of an earlier visit (screen spec §7.1, editor spec §3.5), saying when
 * they were kept. The canvas is locked until one of the two answers is given.
 * @param props - The draft and the two answers.
 * @returns The banner.
 */
export function CanvasDraftBanner({ draft, onRestore, onDiscard }: CanvasDraftBannerProps): ReactNode {
  const { t, i18n } = useTranslation();
  const { text, sameDay } = draftTime(draft.savedAt, i18n.language);
  return (
    <div className="canvas-banner" role="region" aria-label={t("canvas.draft.region")}>
      <p className="canvas-banner__text">{t(sameDay ? "canvas.draft.prompt" : "canvas.draft.promptDay", { time: text })}</p>
      <span className="canvas-banner__actions">
        <Button variant="primary" onClick={onRestore}>
          {t("canvas.draft.restore")}
        </Button>
        <Button variant="ghost" onClick={onDiscard}>
          {t("canvas.draft.discard")}
        </Button>
      </span>
    </div>
  );
}
