import type { ReactNode } from "react";

/** Props of {@link MainRegion}. */
export interface MainRegionProps {
  children: ReactNode;
}

/**
 * The one <main> landmark, target of the skip link.
 * @param props - The page content.
 * @returns The main element.
 */
export function MainRegion({ children }: MainRegionProps): ReactNode {
  return (
    <main id="main" tabIndex={-1} className="main">
      {children}
    </main>
  );
}
