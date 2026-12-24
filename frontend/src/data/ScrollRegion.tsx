import type { ReactNode } from "react";

/** Props of {@link ScrollRegion}. */
export interface ScrollRegionProps {
  /** Accessible name of the region, saying what it holds. */
  label: string;
  children: ReactNode;
}

/**
 * A wide table's scroll container as a named region that the keyboard can reach, so people who cannot use a mouse can
 * scroll it sideways.
 * @param props - The name and the table.
 * @returns The region.
 */
export function ScrollRegion({ label, children }: ScrollRegionProps): ReactNode {
  return (
    // A scrollable area must be focusable for keyboard users to scroll it (WCAG 2.1.1).
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <div className="data-table-wrap" role="region" tabIndex={0} aria-label={label}>
      {children}
    </div>
  );
}
