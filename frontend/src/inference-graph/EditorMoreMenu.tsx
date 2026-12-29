import { createElement, useId, useLayoutEffect, useRef, useState, type CSSProperties, type FocusEvent, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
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

/** The edges of a box on screen, as `getBoundingClientRect` gives them. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** A width and a height: of the menu, or of the window it must stay inside. */
export interface Size {
  width: number;
  height: number;
}

/**
 * Where the menu goes (screen spec project-canvas §4.4): under its button, its end edge on the button's end edge, kept
 * inside the window; above the button when it does not fit below and there is more room above. The menu's margin
 * gives the gap to the button.
 * @param trigger - The button's box.
 * @param menu - The menu's size, margins left out.
 * @param viewport - The window's size.
 * @returns The fixed position of the menu: `top` when it opens down, `bottom` when it opens up.
 */
export function menuPosition(trigger: Box, menu: Size, viewport: Size): CSSProperties {
  const left = Math.max(0, Math.min(trigger.right - menu.width, viewport.width - menu.width));
  const below = viewport.height - trigger.bottom;
  const up = menu.height > below && trigger.top > below;
  return up ? { left, bottom: viewport.height - trigger.top } : { left, top: trigger.bottom };
}

/**
 * Keeps an open menu next to its button: placed before the browser paints, and again when anything scrolls or the
 * window resizes, since the menu is drawn above the page and does not move with the list holding its button.
 * @param open - Whether the menu is open.
 * @param root - The element holding the button.
 * @param menu - The menu.
 * @returns The menu's fixed position.
 */
function useMenuPosition(open: boolean, root: RefObject<HTMLDivElement | null>, menu: RefObject<HTMLDivElement | null>): CSSProperties {
  const [position, setPosition] = useState<CSSProperties>({});
  useLayoutEffect(() => {
    if (!open) {
      return undefined;
    }
    const place = (): void => {
      const trigger = root.current?.querySelector<HTMLElement>("[aria-haspopup='menu']");
      if (trigger === null || trigger === undefined || menu.current === null) {
        return;
      }
      const size = { width: menu.current.offsetWidth, height: menu.current.offsetHeight };
      setPosition(menuPosition(trigger.getBoundingClientRect(), size, { width: window.innerWidth, height: window.innerHeight }));
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open, root, menu]);
  return position;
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
 * The keys of an open menu: the arrows, Home and End move between the items (wrapping around), Esc and Tab close it.
 * @param event - The key event.
 * @param list - The menu items.
 * @param close - Closes the menu and gives the focus back to its button.
 */
function onMenuKey(event: KeyboardEvent<HTMLElement>, list: HTMLElement[], close: () => void): void {
  const index = list.indexOf(document.activeElement as HTMLElement);
  const moves: Record<string, number> = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: list.length - 1 };
  const target = moves[event.key];
  if (event.key === "Escape" || event.key === "Tab") {
    event.preventDefault();
    event.stopPropagation();
    close();
  } else if (target !== undefined) {
    event.preventDefault();
    event.stopPropagation();
    list[(target + list.length) % list.length]?.focus();
  }
}

/**
 * The "More actions" menu of the toolbar on tablets (screen spec §2.2), holding Tidy up, Fit and the view switch:
 * a menu button, arrow keys between the items, Esc or Tab closes it and focus returns to the button.
 * The inspector reuses it for its Params tab menu (outside the toolbar), and the block screen for its block switcher
 * (a text button), and the list rows for their `⋯` menu. The menu is drawn in a portal above the page (inside the
 * dialog holding the button, if any, so it stays above that dialog and in its Tab loop), anchored to its button, so a
 * scrolling list or panel never clips it (issue 347).
 * @param props - The actions, the name, whether it sits in the toolbar and an optional button text.
 * @returns The menu button and its menu.
 */
export function EditorMoreMenu({ actions, label, inToolbar = true, text }: EditorMoreMenuProps): ReactNode {
  const { t } = useTranslation();
  const name = label ?? t(`${K}.toolbar.more`);
  const menuId = useId();
  const [open, setOpen] = useState(false);
  // Where the menu is drawn: the dialog holding the button, else the page body; found when the menu opens.
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const position = useMenuPosition(open, root, menu);
  const items = (): HTMLElement[] => {
    const found = menu.current?.querySelectorAll<HTMLElement>("[role='menuitem']");
    return found === undefined ? [] : Array.from(found);
  };
  const close = (refocus: boolean): void => {
    setOpen(false);
    if (refocus) {
      root.current?.querySelector<HTMLElement>("[aria-haspopup='menu']")?.focus();
    }
  };
  const onBlur = (event: FocusEvent<HTMLDivElement>): void => {
    // The menu is in a portal: React still bubbles its blur here, but the DOM does not hold it inside this element.
    const target = event.relatedTarget;
    if (open && !event.currentTarget.contains(target) && menu.current?.contains(target) !== true) {
      setOpen(false);
    }
  };
  const trigger = {
    tabIndex: inToolbar ? -1 : undefined,
    "aria-haspopup": "menu" as const,
    "aria-expanded": open,
    "aria-controls": open ? menuId : undefined,
    onClick: () => {
      setLayer(root.current?.closest<HTMLElement>("[role='dialog']") ?? document.body);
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
      {open &&
        layer !== null &&
        createPortal(
          <div ref={menu} id={menuId} role="menu" tabIndex={-1} aria-label={name} className="wf-more__menu" style={position} onKeyDown={(event) => onMenuKey(event, items(), () => close(true))}>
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
          </div>,
          layer,
        )}
    </div>
  );
}
