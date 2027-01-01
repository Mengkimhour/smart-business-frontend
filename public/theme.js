// Runs before the page is drawn, so a dark page never flashes white. A file of its own, because the
// Content-Security-Policy of the server allows no scripts inside the page.
(function () {
  try {
    var stored = localStorage.getItem("sbs.theme");
    var theme = stored ? JSON.parse(stored) : "system";
    var dark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    if (dark) document.documentElement.classList.add("dark");
  } catch {
    // No storage: the light theme is used
  }
})();
