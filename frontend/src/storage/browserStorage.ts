/** The part of the Web Storage interface the app uses. */
export type BrowserStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Used when the browser blocks local storage: values live until the page is closed. */
const memory = new Map<string, string>();

/** Storage that keeps values in memory only. */
const memoryStorage: BrowserStorage = {
  getItem: (key) => memory.get(key) ?? null,
  setItem: (key, value) => {
    memory.set(key, value);
  },
  removeItem: (key) => {
    memory.delete(key);
  },
};

/**
 * Gives the browser's local storage, or an in-memory stand-in when reading `window.localStorage` throws (blocked
 * cookies, sandboxed frames, privacy modes). This is the only place that touches `window.localStorage`.
 * @returns A storage that can be used without further guarding of the lookup itself.
 */
export function browserStorage(): BrowserStorage {
  try {
    return window.localStorage;
  } catch {
    return memoryStorage;
  }
}
