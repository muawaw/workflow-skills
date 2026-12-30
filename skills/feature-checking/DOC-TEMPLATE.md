# Feature Documentation Template & Rules

Every verified feature gets **one co-located folder** so documentation and screenshots stay together, readable in VS Code, and easy to maintain:

```text
docs/features/<feature-slug>/
├── <feature-slug>.md
├── 01-setup.png
├── 02-trigger.png
├── 03-fallback.png
├── 04-interaction.png
├── 05-success.png
└── 06-persistence.png
```

## Mandatory rules

1. **One folder per feature:** Create `docs/features/<feature-slug>/<feature-slug>.md` for every distinct feature.
2. **Update in place:** When changing an existing feature, update its existing `<feature-slug>.md` in place instead of creating a second file. Overwrite updated PNGs and **delete obsolete PNGs** from that folder.
3. **Relative image paths only:** Embed every PNG inside `<feature-slug>.md` using a clean relative link: `![Step 1: Upload Static QRIS](./01-setup.png)`. Never use `file://` URLs or absolute local paths (`C:\...`, `/Users/...`).
4. **English primary + optional second language:** Write the primary section in English. Add a translated section (default **Bahasa Indonesia**, or another language requested by the user) when requested or when existing docs in the repository use bilingual sections.
5. **Pass `verify-doc` before presenting:** Run `feature-check verify-doc --dir docs/features/<feature-slug>` (add `--non-ui` for backend/API/CLI-only features) and confirm exit code `0`.

## Template (English primary + optional Bahasa Indonesia)

Omit the top language switcher and `## Bahasa Indonesia` section if the repository is English-only and no translation was requested.

```markdown
# <Feature Title>

[English](#english) | [Bahasa Indonesia](#bahasa-indonesia)

---

## English

### Feature Overview
Concise explanation of what the feature solves, who uses it, and its primary guarantee.

### How to Run & Verify

#### Prerequisites
- Runtime / services required and any isolated test credentials or seed data.

#### Start the Real Built App (Isolated State)
```bash
# Example: build and boot against a temporary DB on an unused port
npm run build
PORT=3055 DB_PATH=./tmp/test.db NODE_ENV=production node build
```

#### Step-by-Step Walkthrough
1. Open `http://127.0.0.1:3055/<route>` and sign in as `<role>`.
2. Perform `<setup action>` and confirm `<expected result>`.
3. Trigger `<main flow>` and verify `<fallback / success / persistence>`.

### Visual Proof

> Verified against the real production build (`NODE_ENV=production`) on isolated temp state.
> Viewports: Desktop (`1280x800`) / Mobile (`430x880 @2x`).

#### 1. Initial / Setup State
Short caption explaining what the screenshot proves.

![Step 1: Initial / Setup State](./01-setup.png)

#### 2. Trigger State
Short caption explaining what the screenshot proves.

![Step 2: Trigger State](./02-trigger.png)

#### 3. Intermediate / Fallback / Error State
Short caption explaining what the screenshot proves.

![Step 3: Fallback State](./03-fallback.png)

#### 4. Active Interaction State
Short caption explaining what the screenshot proves.

![Step 4: Active Interaction State](./04-interaction.png)

#### 5. Success State
Short caption explaining what the screenshot proves.

![Step 5: Success State](./05-success.png)

#### 6. Downstream Persistence State
Short caption explaining what the screenshot proves.

![Step 6: Downstream Persistence State](./06-persistence.png)

### Behavior & Rules
- **Role / Auth rules:** Who can access or mutate what.
- **Validation & fallbacks:** Timeouts, offline behavior, error recovery.
- **Production vs. development behavior:** Dev-only toggles hidden/disabled in production.
- **Accounting / persistence invariants:** Atomic writes, side effects, non-pollution guarantees.

### Key Files & Endpoints
- `path/to/route/+server.js` (`GET`, `POST`, `DELETE`)
- `path/to/service.js`
- `path/to/Component.svelte`

---

## Bahasa Indonesia

### Ringkasan Fitur
Penjelasan singkat masalah yang diselesaikan fitur ini dan jaminan utamanya.

### Cara Menjalankan & Verifikasi
1. Jalankan build produksi dan boot aplikasi pada port serta database sementara yang terisolasi.
2. Buka `http://127.0.0.1:3055/<route>` dan ikuti langkah pengujian seperti pada bagian [Visual Proof](#visual-proof).

### Perilaku & Aturan Utama
- Ringkasan aturan izin akses, fallback, validasi, dan penyimpanan data.
```

## Non-UI features (`--non-ui`)

When a feature has no browser UI (API endpoint, worker, or CLI):
- Keep the exact same folder path `docs/features/<feature-slug>/<feature-slug>.md`.
- Replace `### Visual Proof` with `### Verification Proof` containing the real commands executed against the built process and their observed outputs in fenced code blocks.
- Validate with `feature-check verify-doc --dir docs/features/<feature-slug> --non-ui`.
