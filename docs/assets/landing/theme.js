// Apply the saved theme before first paint; storage may be unavailable.
(() => {
  const root = document.documentElement;
  root.classList.add("enhanced");
  let theme;
  try { theme = localStorage.getItem("cli-ping-theme"); } catch {}
  root.dataset.theme = ["light", "dark"].includes(theme)
    ? theme : (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
  document.querySelector('meta[name="theme-color"]').content = root.dataset.theme === "light" ? "#fafafa" : "#09090b";
})();
