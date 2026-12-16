const languages = {
  abap: { label: "ABAP", file: "abap.md" },
  python: { label: "Python", file: "python.md" },
  go: { label: "Go", file: "go.md" },
  rust: { label: "Rust", file: "rust.md" },
  "typescript-jsx": { label: "TypeScript / JSX", file: "typescript-jsx.md" }
};

const languageSelect = document.querySelector("#language");
const themeToggle = document.querySelector("#theme-toggle");
const summary = document.querySelector("#example-summary");
const beforeCode = document.querySelector("#before-code");
const afterCode = document.querySelector("#after-code");
const takeaway = document.querySelector("#example-takeaway");
const takeawayPanel = document.querySelector(".takeaway");
const sourceLink = document.querySelector("#source-link");
const codeGrid = document.querySelector(".code-grid");
let selectionVersion = 0;

themeToggle.addEventListener("click", () => {
  const isDark = document.body.dataset.theme !== "dark";
  document.body.dataset.theme = isDark ? "dark" : "light";
  themeToggle.setAttribute("aria-pressed", String(isDark));
});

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

async function showLanguage(languageKey) {
  const language = languages[languageKey];
  if (!language) {
    selectionVersion += 1;
    codeGrid.hidden = true;
    codeGrid.setAttribute("aria-busy", "false");
    beforeCode.textContent = "";
    afterCode.textContent = "";
    takeaway.textContent = "";
    takeawayPanel.hidden = true;
    sourceLink.hidden = true;
    summary.textContent = "Select a language to load its before-and-after example.";
    return;
  }

  const version = ++selectionVersion;
  const sourceUrl = new URL(`./coding-style/examples/${language.file}`, document.baseURI);
  codeGrid.hidden = false;
  sourceLink.hidden = false;
  codeGrid.setAttribute("aria-busy", "true");
  summary.textContent = `Loading ${language.label} example...`;
  sourceLink.href = sourceUrl.href;
  sourceLink.textContent = `Read the ${language.label} example`;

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
    takeawayPanel.hidden = true;
    summary.textContent = `Could not load the ${language.label} example. ${error.message}`;
  } finally {
    if (version === selectionVersion) {
      codeGrid.setAttribute("aria-busy", "false");
    }
  }
}

languageSelect.addEventListener("change", () => {
  showLanguage(languageSelect.value);
});

showLanguage(languageSelect.value);
