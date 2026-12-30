import { initCopyButtons, initThemeToggle } from "./theme.js";

const languages = {
  "typescript-jsx": { label: "TypeScript / JSX", file: "typescript-jsx.md" },
  python: { label: "Python", file: "python.md" },
  go: { label: "Go", file: "go.md" },
  rust: { label: "Rust", file: "rust.md" },
  abap: { label: "ABAP", file: "abap.md" }
};

const langButtons = Array.from(document.querySelectorAll("button[data-lang]"));
const summary = document.querySelector("#example-summary");
const beforeCode = document.querySelector("#before-code");
const afterCode = document.querySelector("#after-code");
const takeaway = document.querySelector("#example-takeaway");
const takeawayPanel = document.querySelector(".takeaway");
const sourceLink = document.querySelector("#source-link");
const codeGrid = document.querySelector(".code-grid");
let selectionVersion = 0;

initThemeToggle();
initCopyButtons();

function sectionBody(markdown, heading) {
  const marker = `## ${heading}`;
  const lines = markdown.split(/\r?\n/);
  const headingIndex = lines.indexOf(marker);
  if (headingIndex < 0) throw new Error(`Missing "${heading}" section.`);

  let sectionEnd = headingIndex + 1;
  while (sectionEnd < lines.length && !lines[sectionEnd].startsWith("## ")) {
    sectionEnd += 1;
  }
  return lines.slice(headingIndex + 1, sectionEnd).join("\n");
}

function sectionText(markdown, heading) {
  const code = sectionBody(markdown, heading).match(
    /^```[^\r\n]*\r?\n([\s\S]*?)^```/m
  );
  if (!code) throw new Error(`Missing code sample in "${heading}".`);
  return code[1].replace(/\r?\n$/, "");
}

function sectionParagraph(markdown, heading) {
  const paragraph = sectionBody(markdown, heading).trim().split(/\r?\n\r?\n/)[0];
  return paragraph.replace(/^>\s?/, "");
}

function syncButtons(activeKey) {
  for (const button of langButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.lang === activeKey));
  }
}

function syncUrl(languageKey) {
  try {
    const url = new URL(window.location.href);
    url.searchParams.set("lang", languageKey);
    window.history.replaceState(null, "", url);
  } catch {
    // Ignore history errors in restricted origins.
  }
}

async function showLanguage(languageKey, { updateUrl = false } = {}) {
  const language = languages[languageKey] ? languageKey : "typescript-jsx";
  const config = languages[language];
  syncButtons(language);
  if (updateUrl) syncUrl(language);

  const version = ++selectionVersion;
  const sourceUrl = new URL(`./coding-style/examples/${config.file}`, document.baseURI);
  codeGrid.hidden = false;
  codeGrid.setAttribute("aria-busy", "true");
  summary.textContent = `Loading ${config.label} example...`;
  sourceLink.href = sourceUrl.href;
  sourceLink.textContent = `Read the ${config.label} example`;

  try {
    const response = await fetch(sourceUrl);
    if (!response.ok) {
      throw new Error(`The example returned HTTP ${response.status}.`);
    }

    const markdown = await response.text();
    const before = sectionText(markdown, "Before");
    const after = sectionText(markdown, "After");
    const description = sectionParagraph(markdown, "Task");
    const explanation = sectionParagraph(markdown, "What changes");
    if (version !== selectionVersion) return;

    beforeCode.textContent = before;
    afterCode.textContent = after;
    summary.textContent = description;
    takeaway.textContent = explanation;
    takeawayPanel.hidden = false;
  } catch (error) {
    if (version !== selectionVersion) return;
    beforeCode.textContent = "";
    afterCode.textContent = "";
    takeaway.textContent = "";
    codeGrid.hidden = true;
    takeawayPanel.hidden = true;
    summary.textContent = `Could not load the ${config.label} example (${error.message}). Serve docs/ over HTTP or open the GitHub repository.`;
  } finally {
    if (version === selectionVersion) {
      codeGrid.setAttribute("aria-busy", "false");
    }
  }
}

for (const button of langButtons) {
  button.addEventListener("click", () => {
    showLanguage(button.dataset.lang, { updateUrl: true });
  });
}

const initialParam = new URLSearchParams(window.location.search).get("lang");
showLanguage(initialParam && languages[initialParam] ? initialParam : "typescript-jsx");
