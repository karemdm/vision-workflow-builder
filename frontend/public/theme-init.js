/* Pre-paint theme: runs before React mounts so the saved theme and contrast show on the first frame.
   Same-origin file (no inline code), so it works under a strict script-src 'self' policy.
   Keep the storage key in step with PREFERENCES_STORAGE_KEY in src/preferences/preferences.ts. */
(function applySavedTheme() {
  try {
    var raw = window.localStorage.getItem("vwb.preferences");
    var saved = raw === null ? null : JSON.parse(raw);
    if (saved === null || typeof saved !== "object") {
      return;
    }
    var root = document.documentElement;
    if (saved.theme === "light" || saved.theme === "dark") {
      root.dataset.theme = saved.theme;
    }
    if (saved.contrast === "more") {
      root.dataset.contrast = "more";
    }
  } catch (error) {
    /* blocked or corrupt storage: keep the system defaults */
  }
})();
