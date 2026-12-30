---
name: feature-checking
description: Verify real-app behavior end to end with visual screenshot proof and co-located feature docs before applying changes to the codebase. Use when implementing or changing any user-facing UI flow, when asked to verify a real feature end to end, or when writing or updating feature documentation with embedded screenshots.
---

# Feature checking

Prove every user-facing feature against the real built application before applying changes to the user's working tree. Unit tests, type checks, and build commands are baseline gates; they never replace running the real app, driving real user flows, inspecting screenshots, and documenting how to run the feature.

## Core guardrails

- **Plan-and-approval gate:** Keep the user's main working tree untouched while building and proving a new feature. Implement, build, and verify inside an isolated `git worktree`, then apply changes only after the user reviews the evidence and explicitly approves. See [WORKTREE-WORKFLOW.md](./WORKTREE-WORKFLOW.md).
- **Real app, isolated state:** Boot the real built application (production mode by default, e.g. `NODE_ENV=production`) against a temporary database/storage path and an unused port. Connect only to isolated test state; never point E2E runs at a real or production database.
- **Persistent co-located visual proof:** Save every captured PNG directly inside `docs/features/<feature-slug>/` beside `docs/features/<feature-slug>/<feature-slug>.md` and embed each PNG with a relative Markdown path (`./01-setup.png`). Showing screenshots only in chat or linking `file://` URLs fails verification.
- **Guaranteed cleanup:** Always terminate both the headless browser and the app server process tree in a `finally` block so no orphan processes or locked database files remain.

## Workflow

Execute these steps in order. Do not skip ahead or declare completion until the gate at each step passes.

### 1. Plan the feature and state matrix

Before editing code, present a concise plan covering:

- Scope of code changes and key files.
- **State transition matrix** to verify against the real app:
  1. Initial / setup state (e.g. admin configuration, seeded data, empty state)
  2. Trigger state (e.g. primary button, cart, form entry)
  3. Intermediate / fallback / error state (e.g. validation error, timeout fallback, offline state)
  4. Active interaction state (e.g. modal open, channel picker, file upload)
  5. Success state (e.g. confirmation banner, updated counts/stock)
  6. Downstream persistence state (e.g. dashboard, ledger, reload persistence)
- **Adaptive viewport plan:** Choose the app's primary viewport—Desktop (`1280x800`) or Mobile (`430x880`, `deviceScaleFactor: 2`). Capture **both** viewports whenever a responsive layout changes or the app targets both desktop and mobile users.
- Target feature folder: `docs/features/<feature-slug>/`. Check if a doc for this feature already exists so you update it in place instead of creating a duplicate.

### 2. Isolate the implementation

Create an isolated `git worktree` on a temporary branch and hydrate required untracked files (`.env*` copied with temp DB and temp port overrides; unchanged dependencies safely reused). Follow [WORKTREE-WORKFLOW.md](./WORKTREE-WORKFLOW.md).

If the workspace is not a git repository—or the user explicitly asks to verify already-written uncommitted changes—run in-place with an explicit revert checkpoint so rejected changes can still be rolled back cleanly.

### 3. Implement, build, and run real-app verification

1. Implement the feature inside the isolated worktree and run the repository's existing unit tests and build command.
2. Boot the real built app in production mode (unless dev mode is explicitly requested) on an unused port with an isolated temporary database or state directory.
3. **For UI features:** Drive every planned state transition in headless Chrome or Edge using the bundled zero-dependency CDP scripts—`scripts/feature-check.mjs` (Node 22+ primary) or `scripts/feature-check.py` (Python 3 stdlib fallback)—regardless of the app's backend language. Drive real clicks, inputs, scrolling, auth sessions, and file uploads (`DOM.setFileInputFiles`), saving ordered PNGs directly to `docs/features/<feature-slug>/01-<state>.png`, `02-<state>.png`, etc. See [CDP-DRIVER.md](./CDP-DRIVER.md).
4. **For backend, API, or CLI-only features (no browser UI):** Still boot the real built process in the worktree against isolated temp state, execute real requests or CLI invocations across the planned state transitions, and capture the verified command/response transcripts.

### 4. Inspect every screenshot visually

Open **every** captured PNG with your image-reading tool and inspect it yourself before writing the final summary:

- Check for clipped text, horizontal overflow, overlapping controls, broken images, missing states, wrong copy, or leaked dev-only controls in production mode.
- If any screenshot shows a defect, fix the underlying code or layout, rebuild, re-run verification, and re-capture until every PNG is clean.

### 5. Write or update co-located feature documentation and pass `verify-doc`

1. Create `docs/features/<feature-slug>/<feature-slug>.md` for a new feature, or update the existing file in place for the same feature. Follow [DOC-TEMPLATE.md](./DOC-TEMPLATE.md).
2. Include **Feature Overview**, **How to Run & Verify** (step-by-step commands and walkthrough), **Visual Proof** (every PNG embedded via `./<filename>.png`), **Behavior & Rules**, and **Key Files & Endpoints**. Write in English first; include a translated section (Bahasa Indonesia by default) when requested or when the repository uses bilingual feature docs.
3. When updating an existing feature, overwrite updated screenshots and delete any obsolete PNGs from `docs/features/<feature-slug>/`.
4. Run the deterministic completion gate from the worktree root:
   - Node 22+: `node <skill-dir>/scripts/feature-check.mjs verify-doc --dir docs/features/<feature-slug>`
   - Python 3: `python3 <skill-dir>/scripts/feature-check.py verify-doc --dir docs/features/<feature-slug>`
   - Add `--non-ui` for backend/API/CLI-only features.
5. **Hard completion gate:** Proceed to Step 6 only when `verify-doc` exits with code `0` (confirming bidirectional parity between PNG files in the folder and relative Markdown image embeds, valid non-empty PNGs, zero `file://` or absolute links, and a "How to Run" section).

### 6. Present evidence and wait for approval

Present to the user:

1. Summary of changes and what was verified (build mode, viewports, isolated DB/port).
2. Clickable path to the generated/updated feature doc inside the worktree and previews/links to the captured screenshots.
3. Clear approval prompt: ask whether the user is satisfied and wants the changes applied to the main working tree.

**Stop here and wait.**

- **If approved:** Apply the verified code edits, feature doc, and PNGs to the user's current branch as clean uncommitted working-tree changes, then remove the temporary worktree and temporary branch. See [WORKTREE-WORKFLOW.md](./WORKTREE-WORKFLOW.md).
- **If not approved (or changes requested):** Either iterate inside the isolated worktree and re-verify, or remove the temporary worktree and temporary branch so zero changes ever touch the main codebase.

## Working with other skills

- Pair with `coding-style` for implementation structure and repository conventions.
- Pair with `session-state` to track active files without blowing context budgets; keep scenario scripts and temp DBs outside tracked repo paths.
- `ponytail` narrows implementation scope; keep every verification step, visual inspection, and `verify-doc` check intact.
- `antislop` and UI design skills guide visual craft; `feature-checking` proves the rendered result in a real browser.
- `caveman` shapes chat brevity; keep feature documentation clear, complete, and readable for humans.
