import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";

/** Props of {@link RedirectKeepingLocation}. */
export interface RedirectKeepingLocationProps {
  /** Path to go to, relative to the route like Navigate's `to`. */
  to: string;
}

/**
 * Replaces the current entry with another path and keeps the query string and the hash.
 * @param props - The target path.
 * @returns The redirect element.
 */
export function RedirectKeepingLocation({ to }: RedirectKeepingLocationProps): ReactNode {
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname: to, search, hash }} replace />;
}
