import { initCopyButtons, initThemeToggle } from "./theme.js";

const PROFILES = {
  strict: {
    max_deep_files: 2,
    max_standalone_files: 4,
    import_trace_depth: 2,
    context_warn_threshold_pct: 50,
    note: "Best for large codebases or tightly scoped bug fixes where stray file reads quickly bloat context."
  },
  moderate: {
    max_deep_files: 4,
    max_standalone_files: 6,
    import_trace_depth: 2,
    context_warn_threshold_pct: 65,
    note: "Balanced default for everyday feature work across a small cluster of related modules."
  },
  loose: {
    max_deep_files: 6,
    max_standalone_files: 8,
    import_trace_depth: 1,
    context_warn_threshold_pct: 80,
    note: "Useful for broader exploration or refactors when you intentionally need wider working sets."
  }
};

const DEEP_SAMPLE_FILES = [
  "src/auth/controller.ts",
  "src/orders/checkout.ts",
  "src/payments/gateway.ts",
  "src/ledger/reconcile.ts",
  "src/auth/session.ts",
  "src/inventory/stock.ts",
  "src/shifts/close-shift.ts"
];

const STANDALONE_SAMPLE_FILES = [
  "src/utils/format-currency.ts",
  "src/constants/routes.ts",
  "src/types/receipt.ts",
  "src/utils/slugify.ts",
  "src/i18n/labels.ts",
  "src/utils/date-window.ts",
  "src/config/defaults.ts",
  "src/utils/csv-export.ts",
  "src/utils/hash.ts"
];

initThemeToggle();
initCopyButtons();

const strictnessSelect = document.querySelector("#strictness");
const autoUpdateSelect = document.querySelector("#auto-update");
const initStateCheckbox = document.querySelector("#init-state");
const setupTabButtons = Array.from(document.querySelectorAll("button[data-setup-tab]"));
const profileSummary = document.querySelector("#profile-summary");
const cardDeep = document.querySelector("#card-deep");
const cardStandalone = document.querySelector("#card-standalone");
const statDeep = document.querySelector("#stat-deep");
const statStandalone = document.querySelector("#stat-standalone");
const statDepth = document.querySelector("#stat-depth");
const statWarn = document.querySelector("#stat-warn");
const addDeepBtn = document.querySelector("#add-deep");
const addStandaloneBtn = document.querySelector("#add-standalone");
const resetSimBtn = document.querySelector("#reset-sim");
const simStatus = document.querySelector("#sim-status");
const setupCardTitle = document.querySelector("#setup-card-title");
const setupCardDesc = document.querySelector("#setup-card-desc");
const cliOutput = document.querySelector("#cli-output");
const behaviorCard = document.querySelector("#behavior-card");
const behaviorTitle = document.querySelector("#behavior-title");
const behaviorDesc = document.querySelector("#behavior-desc");
const behaviorOutput = document.querySelector("#behavior-output");
const guardrailActions = document.querySelector("#guardrail-actions");
const chooseFreshBtn = document.querySelector("#choose-fresh");
const chooseContinueBtn = document.querySelector("#choose-continue");
const takeaway = document.querySelector("#session-takeaway");

const state = {
  setupTab: "cli",
  deepCount: 2,
  standaloneCount: 1,
  pendingCandidate: null,
  lastActionNote: "Within budget. Try opening files until a category reaches its cap."
};

function currentProfile() {
  return PROFILES[strictnessSelect.value] || PROFILES.moderate;
}

function buildHandoffText(strictness, autoUpdate, profile) {
  const activeDeep = DEEP_SAMPLE_FILES.slice(0, Math.min(state.deepCount, DEEP_SAMPLE_FILES.length));
  const activeStandalone = STANDALONE_SAMPLE_FILES.slice(
    0,
    Math.min(state.standaloneCount, STANDALONE_SAMPLE_FILES.length)
  );
  const activeLines = [
    ...activeDeep.map((f) => `- ${f} (deep/coupled)`),
    ...activeStandalone.map((f) => `- ${f} (standalone)`)
  ];
  const nextStep = state.pendingCandidate
    ? `1. Open ${state.pendingCandidate.file} in a fresh chat and continue implementation.`
    : "1. Finish validation tests and update active scope before opening another deep module.";

  return [
    "# Session State",
    "",
    "- Last Updated: 2026-12-30",
    `- Strictness Profile: ${strictness} (${profile.max_deep_files} deep / ${profile.max_standalone_files} standalone)`,
    `- Auto-Update: ${autoUpdate}`,
    "- Current Focus: Checkout validation & session wiring",
    "- Context Load: unknown",
    "",
    "## Active Files in Scope",
    ...(activeLines.length ? activeLines : ["- None"]),
    "",
    "## Completed & Verified",
    "- Validated batch payload checks before write path",
    "",
    "## Exact Next Step",
    nextStep
  ].join("\n");
}

function buildGuardrailPrompt(strictness, autoUpdate, profile, candidate) {
  const isDeep = candidate.category === "deep";
  const max = isDeep ? profile.max_deep_files : profile.max_standalone_files;
  const current = isDeep ? state.deepCount : state.standaloneCount;
  const label = isDeep
    ? "Deep/Coupled, 3 internal dependencies"
    : "Standalone, 1 internal dependency";
  const chain = isDeep
    ? `${candidate.file} -> src/auth/controller.ts -> src/auth/index.ts`
    : `${candidate.file} -> src/index.ts`;

  return [
    `[Context Guardrail | Profile: ${strictness} | Auto-Update: ${autoUpdate ? "on" : "off"}]`,
    `- New File: ${candidate.file} (${label})`,
    `- Upstream Root Chain: ${chain}`,
    `- Active File Budget: ${current}/${max} in this category`,
    "- Context Load: unknown",
    "- Trade-off: Reading this file may add substantial context to the conversation.",
    "- Decision: [1] Start a fresh chat from SESSION_STATE.md | [2] Continue here"
  ].join("\n");
}

function render() {
  const strictness = strictnessSelect.value;
  const autoUpdate = autoUpdateSelect.value === "true";
  const initState = initStateCheckbox.checked;
  const profile = currentProfile();

  profileSummary.textContent = profile.note;
  statDeep.textContent = `${state.deepCount} / ${profile.max_deep_files}`;
  statStandalone.textContent = `${state.standaloneCount} / ${profile.max_standalone_files}`;
  statDepth.textContent = `${profile.import_trace_depth} hops`;
  statWarn.textContent = `${profile.context_warn_threshold_pct}%`;

  const deepAtCap = state.deepCount >= profile.max_deep_files;
  const standaloneAtCap = state.standaloneCount >= profile.max_standalone_files;
  cardDeep.classList.toggle("stat-alert", deepAtCap || state.pendingCandidate?.category === "deep");
  cardStandalone.classList.toggle(
    "stat-alert",
    standaloneAtCap || state.pendingCandidate?.category === "standalone"
  );

  for (const btn of setupTabButtons) {
    btn.setAttribute("aria-pressed", String(btn.dataset.setupTab === state.setupTab));
  }

  const initFlag = initState ? " --init-state" : "";
  if (state.setupTab === "cli") {
    setupCardTitle.textContent = "CLI setup command";
    setupCardDesc.innerHTML =
      "Run from your project directory to install the skill and write <code>skill_lock.json</code>.";
    cliOutput.textContent = [
      "npx skills add muawaw/workflow-skills --skill session-state",
      `npx --yes github:muawaw/workflow-skills --strictness ${strictness} --auto-update ${autoUpdate}${initFlag}`
    ].join("\n");
  } else {
    setupCardTitle.textContent = "skill_lock.json";
    setupCardDesc.textContent = "Saved at your repository root with active profile limits and handoff path.";
    cliOutput.textContent = JSON.stringify(
      {
        strictness,
        auto_update: autoUpdate,
        profiles: {
          [strictness]: {
            max_deep_files: profile.max_deep_files,
            max_standalone_files: profile.max_standalone_files,
            import_trace_depth: profile.import_trace_depth,
            context_warn_threshold_pct: profile.context_warn_threshold_pct
          }
        },
        session_state_path: "SESSION_STATE.md",
        max_state_lines: 100
      },
      null,
      2
    );
  }

  if (state.pendingCandidate) {
    behaviorCard.classList.add("code-card-warn");
    behaviorTitle.textContent = "Context Guardrail paused before reading";
    behaviorDesc.textContent =
      "Budget exceeded. Choose whether to hand off via SESSION_STATE.md or explicitly continue here.";
    behaviorOutput.textContent = buildGuardrailPrompt(
      strictness,
      autoUpdate,
      profile,
      state.pendingCandidate
    );
    guardrailActions.hidden = false;
    simStatus.textContent = `Paused before reading ${state.pendingCandidate.file}. Pick [1] or [2] below.`;
    simStatus.className = "sim-status sim-status-warn";
  } else {
    behaviorCard.classList.remove("code-card-warn");
    behaviorTitle.textContent = "SESSION_STATE.md handoff preview";
    behaviorDesc.textContent =
      "Compact handoff updated as files enter scope. Open files past a category cap to see the guardrail trigger.";
    behaviorOutput.textContent = buildHandoffText(strictness, autoUpdate, profile);
    guardrailActions.hidden = true;
    simStatus.textContent = state.lastActionNote;
    simStatus.className = "sim-status";
  }

  takeaway.textContent = autoUpdate
    ? "Deep/coupled and standalone budgets are tracked separately. With auto-update enabled, the agent refreshes SESSION_STATE.md at task completion."
    : "Deep/coupled and standalone budgets are tracked separately. With auto-update disabled, SESSION_STATE.md is updated only when you ask.";
}

function tryOpenFile(category) {
  const profile = currentProfile();
  if (category === "deep") {
    const nextFile = DEEP_SAMPLE_FILES[state.deepCount % DEEP_SAMPLE_FILES.length];
    if (state.deepCount >= profile.max_deep_files) {
      state.pendingCandidate = { category: "deep", file: nextFile };
    } else {
      state.deepCount += 1;
      state.pendingCandidate = null;
      state.lastActionNote = `Loaded ${nextFile} (${state.deepCount}/${profile.max_deep_files} deep files).`;
    }
  } else {
    const nextFile =
      STANDALONE_SAMPLE_FILES[state.standaloneCount % STANDALONE_SAMPLE_FILES.length];
    if (state.standaloneCount >= profile.max_standalone_files) {
      state.pendingCandidate = { category: "standalone", file: nextFile };
    } else {
      state.standaloneCount += 1;
      state.pendingCandidate = null;
      state.lastActionNote = `Loaded ${nextFile} (${state.standaloneCount}/${profile.max_standalone_files} standalone files).`;
    }
  }
  render();
}

addDeepBtn.addEventListener("click", () => tryOpenFile("deep"));
addStandaloneBtn.addEventListener("click", () => tryOpenFile("standalone"));

resetSimBtn.addEventListener("click", () => {
  state.deepCount = Math.min(2, currentProfile().max_deep_files);
  state.standaloneCount = 1;
  state.pendingCandidate = null;
  state.lastActionNote = "Simulation reset to starting working set.";
  render();
});

chooseFreshBtn.addEventListener("click", () => {
  const nextFile = state.pendingCandidate?.file || "next file";
  state.pendingCandidate = null;
  state.lastActionNote = `Handoff saved to SESSION_STATE.md for a fresh chat starting at ${nextFile}.`;
  render();
});

chooseContinueBtn.addEventListener("click", () => {
  if (state.pendingCandidate) {
    if (state.pendingCandidate.category === "deep") state.deepCount += 1;
    else state.standaloneCount += 1;
    state.lastActionNote = `Override recorded: continued in current chat and opened ${state.pendingCandidate.file}.`;
    state.pendingCandidate = null;
  }
  render();
});

for (const btn of setupTabButtons) {
  btn.addEventListener("click", () => {
    state.setupTab = btn.dataset.setupTab;
    render();
  });
}

strictnessSelect.addEventListener("change", () => {
  const profile = currentProfile();
  state.deepCount = Math.min(state.deepCount, profile.max_deep_files);
  state.standaloneCount = Math.min(state.standaloneCount, profile.max_standalone_files);
  state.pendingCandidate = null;
  state.lastActionNote = `Switched to "${strictnessSelect.value}" profile (${profile.max_deep_files} deep / ${profile.max_standalone_files} standalone).`;
  render();
});

autoUpdateSelect.addEventListener("change", render);
initStateCheckbox.addEventListener("change", render);

render();
