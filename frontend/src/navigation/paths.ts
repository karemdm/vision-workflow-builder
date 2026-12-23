/** Values for the ":name" segments of a path template. */
export type PathParams = Readonly<Record<string, string | undefined>>;

/**
 * Fills the ":name" segments of a path template; each value is URL-encoded.
 * @param template - A path such as "/p/:pid/data".
 * @param params - The values, such as { pid: "demo" }.
 * @returns The concrete path; a missing value leaves an empty segment.
 */
export function fillPath(template: string, params: PathParams): string {
  return template.replace(/:([A-Za-z]\w*)/g, (_match, name: string) => encodeURIComponent(params[name] ?? ""));
}

/**
 * Returns a query string with one parameter set, keeping every other parameter.
 * @param search - The current query string, with or without "?".
 * @param name - The parameter to set.
 * @param value - Its new value.
 * @returns The new query string, starting with "?".
 */
export function withSearchParam(search: string, name: string, value: string): string {
  const params = new URLSearchParams(search);
  params.set(name, value);
  return `?${params.toString()}`;
}

/**
 * Picks the current tab from a query value, falling back to the first tab when the value is unknown.
 * @param value - The raw query value, or null when absent.
 * @param ids - The tab ids, in display order (at least one).
 * @returns The current tab id.
 */
export function pickTab(value: string | null, ids: readonly string[]): string {
  return value !== null && ids.includes(value) ? value : (ids[0] ?? "");
}

/** Shape of a project id: letters, digits, "-" and "_", 1 to 64 characters. */
const PROJECT_ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Tells whether a route parameter can be a project id.
 * @param value - The ":pid" parameter.
 * @returns True when it has the shape of a project id.
 */
export function isProjectId(value: string | undefined): value is string {
  return value !== undefined && PROJECT_ID.test(value);
}
