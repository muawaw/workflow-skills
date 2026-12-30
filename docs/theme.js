const STORAGE_KEY = "workflow-skills-theme";

function readSavedTheme() {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return saved === "dark" || saved === "light" ? saved : null;
  } catch {
    return null;
  }
}

function saveTheme(theme) {
  try {
    window.localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Ignore storage errors in restricted contexts.
  }
}

function preferredTheme() {
  try {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  } catch {
    return "light";
  }
}

export function initThemeToggle() {
  const themeToggle = document.querySelector("#theme-toggle");
  if (!themeToggle) return;

  const applyTheme = (theme) => {
    const isDark = theme === "dark";
    const resolved = isDark ? "dark" : "light";
    document.documentElement.dataset.theme = resolved;
    document.body.dataset.theme = resolved;
    themeToggle.setAttribute("aria-pressed", String(isDark));
    themeToggle.textContent = isDark ? "Light theme" : "Dark theme";
  };

  const initialTheme =
    readSavedTheme() ||
    document.documentElement.dataset.theme ||
    preferredTheme();
  applyTheme(initialTheme);

  themeToggle.addEventListener("click", () => {
    const nextTheme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    applyTheme(nextTheme);
    saveTheme(nextTheme);
  });
}

async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fall through to execCommand fallback when clipboard permission is denied.
    }
  }
  const helper = document.createElement("textarea");
  helper.value = text;
  helper.setAttribute("readonly", "");
  helper.style.position = "fixed";
  helper.style.opacity = "0";
  document.body.appendChild(helper);
  helper.select();
  const ok = document.execCommand("copy");
  helper.remove();
  if (!ok) throw new Error("Copy failed");
}

export function initCopyButtons() {
  const buttons = document.querySelectorAll("button[data-copy-target]");
  for (const button of buttons) {
    let resetTimer = null;
    button.addEventListener("click", async () => {
      const targetId = button.dataset.copyTarget;
      const target = targetId ? document.querySelector(`#${targetId}`) : null;
      const text = target ? target.textContent.trim() : "";
      if (!text) return;

      const defaultLabel = button.dataset.copyLabel || "Copy";
      try {
        await copyText(text);
        button.textContent = "Copied";
        button.dataset.copied = "true";
      } catch {
        button.textContent = "Copy failed";
        button.dataset.copied = "false";
      }

      if (resetTimer) clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        button.textContent = defaultLabel;
        delete button.dataset.copied;
      }, 1800);
    });
  }
}
