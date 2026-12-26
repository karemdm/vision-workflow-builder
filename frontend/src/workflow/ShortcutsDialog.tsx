import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Dialog } from "../components/Dialog";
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

/** Props of {@link ShortcutsDialog}. */
export interface ShortcutsDialogProps {
  open: boolean;
  onClose: () => void;
}

/**
 * The keyboard shortcuts of the editor (screen spec §8.2), opened with `?`: keys, action and where they work, in a
 * wide dialog so the Action column is not squeezed.
 * @param props - Open state and close handler.
 * @returns The dialog, or nothing when closed.
 */
export function ShortcutsDialog({ open, onClose }: ShortcutsDialogProps): ReactNode {
  const { t } = useTranslation();
  const row = (id: (typeof SHORTCUT_ROWS)[number], part: "keys" | "action" | "where"): string => t(`${K}.shortcuts.rows.${id}.${part}`);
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
          {SHORTCUT_ROWS.map((id) => (
            <tr key={id}>
              <th scope="row">
                <kbd>{row(id, "keys")}</kbd>
              </th>
              <td>{row(id, "action")}</td>
              <td>{row(id, "where")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Dialog>
  );
}
