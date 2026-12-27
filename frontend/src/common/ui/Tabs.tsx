import type { ReactNode } from "react";
import { Link, type To } from "react-router";

/** One tab: a link whose URL holds the tab, so refresh and Back restore it. */
export interface TabItem {
  id: string;
  label: string;
  to: To;
  current: boolean;
}

/** Props of {@link Tabs}. */
export interface TabsProps {
  /** Accessible name of the tab list. */
  label: string;
  items: readonly TabItem[];
}

/**
 * URL-driven tabs: each tab is a link; the current one carries aria-current="page".
 * @param props - The list name and the tabs.
 * @returns The tab navigation.
 */
export function Tabs({ label, items }: TabsProps): ReactNode {
  return (
    <nav aria-label={label} className="tabs">
      <ul className="tabs__list">
        {items.map((item) => (
          <li key={item.id}>
            <Link
              to={item.to}
              className={item.current ? "tabs__tab tabs__tab--current" : "tabs__tab"}
              aria-current={item.current ? "page" : undefined}
            >
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
