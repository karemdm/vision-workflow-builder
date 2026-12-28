/**
 * Formats a size in bytes with the largest fitting unit (B, kB, MB, GB or TB), in a locale.
 * @param bytes - The size.
 * @param locale - BCP 47 language tag.
 * @returns For example "392 B" or "1.2 GB".
 */
export function formatBytes(bytes: number, locale: string): string {
  const units = ["byte", "kilobyte", "megabyte", "gigabyte", "terabyte"] as const;
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  // Intl spells the short byte unit "byte" in English; the compact symbol is "B", as "kB" and "MB" already are.
  if (index === 0) {
    return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value)} B`;
  }
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: units[index],
    unitDisplay: "short",
    maximumFractionDigits: 1,
  }).format(value);
}

/**
 * Formats a duration in seconds as minutes and seconds (or hours, minutes and seconds).
 * @param seconds - The duration.
 * @returns For example "2:05" or "1:02:05".
 */
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = String(total % 60).padStart(2, "0");
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}
