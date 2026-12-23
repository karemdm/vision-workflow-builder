import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** Absolute path of frontend/. */
export const FRONTEND_ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** Absolute path of frontend/src. */
export const SRC_ROOT = join(FRONTEND_ROOT, "src");

/** Absolute path of frontend/tests. */
export const TESTS_ROOT = join(FRONTEND_ROOT, "tests");

/** Lists every file under a folder, as paths relative to it with "/" separators. */
export function listFiles(root: string): string[] {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)).split(sep).join("/"))
    .sort();
}

/** Reads a file under a root. */
export function readText(root: string, path: string): string {
  return readFileSync(join(root, path), "utf8");
}
