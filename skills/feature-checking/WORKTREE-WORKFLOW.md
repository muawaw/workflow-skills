# Isolated Worktree & Approval Workflow

Keep the user's main working tree untouched until they review the visual proof and explicitly approve applying the changes.

## 1. Create an isolated worktree

Pick a short kebab-case `<feature-slug>` (for example `static-qris-checkout`) and a temporary branch name `e2e/<feature-slug>-<timestamp>`. Place the worktree **outside** the repository (for example inside the system temp directory) so it never pollutes `git status` or file watchers.

**POSIX (macOS / Linux):**

```bash
WORKTREE_DIR="$(mktemp -d)/wt-<feature-slug>"
git worktree add "$WORKTREE_DIR" -b "e2e/<feature-slug>-$(date +%s)" HEAD
```

**PowerShell (Windows):**

```powershell
$stamp = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
$worktreeDir = Join-Path $env:TEMP "wt-<feature-slug>-$stamp"
git worktree add $worktreeDir -b "e2e/<feature-slug>-$stamp" HEAD
```

## 2. Hydrate untracked files safely

A fresh `git worktree` contains only tracked files. Prepare it without touching production or real local data:

1. **Environment files (`.env`, `.env.local`):** Copy untracked `.env*` files from the main repo into `$worktreeDir` only if the app requires them to boot. Immediately override database paths, storage directories, ports, and webhook/payment URLs via environment variables passed to the test server (for example `PORT=3055`, `DB_PATH=<temp-dir>/test.db`, `NODE_ENV=production`). Never write to the main repo's database file.
2. **Dependencies (`node_modules`, `.venv`, `vendor`):**
   - If the feature does **not** change lockfiles/dependencies, reuse the main repo's installed directory via a symlink (POSIX: `ln -s <main>/node_modules <wt>/node_modules`) or directory junction (Windows: `cmd /c mklink /J "<wt>\node_modules" "<main>\node_modules"`). Remember to remove the junction/symlink before deleting the worktree.
   - If the feature adds or updates dependencies, run a clean install inside `$worktreeDir` so the main repo's dependencies remain untouched.
3. **Temp DB & temp artifacts:** Put seeded SQLite files, uploaded test fixtures, and scenario JSON files in a separate temp/scratch directory outside `$worktreeDir`. Only the intended code changes and `docs/features/<feature-slug>/` (Markdown + PNGs) belong inside `$worktreeDir`.

## 3. Apply on explicit user approval

After the user explicitly confirms they are satisfied with the verified feature and documentation, land the changes as **uncommitted edits** on the user's current branch so they retain full control over `git commit` and `git push`.

1. Remove any temporary dependency symlink/junction created in step 2 (`node_modules`, `.venv`) so it is never copied or staged.
2. Ensure no scratch files remain in `$worktreeDir` (`git -C "$worktreeDir" status`).
3. Apply tracked edits and new files (including binary PNGs inside `docs/features/<feature-slug>/`):
   - Stage everything inside the worktree (`git -C "$worktreeDir" add -A`), generate a binary-safe patch against `HEAD` (`git -C "$worktreeDir" diff --cached --binary`), and apply it to the main repo (`git apply --whitespace=nowarn`), **or** commit once in the temp branch and cherry-pick with `--no-commit` (`git cherry-pick --no-commit e2e/<feature-slug>-<stamp>`).
   - Verify with `git status` in the main repo that code edits, `docs/features/<feature-slug>/<feature-slug>.md`, and all `./0N-*.png` files are present cleanly as uncommitted changes.
4. Clean up the temporary worktree and branch:

```bash
git worktree remove --force "$worktreeDir"
git branch -D "e2e/<feature-slug>-<stamp>"
```

## 4. Discard on rejection

If the user is not satisfied and chooses not to apply the changes:

1. Remove any dependency junction/symlink created inside `$worktreeDir` first (on Windows, `rmdir "<wt>\node_modules"` removes only the junction, never the target).
2. Remove the temporary worktree and temporary branch:

```bash
git worktree remove --force "$worktreeDir"
git branch -D "e2e/<feature-slug>-<stamp>"
```

3. Verify `git status` in the main repo is unchanged.

## 5. Fallback when worktrees cannot be used

Use in-place verification only when:
- The workspace is **not** a git repository, or
- The user explicitly asks to verify and document **already-written uncommitted changes** in the current working tree.

In fallback mode:
- Record the exact list of pre-existing modified/untracked files before making new edits.
- Still isolate the runtime database/storage and port (never use the real DB).
- If the user rejects newly added edits, restore only the files created or changed during verification so the repo returns to its pre-run state.
