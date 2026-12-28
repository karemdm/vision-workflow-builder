import { useEffect, useRef, useState } from "react";

/** Shortest time between two progress announcements (screen spec §8), in milliseconds. */
export const ANNOUNCE_EVERY_MS = 10_000;

/**
 * Slows a changing text down for a polite live region: a new text is announced at once when the state changes (start,
 * stop, end) and otherwise at most once every {@link ANNOUNCE_EVERY_MS} (the first change goes at once); the latest
 * text always comes through.
 * @param text - The text to announce, such as "612 of 1,240 done".
 * @param state - A value that changes at the moments that are announced at once, such as the run status.
 * @returns The text the live region holds now.
 */
export function useAnnouncement(text: string, state: string): string {
  const [said, setSaid] = useState(text);
  const last = useRef({ at: 0, state });
  useEffect(() => {
    const now = Date.now();
    const wait = state !== last.current.state ? 0 : Math.max(0, last.current.at + ANNOUNCE_EVERY_MS - now);
    const timer = setTimeout(() => {
      last.current = { at: Date.now(), state };
      setSaid(text);
    }, wait);
    return () => clearTimeout(timer);
  }, [text, state]);
  return said;
}
