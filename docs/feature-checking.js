import { initCopyButtons, initThemeToggle } from "./theme.js";

initThemeToggle();
initCopyButtons();

const runtimeSelect = document.querySelector("#runtime");
const modeSelect = document.querySelector("#feature-mode");
const viewportSelect = document.querySelector("#viewport");
const phaseButtons = Array.from(document.querySelectorAll("button[data-phase]"));
const docLangButtons = Array.from(document.querySelectorAll("button[data-doc-lang]"));
const modeSummary = document.querySelector("#mode-summary");
const phaseDetail = document.querySelector("#phase-detail");
const gateSim = document.querySelector("#gate-sim");
const gateBadge = document.querySelector("#gate-badge");
const gateOutput = document.querySelector("#gate-output");
const errUnembedded = document.querySelector("#err-unembedded");
const errFileUrl = document.querySelector("#err-file-url");
const errHowToRun = document.querySelector("#err-how-to-run");
const errBrokenImg = document.querySelector("#err-broken-img");
const commandsOutput = document.querySelector("#commands-output");
const docOutput = document.querySelector("#doc-output");
const visualProofPreview = document.querySelector("#visual-proof-preview");
const previewCaption = document.querySelector("#preview-caption");

const VIEWPORT_META = {
  adaptive: {
    label: "Desktop (1280×800) + Mobile (430×880 @2x)",
    scenarioHint: '"viewport": "desktop"  // switches to "mobile" mid-scenario',
    files: [
      "01-setup-desktop.png",
      "02-trigger-mobile.png",
      "03-fallback-mobile.png",
      "04-persistence-desktop.png"
    ]
  },
  desktop: {
    label: "Desktop (1280×800)",
    scenarioHint: '"viewport": "desktop"',
    files: ["01-setup.png", "02-trigger.png", "03-fallback.png", "04-persistence.png"]
  },
  mobile: {
    label: "Mobile (430×880, deviceScaleFactor: 2)",
    scenarioHint: '"viewport": "mobile"',
    files: [
      "01-setup-mobile.png",
      "02-trigger-mobile.png",
      "03-fallback-mobile.png",
      "04-persistence-mobile.png"
    ]
  }
};

const PHASE_COPY = {
  plan: "Map every state transition before coding (setup, trigger, fallback/error, active interaction, success, persistence), then create an isolated git worktree on a temporary branch with temp DB and port overrides so the main working tree stays untouched.",
  run: "Build in production mode (e.g. NODE_ENV=production), drive real browser clicks, inputs, auth sessions, and file uploads (DOM.setFileInputFiles) via zero-dependency CDP, save PNGs directly to docs/features/<slug>/, and open every PNG visually to catch layout or copy bugs before moving on.",
  approve: "Write or update docs/features/<slug>/<slug>.md in place, prune stale PNGs, and pass verify-doc with exit code 0. Present the evidence and stop: apply edits as uncommitted working-tree changes only after explicit approval, or discard the temp worktree cleanly on rejection."
};

const state = {
  phase: "plan",
  docLang: "bilingual"
};

function renderGateSimulator(isUi, slug, files) {
  errUnembedded.disabled = !isUi;
  errBrokenImg.disabled = !isUi;
  if (!isUi) {
    errUnembedded.checked = false;
    errBrokenImg.checked = false;
  }

  const errors = [];
  if (isUi && errUnembedded.checked) {
    errors.push(
      `  - Image "${files[files.length - 1]}" exists in "docs/features/${slug}" but is not embedded in "${slug}.md". Embed it with ![...](./${files[files.length - 1]}) or delete it if obsolete.`
    );
  }
  if (errFileUrl.checked) {
    errors.push(
      `  - Forbidden local/file URL "file:///tmp/${files[0]}" in "${slug}.md". Use relative paths.`
    );
  }
  if (errHowToRun.checked) {
    errors.push(
      `  - Missing a "How to Run" section heading in "${slug}.md" (e.g. "### How to Run & Verify").`
    );
  }
  if (isUi && errBrokenImg.checked) {
    errors.push('  - Embedded image "./05-missing.png" does not exist on disk.');
  }

  if (errors.length > 0) {
    gateSim.classList.add("gate-sim-fail");
    gateBadge.textContent = "EXIT 1 FAIL";
    gateOutput.textContent = [
      `verify-doc FAILED for docs/features/${slug}/${slug}.md:`,
      ...errors
    ].join("\n");
  } else {
    gateSim.classList.remove("gate-sim-fail");
    gateBadge.textContent = "EXIT 0 PASS";
    gateOutput.textContent = isUi
      ? `verify-doc PASSED for docs/features/${slug}/${slug}.md (${files.length} screenshot(s) verified & embedded).`
      : `verify-doc PASSED for docs/features/${slug}/${slug}.md (non-ui mode).`;
  }
}

function render() {
  const runtime = runtimeSelect.value;
  const isUi = modeSelect.value === "ui";
  const viewportKey = viewportSelect.value;
  const vp = VIEWPORT_META[viewportKey] || VIEWPORT_META.adaptive;
  const isBilingual = state.docLang === "bilingual";

  viewportSelect.disabled = !isUi;

  for (const btn of phaseButtons) {
    btn.setAttribute("aria-pressed", String(btn.dataset.phase === state.phase));
  }
  for (const btn of docLangButtons) {
    btn.setAttribute("aria-pressed", String(btn.dataset.docLang === state.docLang));
  }
  phaseDetail.textContent = PHASE_COPY[state.phase];

  const runner =
    runtime === "node"
      ? "node skills/feature-checking/scripts/feature-check.mjs"
      : "python3 skills/feature-checking/scripts/feature-check.py";

  modeSummary.textContent = isUi
    ? `Drives the real built app via zero-dependency CDP (${runtime === "node" ? "Node 22+ built-in WebSocket" : "Python 3 stdlib socket"}), capturing ${vp.label} PNGs directly into docs/features/<slug>/.`
    : "Non-UI mode boots the real built API, worker, or CLI in the isolated worktree against temp state and validates command/response proof with --non-ui.";

  const slug = isUi ? "checkout-flow" : "sync-worker";
  renderGateSimulator(isUi, slug, vp.files);

  if (isUi) {
    commandsOutput.textContent = [
      "npx skills add muawaw/workflow-skills --skill feature-checking",
      `${runner} find-browser`,
      `${runner} run --scenario /tmp/${slug}-${viewportKey}.json --out-dir docs/features/${slug}`,
      `${runner} verify-doc --dir docs/features/${slug}`,
      "",
      `# scenario.json viewport setting:`,
      `# ${vp.scenarioHint}`
    ].join("\n");
  } else {
    commandsOutput.textContent = [
      "npx skills add muawaw/workflow-skills --skill feature-checking",
      `${runner} verify-doc --dir docs/features/${slug} --non-ui`
    ].join("\n");
  }

  const folderTree = isUi
    ? [
        `docs/features/${slug}/`,
        `├── ${slug}.md`,
        ...vp.files.map((file, idx) =>
          idx === vp.files.length - 1 ? `└── ${file}` : `├── ${file}`
        )
      ]
    : [`docs/features/${slug}/`, `└── ${slug}.md`];

  const langHeader = isBilingual
    ? "[English](#english) | [Bahasa Indonesia](#bahasa-indonesia)\n\n## English"
    : "## Overview";

  const proofSnippet = isUi
    ? [
        "### How to Run & Verify",
        "PORT=3055 DB_PATH=./tmp/test.db NODE_ENV=production node build",
        "",
        "### Visual Proof",
        `> Viewports: ${vp.label}`,
        `![Step 1: Initial Setup](./${vp.files[0]})`,
        `![Step 2: Trigger State](./${vp.files[1]})`
      ]
    : [
        "### How to Run & Verify",
        "PORT=3055 DB_PATH=./tmp/test.db NODE_ENV=production ./bin/worker",
        "",
        "### Verification Proof",
        'POST /api/sync -> 200 OK {"synced": 12}'
      ];

  const bilingualTail = isBilingual
    ? [
        "",
        "---",
        "",
        "## Bahasa Indonesia",
        "### Ringkasan Fitur",
        "Ringkasan perilaku fitur dan langkah verifikasi."
      ]
    : [];

  docOutput.textContent = [
    ...folderTree,
    "",
    `# ${slug}.md (excerpt)`,
    langHeader,
    ...proofSnippet,
    ...bilingualTail
  ].join("\n");

  visualProofPreview.hidden = !isUi;
  if (isUi) {
    previewCaption.textContent = `Rendered inside docs/features/${slug}/${slug}.md -> ![Step 1: Initial Setup](./${vp.files[0]})`;
  }
}

for (const btn of phaseButtons) {
  btn.addEventListener("click", () => {
    state.phase = btn.dataset.phase;
    render();
  });
}

for (const btn of docLangButtons) {
  btn.addEventListener("click", () => {
    state.docLang = btn.dataset.docLang;
    render();
  });
}

for (const control of [
  runtimeSelect,
  modeSelect,
  viewportSelect,
  errUnembedded,
  errFileUrl,
  errHowToRun,
  errBrokenImg
]) {
  control.addEventListener("change", render);
}

render();
