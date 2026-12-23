import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach, beforeEach, expect, vi } from "vitest";
import { installFakeApi } from "./helpers/api";
import { missingKeys } from "./helpers/render";

// Async queries wait up to 10 s: a loaded CI runner can be slow.
configure({ asyncUtilTimeout: 10000 });

// No test reaches the network: the API answers empty pages unless a test installs its own handler.
beforeEach(() => {
  installFakeApi();
});

// Every test fails when a component asked for a translation key that does not exist.
afterEach(() => {
  vi.unstubAllGlobals();
  const missing = missingKeys.splice(0);
  expect(missing, "missing translation keys").toEqual([]);
  if (typeof document === "undefined") {
    return;
  }
  cleanup();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.contrast;
});
