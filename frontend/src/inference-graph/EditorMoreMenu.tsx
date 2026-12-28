import { createElement, useId, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, Ellipsis, type LucideIcon } from "lucide-react";
import { IconButton } from "../common/ui/IconButton";
import { TOOLBAR_ITEM_ATTRIBUTE } from "../graph/react/editorKeys";
import { K } from "./nodeText";

/** One action of the menu. */
export interface MoreAction {
  id: string;
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
  /** Whether the item is shown but cannot be chosen. */
  disabled?: boolean;
  /** Whether the action is destructive: it is drawn in the danger colour. */
  danger?: boolean;
  /** Whether the item is the current one (the block on screen in the block switcher). */
  current?: boolean;
}

/** Props of {@link EditorMoreMenu}. */
export interface EditorMoreMenuProps {
  actions: readonly MoreAction[];
  /** Name of the menu button and the menu; the toolbar's "More actions" when absent. */
  label?: string;
  /** Whether the button is an item of the toolbar (roving tab stop); false makes it a plain tab stop. */
  inToolbar?: boolean;
  /** A visible button text with a chevron instead of the ⋯ icon (the block switcher); `label` stays its name. */
  text?: string;
}

/**
 * One item of the menu: its icon and label, drawn in the danger colour for a destructive action.
 * @param props - The action and what choosing it does.
 * @returns The menu item.
 */
function MoreItem({ action, onSelect }: { action: MoreAction; onSelect: () => void }): ReactNode {
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      className={action.danger === true ? "wf-more__item wf-more__item--danger" : "wf-more__item"}
      disabled={action.disabled}
      aria-current={action.current === true ? "true" : undefined}
      onClick={onSelect}
    >
      {createElement(action.icon, { "aria-hidden": true, className: "wf-more__icon" })}
      {action.label}
    </button>
  );
}

/**
 * The "More actions" menu of the toolbar on tablets (screen spec §2.2), holding Tidy up, Fit and the view switch:
 * a menu button, arrow keys between the items, Esc or Tab closes it and focus returns to the button.
 * The inspector reuses it for its Params tab menu (outside the toolbar), and the block screen for its block switcher
 * (a text button).
 * @param props - The actions, the name, whether it sits in the toolbar and an optional button text.
 * @returns The menu button and its menu.
 */
export function EditorMoreMenu({ actions, label, inToolbar = true, text }: EditorMoreMenuProps): ReactNode {
  const { t } = useTranslation();
  const name = label ?? t(`${K}.toolbar.more`);
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const items = (): HTMLElement[] => {
    const found = root.current?.querySelectorAll<HTMLElement>("[role='menuitem']");
    return found === undefined ? [] : Array.from(found);
  };
  const close = (refocus: boolean): void => {
    setOpen(false);
    if (refocus) {
      root.current?.querySelector<HTMLElement>("[aria-haspopup='menu']")?.focus();
    }
  };
  const onMenuKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    const list = items();
    const index = list.indexOf(document.activeElement as HTMLElement);
    const moves: Record<string, number> = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: list.length - 1 };
    const target = moves[event.key];
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (target !== undefined) {
      event.preventDefault();
      event.stopPropagation();
      list[(target + list.length) % list.length]?.focus();
    }
  };
  const onBlur = (event: FocusEvent<HTMLDivElement>): void => {
    if (open && !event.currentTarget.contains(event.relatedTarget)) {
      setOpen(false);
    }
  };
  const trigger = {
    tabIndex: inToolbar ? -1 : undefined,
    "aria-haspopup": "menu" as const,
    "aria-expanded": open,
    "aria-controls": open ? menuId : undefined,
    onClick: () => {
      setOpen(!open);
      // The menu renders on the next frame; then its first item takes the focus.
      requestAnimationFrame(() => items()[0]?.focus());
    },
    ...(inToolbar ? { [TOOLBAR_ITEM_ATTRIBUTE]: "" } : {}),
  };
  // Focus leaving the button and its menu closes the menu; the keys are handled by the menu itself.
  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div ref={root} className="wf-more" onBlur={onBlur}>
      {text === undefined ? (
        <IconButton label={name} icon={Ellipsis} tooltipPlacement="bottom-end" {...trigger} />
      ) : (
        <button type="button" className="wf-more__text" aria-label={name} {...trigger}>
          <span>{text}</span>
          <ChevronDown aria-hidden="true" className="wf-more__chevron" />
        </button>
      )}
      {open && (
        <div id={menuId} role="menu" tabIndex={-1} aria-label={name} className="wf-more__menu" onKeyDown={onMenuKeyDown}>
          {actions.map((action) => (
            <MoreItem
              key={action.id}
              action={action}
              onSelect={() => {
                close(true);
                action.onSelect();
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
