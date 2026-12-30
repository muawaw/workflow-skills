# Repository Guardrails (`workflow-skills`)

Follow these rules whenever you add a new skill, rename a skill, or change an existing skill's behavior in this repository.

## Mandatory sync checklist for every new or updated skill

Do not consider a skill addition or update complete until all four surfaces are updated and verified:

1. **Skill definition (`skills/<skill-name>/`)**
   - Create `skills/<skill-name>/SKILL.md` with frontmatter `name` matching `<skill-name>`.
   - Keep `SKILL.md` concise and step-driven; place longer templates, recipes, or helper scripts in sibling files (`*.md`, `scripts/`) and link to them from `SKILL.md`.
2. **Main repository README (`README.md`)**
   - Update the top skill list and count in `README.md`.
   - Update the `npx skills add muawaw/workflow-skills --skill ...` install command to include the skill.
   - Add or update the skill's `### Use <Skill Name>` section.
3. **Interactive documentation (`docs/`)**
   - Preserve existing interactive documentation pages (never break or overwrite Coding Style in `docs/index.html`).
   - Add a dedicated page `docs/<skill-name>.html` (plus a small `docs/<skill-name>.js` module when interactive controls are needed) following the palette, typography, and low-motion technical-editorial rules in `docs/DESIGN.md` and `docs/styles.css`.
   - Wire dark/light theme persistence via `docs/theme.js`.
   - Add the new skill's menu link inside `<nav class="site-nav" aria-label="Skills">` on **`docs/index.html` and every other `docs/*.html` page**, keeping `aria-current="page"` on the active page only.
4. **Verification before completion**
   - Serve `docs/` on a temporary local port and verify the updated pages in a real headless browser across Desktop (`1280x800`) and Mobile (`430x880 @2x`) viewports using `skills/feature-checking/scripts/feature-check.mjs` (Node 22+) or `skills/feature-checking/scripts/feature-check.py` (Python 3).
   - Visually inspect captured screenshots to confirm menu navigation, active states, interactive controls, dark/light theme persistence, and zero horizontal overflow or layout clipping.
   - Delete temporary scratch servers, scenarios, and test outputs before finishing so `git status` stays clean.

## Repository boundaries

- Keep `package.json` and `bin/cli.js` scoped to `@muawaw/session-state` unless the user explicitly asks to modify the CLI package.
- Keep all bundled skill scripts zero-dependency (Node.js built-ins or Python 3 stdlib) so users never need extra runtime installs.
