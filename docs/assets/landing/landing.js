(() => {
  const root = document.documentElement;
  const themeButton = document.getElementById("theme-toggle");
  const updateThemeLabel = () => {
    themeButton.setAttribute("aria-label", `Switch to ${root.dataset.theme === "dark" ? "light" : "dark"} mode`);
    document.querySelector('meta[name="theme-color"]').content = root.dataset.theme === "light" ? "#fafafa" : "#09090b";
  };
  themeButton.hidden = false;
  updateThemeLabel();
  themeButton.addEventListener("click", () => {
    root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
    try { localStorage.setItem("cli-ping-theme", root.dataset.theme); } catch {}
    updateThemeLabel();
  });

  const menu = document.getElementById("menu-toggle");
  const nav = document.getElementById("navigation");
  const closeMenu = () => {
    menu.setAttribute("aria-expanded", "false");
    menu.setAttribute("aria-label", "Open navigation menu");
    nav.classList.remove("is-open");
  };
  menu.hidden = false;
  menu.addEventListener("click", () => {
    const open = menu.getAttribute("aria-expanded") !== "true";
    menu.setAttribute("aria-expanded", String(open));
    menu.setAttribute("aria-label", `${open ? "Close" : "Open"} navigation menu`);
    nav.classList.toggle("is-open", open);
    if (open) nav.querySelector("a").focus();
  });
  nav.addEventListener("click", (event) => {
    if (event.target.closest("a")) closeMenu();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && menu.getAttribute("aria-expanded") === "true") {
      closeMenu();
      menu.focus();
    }
  });

  document.querySelectorAll("[data-copy]").forEach((button) => {
    button.hidden = false;
    button.addEventListener("click", async () => {
      const status = document.getElementById("copy-status");
      const command = document.getElementById(button.dataset.copy).textContent;
      status.textContent = "";
      try {
        await navigator.clipboard.writeText(command);
        status.textContent = `Copied ${command} to clipboard.`;
      } catch {
        status.textContent = "Copy unavailable. Select and copy the command text manually.";
      }
    });
  });

  const commands = [...document.querySelectorAll("[data-command]")];
  const selectCommand = (id) => {
    commands.forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.command === id)));
    document.querySelectorAll(".command-panel").forEach((panel) => { panel.hidden = panel.id !== `command-${id}`; });
  };
  document.querySelector(".command-controls").hidden = false;
  selectCommand("setup");
  commands.forEach((button) => button.addEventListener("click", () => selectCommand(button.dataset.command)));

  const previews = {
    done: ["Claude Code", "Task finished", "> Implement the feature\n  Run the tests\n  Task completed.\n\n  Lifecycle hook: Stop\n  cli-ping posts to ntfy\n  No model call"],
    input: ["Claude Code", "Needs your input", "> Refactor auth middleware\n\n  Permission required\n  Run npm test? [y/n]\n\n  Hook: Notification\n  cli-ping posts to ntfy"],
    test: ["cli-ping", "Test notification", "$ node bin/cli-ping.mjs --test\n\n  Preview only\n  No notification sent"]
  };
  document.querySelectorAll("[data-event-controls]").forEach((group) => { group.hidden = false; });
  document.querySelectorAll("[data-event]").forEach((button) => button.addEventListener("click", () => {
    const [title, body, terminal] = previews[button.dataset.event];
    document.querySelectorAll("[data-event]").forEach((item) => item.setAttribute("aria-pressed", String(item.dataset.event === button.dataset.event)));
    document.getElementById("hero-terminal").textContent = terminal;
    document.getElementById("hero-notification-title").textContent = title;
    document.getElementById("hero-notification-body").textContent = body;
    document.getElementById("preview-title").textContent = title;
    document.getElementById("preview-body").textContent = body;
  }));
  const launchVideo = document.getElementById("launch-video");
  const launchPlay = document.getElementById("launch-play");
  if (launchVideo && launchPlay) {
    launchPlay.hidden = false;
    launchPlay.addEventListener("click", async () => {
      launchPlay.disabled = true;
      try { await launchVideo.play(); }
      catch { launchPlay.hidden = true; launchVideo.focus(); }
      finally { launchPlay.disabled = false; }
    });
    launchVideo.addEventListener("play", () => {
      launchPlay.hidden = true;
      launchVideo.focus({ preventScroll: true });
    });
    launchVideo.addEventListener("ended", () => { launchPlay.hidden = false; });
  }
})();
