const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** How long a time is shown as "3 days ago"; older times show a date (home.md section 4.1). */
export const RELATIVE_DAYS = 7;

/**
 * Formats the time of the last change: relative for the last 7 days, a date after that.
 * @param iso - The time as an ISO string.
 * @param now - The current time in milliseconds.
 * @param language - Interface language code.
 * @returns The short text for the cell, and the full date and time for its tooltip.
 */
export function formatUpdated(iso: string, now: number, language: string): { text: string; full: string } {
  const time = new Date(iso);
  const full = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(time);
  const age = now - time.getTime();
  if (age >= RELATIVE_DAYS * DAY || age < 0) {
    return { text: new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(time), full };
  }
  const relative = new Intl.RelativeTimeFormat(language, { numeric: "auto" });
  if (age < HOUR) {
    return { text: relative.format(-Math.floor(age / MINUTE), "minute"), full };
  }
  if (age < DAY) {
    return { text: relative.format(-Math.floor(age / HOUR), "hour"), full };
  }
  return { text: relative.format(-Math.floor(age / DAY), "day"), full };
}

/**
 * Formats a share between 0 and 1 as a whole percent.
 * @param share - The share.
 * @param language - Interface language code.
 * @returns For example "38%".
 */
export function formatShare(share: number, language: string): string {
  return new Intl.NumberFormat(language, { style: "percent", maximumFractionDigits: 0 }).format(share);
}
