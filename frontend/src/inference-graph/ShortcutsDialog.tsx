import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Dialog } from "../common/ui/Dialog";
import { K } from "./nodeText";

/** The shortcuts listed, in the order of screen spec §8.2; each is `workflowEditor.shortcuts.rows.<id>.keys|action|where`. */
export const SHORTCUT_ROWS = [
  "help",
  "regions",
  "quickAdd",
  "tab",
  "enter",
  "ports",
  "escape",
  "arrows",
  "delete",
  "selectAll",
  "undo",
  "redo",
  "duplicate",
  "zoom",
  "tidy",
  "save",
] as const;

/** The i18n keys of the item graph editor's rows: `<key>.keys|action|where`. */
const EDITOR_ROWS = SHORTCUT_ROWS.map((id) => `${K}.shortcuts.rows.${id}`);

/** Props of {@link ShortcutsDialog}. */
export interface ShortcutsDialogProps {
  open: boolean;
  onClose: () => void;
  /** The rows, in order, each the i18n key that holds `keys`, `action` and `where`; the item graph editor's by default. */
  rows?: readonly string[];
}

/**
 * The keyboard shortcuts of the editor (screen spec §8.2), opened with `?`: keys, action and where they work, in a
 * wide dialog so the Action column is not squeezed. The project canvas lists its own rows (issue 325).
 * @param props - Open state, close handler and the rows.
 * @returns The dialog, or nothing when closed.
 */
export function ShortcutsDialog({ open, onClose, rows = EDITOR_ROWS }: ShortcutsDialogProps): ReactNode {
  const { t } = useTranslation();
  const row = (key: string, part: "keys" | "action" | "where"): string => t(`${key}.${part}`);
  return (
    <Dialog open={open} onClose={onClose} title={t(`${K}.shortcuts.title`)} description={t(`${K}.shortcuts.intro`)} variant="wide">
      <table className="wf-shortcuts">
        <thead>
          <tr>
            <th scope="col">{t(`${K}.shortcuts.keys`)}</th>
            <th scope="col">{t(`${K}.shortcuts.action`)}</th>
            <th scope="col">{t(`${K}.shortcuts.where`)}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((key) => (
            <tr key={key}>
              <th scope="row">
                <kbd>{row(key, "keys")}</kbd>
              </th>
              <td>{row(key, "action")}</td>
              <td>{row(key, "where")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Dialog>
  );
}
