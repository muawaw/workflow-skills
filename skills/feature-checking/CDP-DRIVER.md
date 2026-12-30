# Zero-Dependency CDP Driver Reference

Use the bundled zero-dependency scripts to drive headless Chrome or Edge over Chrome DevTools Protocol (CDP). Because CDP talks to `http://127.0.0.1:<port>` over HTTP and WebSocket, the **target app can be written in any language** (Node, Python, Go, Rust, PHP, Ruby, Java, .NET, or static files).

## Runtime selection order

Pick the first available runtime on the machine:

1. **Node.js 22+ (primary):**
   `node <skill-dir>/scripts/feature-check.mjs <subcommand> ...`
2. **Python 3.9+ stdlib (fallback):**
   `python3 <skill-dir>/scripts/feature-check.py <subcommand> ...` (or `py -3` on Windows)
3. **Existing repo E2E tool (last resort only):**
   If neither Node 22+ nor Python 3.9+ is available, reuse Playwright or Puppeteer only if the target project already has it installed. Do not install Playwright or Puppeteer just to capture screenshots.

## Subcommands

Both `feature-check.mjs` and `feature-check.py` share the exact same CLI interface:

```bash
# 1. Verify Chrome or Edge binary detection
feature-check find-browser [--browser <path>]

# 2. Boot optional server + headless browser, execute scenario, capture PNGs, clean up
feature-check run --scenario <path/to/scenario.json> [--browser <path>] [--out-dir <dir>]

# 3. Run the deterministic feature-doc completion gate
feature-check verify-doc --dir docs/features/<feature-slug> [--doc <feature-slug>.md] [--non-ui]
```

## Scenario JSON schema

Write a temporary scenario file outside the repo (for example in your scratch or OS temp directory) and pass it to `run --scenario`:

```json
{
  "outDir": "docs/features/checkout-flow",
  "viewport": "mobile",
  "server": {
    "cmd": ["node", "build"],
    "cwd": "/path/to/worktree",
    "env": {
      "PORT": "3055",
      "ORIGIN": "http://127.0.0.1:3055",
      "DB_PATH": "/tmp/test-checkout.db",
      "NODE_ENV": "production",
      "COOKIE_SECURE": "false"
    },
    "readyUrl": "http://127.0.0.1:3055/health",
    "readyTimeoutMs": 20000
  },
  "steps": [
    { "action": "navigate", "url": "http://127.0.0.1:3055/settings" },
    { "action": "waitForSelector", "selector": "input[type='file']" },
    { "action": "upload", "selector": "input[type='file']", "files": ["/tmp/sample-qris.png"] },
    { "action": "click", "selector": "button[type='submit']" },
    { "action": "wait", "ms": 500 },
    { "action": "screenshot", "file": "01-setup-upload.png" },

    { "action": "viewport", "viewport": "desktop" },
    { "action": "navigate", "url": "http://127.0.0.1:3055/" },
    { "action": "fill", "selector": "#search", "value": "Kopi Susu" },
    { "action": "click", "text": "Confirm Paid" },
    { "action": "assertText", "selector": "body", "contains": "Paid" },
    { "action": "screenshot", "file": "02-success-desktop.png", "fullPage": true }
  ]
}
```

### Supported viewport presets

- `"desktop"`: `{ "width": 1280, "height": 800, "deviceScaleFactor": 1, "mobile": false }`
- `"mobile"`: `{ "width": 430, "height": 880, "deviceScaleFactor": 2, "mobile": true }`
- Or pass a custom object: `{ "width": 1440, "height": 900, "deviceScaleFactor": 1, "mobile": false }`.

### Supported step actions

| Action | Required fields | Optional fields | Behavior |
|---|---|---|---|
| `navigate` | `url` | `delayMs` (default `400`) | Navigates via `Page.navigate`, waits for `loadEventFired` plus settle delay. |
| `viewport` | `viewport` | — | Switches device metrics mid-scenario (`"desktop"`, `"mobile"`, or custom object). |
| `wait` | `ms` | — | Waits a fixed number of milliseconds. |
| `waitForSelector` | `selector` | `timeoutMs` (default `10000`) | Polls until `document.querySelector(selector)` is truthy. |
| `click` | `selector` or `text` | `index` (default `0`) | Scrolls element into view and clicks it; `text` matches visible button/link/clickable elements containing the text. |
| `fill` | `selector`, `value` | — | Sets input/textarea value and dispatches `input` and `change` events (works with React, Svelte, Vue, plain HTML). |
| `select` | `selector`, `value` | — | Selects an `<option>` value on a `<select>` and dispatches `input` and `change`. |
| `scroll` | `selector` or `y` | `x` (default `0`) | Scrolls an element into view or scrolls window to `(x, y)`. |
| `upload` | `selector`, `files` | — | Uses real CDP `DOM.getDocument` + `DOM.querySelector` + `DOM.setFileInputFiles` to attach local files to `<input type="file">`. |
| `eval` | `expression` | — | Evaluates JavaScript in page context (awaited if returning a Promise). Useful for setting auth cookies/localStorage or reading state. |
| `assertText` | `contains` | `selector` (default `"body"`) | Fails the run with a clear error if the target element's `innerText` does not include `contains`. |
| `screenshot` | `file` | `fullPage` (default `false`) | Captures PNG via `Page.captureScreenshot` and writes it to `<outDir>/<file>`. |

## Browser discovery & cleanup

- **Discovery order:** `--browser` flag → `CHROME_PATH` env var → standard Chrome, Edge, and Chromium paths on Windows, macOS, and Linux → PATH lookup (`google-chrome`, `chromium`, `chromium-browser`, `msedge`).
- **Process cleanup:** Both scripts trap `SIGINT`/`SIGTERM` and run a `finally` block that kills the entire browser and server process trees (using `taskkill /PID <pid> /T /F` on Windows and process-group signals on POSIX) and deletes the temporary Chromium `--user-data-dir`.
