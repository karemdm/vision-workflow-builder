import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";
import { Dialog } from "../../common/ui/Dialog";
import type { SaveVersion } from "../../graph/state/useSaveVersion";
import type { EditorLeaveGuard } from "../../graph/state/useVersionedDraft";
import { projectPageHref } from "../../navigation/projectNav";
import { versionQuery } from "../../inference-graph/EditorPanels";
import { SaveDialogs } from "../../inference-graph/SaveDialogs";
import { canvasDialogTexts } from "./useCanvasSave";

/** Props of {@link CanvasSaveDialogs}. */
export interface CanvasSaveDialogsProps {
  save: SaveVersion;
  guard: EditorLeaveGuard;
  /** The number the next saved canvas gets. */
  next: number;
}

/**
 * The save dialog, the conflict dialog that replaces it after a 409 (workflow editor spec §3.8 and §3.9, in the
 * canvas's words) and the leave dialog, which is informative: the edits stay on this device.
 * @param props - The save flow, the leave guard and the number of the next canvas.
 * @returns The dialogs.
 */
export function CanvasSaveDialogs({ save, guard, next }: CanvasSaveDialogsProps): ReactNode {
  const { t } = useTranslation();
  return (
    <>
      <SaveDialogs save={save} next={next} texts={canvasDialogTexts(t)} />
      <Dialog
        open={guard.open}
        onClose={guard.stay}
        title={t("canvas.leave.title")}
        description={t("canvas.leave.body")}
        primaryAction={{ label: t("canvas.leave.confirm"), onClick: guard.leave }}
      />
    </>
  );
}

/** Props of {@link CanvasReadOnlyBanners}. */
export interface CanvasReadOnlyBannersProps {
  projectId: string;
  archived: boolean;
  /** The open version, or null when the project has none yet. */
  number: number | null;
  newest: number;
}

/**
 * Says why the canvas cannot be edited (workflow editor spec §3.4): the project is archived, or an older canvas is
 * open (`?v=3`), with the way out.
 * @param props - The project, the archived state, the open version and the newest one.
 * @returns The banners, or nothing.
 */
export function CanvasReadOnlyBanners({ projectId, archived, number, newest }: CanvasReadOnlyBannersProps): ReactNode {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  return (
    <>
      {archived && (
        <div className="canvas-banner" role="status">
          <p className="canvas-banner__text">{t("canvas.save.archived")}</p>
          <Link className="link" to={projectPageHref(projectId, "settings")}>
            {t("canvas.history.openSettings")}
          </Link>
        </div>
      )}
      {number !== null && number < newest && (
        <div className="canvas-banner" role="status">
          <p className="canvas-banner__text">{t("canvas.history.older", { number, latest: newest })}</p>
          <Link className="link" to={{ search: versionQuery(params, newest, newest).toString() }}>
            {t("canvas.history.openLatest")}
          </Link>
        </div>
      )}
    </>
  );
}
