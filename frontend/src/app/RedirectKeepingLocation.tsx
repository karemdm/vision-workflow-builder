import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";

/** Props of {@link RedirectKeepingLocation}. */
export interface RedirectKeepingLocationProps {
  /** Path to go to, relative to the route like Navigate's `to`. */
  to: string;
  /** An in-page anchor without "#" that replaces the current hash, such as `models`; none keeps the hash. */
  hash?: string;
}

/**
 * Replaces the current entry with another path and keeps the query string and the hash (unless `hash` replaces it).
 * @param props - The target path and the optional anchor.
 * @returns The redirect element.
 */
export function RedirectKeepingLocation({ to, hash }: RedirectKeepingLocationProps): ReactNode {
  const location = useLocation();
  return <Navigate to={{ pathname: to, search: location.search, hash: hash === undefined ? location.hash : `#${hash}` }} replace />;
}
