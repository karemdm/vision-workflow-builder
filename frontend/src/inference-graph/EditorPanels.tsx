import { useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";
import { Info, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { Dialog } from "../common/ui/Dialog";
import { IconButton } from "../common/ui/IconButton";
import { projectPageHref } from "../navigation/projectNav";
import { BlockPalette, type BlockPaletteProps } from "./BlockPalette";
import { QuickAdd } from "../graph/react/QuickAdd";
import { quickAddGroups } from "./blockCatalog";
import { K } from "./nodeText";
import { PARAMS, withoutView } from "../graph/viewport";

/**
 * The parts of the editor around the canvas (split from WorkflowEditor): the read-only banners, the palette beside
 * the canvas on desktops, and the two dialogs that show the palette (the tablet drawer and quick add).
 */

/**
 * Builds the URL query that opens a version: the newest one opens as "latest" (no number), and the view of the
 * previous graph is dropped so the new one fits the screen.
 * @param current - The current query.
 * @param number - The version to open.
 * @param newest - The newest version number.
 * @returns The new query.
 */
export function versionQuery(current: URLSearchParams, number: number, newest: number): URLSearchParams {
  const next = withoutView(current);
  if (number === newest) {
    next.delete(PARAMS.version);
  } else {
    next.set(PARAMS.version, String(number));
  }
  return next;
}

/**
 * An information banner at the top of the editor: icon, sentence and an optional action.
 * @param props - The message, the action and its role: a live "status" by default, a "note" when the sentence is
 *   announced elsewhere.
 * @returns The banner.
 */
export function EditorBanner({ message, action, role = "status" }: { message: string; action?: ReactNode; role?: "status" | "note" }): ReactNode {
  return (
    <div className="wf-banner" role={role}>
      <Info aria-hidden="true" className="wf-banner__icon" />
      <p>{message}</p>
      {action}
    </div>
  );
}

/** Props of {@link EditorBanners}. */
export interface EditorBannersProps {
  phone: boolean;
  archived: boolean;
  number: number;
  newest: number;
  projectId: string;
}

/**
 * The read-only banners (screen spec §3.4): phone, archived project, older version.
 * @param props - Why the workflow is read-only.
 * @returns The banners.
 */
export function EditorBanners({ phone, archived, number, newest, projectId }: EditorBannersProps): ReactNode {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  return (
    <>
      {phone && <EditorBanner message={t(`${K}.readOnly.phone`)} />}
      {archived && (
        <EditorBanner
          message={t(`${K}.readOnly.archived`)}
          action={
            <Link className="link" to={projectPageHref(projectId, "settings")}>
              {t(`${K}.readOnly.openSettings`)}
            </Link>
          }
        />
      )}
      {number < newest && (
        <EditorBanner
          message={t(`${K}.readOnly.older`, { number, latest: newest })}
          action={
            <Link className="link" to={{ search: versionQuery(params, newest, newest).toString() }}>
              {t(`${K}.readOnly.openLatest`)}
            </Link>
          }
        />
      )}
    </>
  );
}

/**
 * The palette beside the canvas on desktops, with its hide button in the header; it collapses to a rail that only holds the button to open it again.
 * @param props - The palette.
 * @returns The side panel.
 */
export function PalettePanel({ palette }: { palette: ReactNode }): ReactNode {
  const { t } = useTranslation();
  const [open, setOpen] = useState(true);
  const toggle = (
    <IconButton
      label={t(open ? `${K}.regions.hidePalette` : `${K}.regions.showPalette`)}
      icon={open ? PanelLeftClose : PanelLeftOpen}
      aria-expanded={open}
      tooltipPlacement={open ? "bottom-end" : "right"}
      onClick={() => setOpen(!open)}
    />
  );
  return open ? (
    <div className="wf-side">
      <div className="wf-side__panel">
        <div className="wf-side__head">
          <span className="wf-side__title" aria-hidden="true">
            {t("graph.palette.title")}
          </span>
          {toggle}
        </div>
        {palette}
      </div>
    </div>
  ) : (
    <div className="wf-side wf-side--rail">{toggle}</div>
  );
}

/** Props of {@link PaletteDialogs}. */
export interface PaletteDialogsProps {
  /** The palette both dialogs show. */
  palette: BlockPaletteProps;
  /** Whether the tablet blocks drawer is open. */
  drawer: boolean;
  /** Whether quick add is open. */
  quickAdd: boolean;
  /** Closes whichever is open. */
  onClose: () => void;
}

/**
 * The tablet blocks drawer (the palette) and quick add (a combobox over the blocks). Both open with the focus in their
 * search, so typing filters at once and Enter adds the first match (screen spec §4.1). Quick add opens only in an
 * editable workflow.
 * @param props - The palette and the open state of each dialog.
 * @returns The two dialogs.
 */
export function PaletteDialogs(props: PaletteDialogsProps): ReactNode {
  const { palette: paletteProps, drawer, quickAdd, onClose } = props;
  const { t } = useTranslation();
  const search = useRef<HTMLInputElement>(null);
  const { onAdd } = paletteProps;
  return (
    <>
      <Dialog open={drawer} onClose={onClose} title={t("graph.palette.title")} variant="drawer-start" initialFocusRef={search}>
        <BlockPalette {...paletteProps} searchRef={search} />
      </Dialog>
      <Dialog open={quickAdd && onAdd !== undefined} onClose={onClose} title={t(`${K}.quickAdd.title`)} initialFocusRef={search} className="wf-quick-dialog">
        {onAdd !== undefined && (
          <QuickAdd
            search={(query) => quickAddGroups(paletteProps.blocks, query, t, paletteProps.full)}
            onAdd={(ref) => {
              const block = paletteProps.blocks.find((entry) => entry.ref === ref);
              if (block !== undefined) {
                onAdd(block);
              }
            }}
            after={paletteProps.after}
            searchRef={search}
          />
        )}
      </Dialog>
    </>
  );
}
