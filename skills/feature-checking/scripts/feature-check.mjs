#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp"]);
const VIEWPORT_PRESETS = {
  desktop: { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false },
  mobile: { width: 430, height: 880, deviceScaleFactor: 2, mobile: true }
};

function fail(message) {
  console.error(`ERROR: ${message}`);
  process.exit(1);
}

function printHelp() {
  console.log(`Usage:
  node feature-check.mjs find-browser [--browser <path>]
  node feature-check.mjs run --scenario <file.json> [--browser <path>] [--out-dir <dir>]
  node feature-check.mjs verify-doc --dir <docs/features/<slug>> [--doc <name.md>] [--non-ui]

Subcommands:
  find-browser   Locate an installed Chrome, Edge, or Chromium binary.
  run            Boot optional server + headless browser, execute CDP scenario, save PNGs.
  verify-doc     Validate co-located feature documentation and embedded relative screenshots.`);
}

function parseFlags(argv, allowedValueFlags, allowedBoolFlags) {
  const values = {};
  const flags = new Set();

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      flags.add("--help");
      continue;
    }

    const eqIndex = arg.indexOf("=");
    const key = eqIndex >= 0 ? arg.slice(0, eqIndex) : arg;

    if (allowedBoolFlags.has(key)) {
      if (eqIndex >= 0) fail(`${key} does not take a value.`);
      flags.add(key);
      continue;
    }

    if (allowedValueFlags.has(key)) {
      const value = eqIndex >= 0 ? arg.slice(eqIndex + 1) : argv[i + 1];
      if (!value || (eqIndex < 0 && value.startsWith("--"))) {
        fail(`Missing value for ${key}.`);
      }
      if (eqIndex < 0) i += 1;
      values[key] = value;
      continue;
    }

    fail(`Unknown option "${arg}". Run with --help for usage.`);
  }

  return { values, flags };
}

function findInPath(binaryName) {
  const pathEnv = process.env.PATH || "";
  const separator = process.platform === "win32" ? ";" : ":";
  const extensions =
    process.platform === "win32" ? ["", ".exe", ".cmd", ".bat"] : [""];

  for (const dir of pathEnv.split(separator)) {
    if (!dir) continue;
    for (const ext of extensions) {
      const candidate = path.join(dir, `${binaryName}${ext}`);
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    }
  }
  return null;
}

function findBrowser(overridePath) {
  const candidates = [];
  if (overridePath) candidates.push(overridePath);
  if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH);

  if (process.platform === "win32") {
    const localAppData = process.env.LOCALAPPDATA || "";
    candidates.push(
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
      path.join(localAppData, "Google\\Chrome\\Application\\chrome.exe"),
      "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
      "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
      path.join(localAppData, "Microsoft\\Edge\\Application\\msedge.exe")
    );
  } else if (process.platform === "darwin") {
    candidates.push(
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Chromium.app/Contents/MacOS/Chromium"
    );
  } else {
    candidates.push(
      "/usr/bin/google-chrome",
      "/usr/bin/google-chrome-stable",
      "/usr/bin/chromium",
      "/usr/bin/chromium-browser",
      "/usr/bin/microsoft-edge",
      "/snap/bin/chromium"
    );
  }

  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }

  for (const name of [
    "google-chrome",
    "google-chrome-stable",
    "chromium",
    "chromium-browser",
    "msedge",
    "chrome"
  ]) {
    const resolved = findInPath(name);
    if (resolved) return resolved;
  }

  return null;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function killProcessTree(child) {
  if (!child || !child.pid) return;
  try {
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
        stdio: "ignore"
      });
    } else {
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch {
        child.kill("SIGTERM");
      }
      setTimeout(() => {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          // Process already exited.
        }
      }, 300).unref();
    }
  } catch {
    // Ignore cleanup errors for already-exited processes.
  }
}

async function removeDirWithRetry(dirPath) {
  if (!dirPath || !fs.existsSync(dirPath)) return;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      fs.rmSync(dirPath, { recursive: true, force: true });
      return;
    } catch {
      await sleep(150);
    }
  }
}

async function waitForHttp(url, timeoutMs, label, getEarlyFailure) {
  const deadline = Date.now() + timeoutMs;
  let lastError = "no response";
  while (Date.now() < deadline) {
    if (getEarlyFailure) {
      const failure = getEarlyFailure();
      if (failure) throw new Error(failure);
    }
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (response.status < 500) return response;
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error.message;
    }
    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${label} at ${url} (${lastError}).`);
}

async function waitForCdpTarget(debugPort, timeoutMs = 15000, getEarlyFailure) {
  const listUrl = `http://127.0.0.1:${debugPort}/json/list`;
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (getEarlyFailure) {
      const failure = getEarlyFailure();
      if (failure) throw new Error(failure);
    }
    try {
      const response = await fetch(listUrl, { signal: AbortSignal.timeout(2000) });
      if (response.ok) {
        const targets = await response.json();
        const page = targets.find(
          (item) => item.type === "page" && item.webSocketDebuggerUrl
        );
        if (page) return page.webSocketDebuggerUrl;
      }
    } catch {
      // Browser debugging endpoint not ready yet.
    }
    await sleep(150);
  }
  throw new Error(`Timed out waiting for Chrome DevTools target on port ${debugPort}.`);
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 0;
    this.pending = new Map();
    this.eventListeners = new Map();
  }

  connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;

      const onOpen = () => {
        ws.removeEventListener("error", onOpenError);
        resolve();
      };
      const onOpenError = (event) => {
        reject(new Error(`CDP WebSocket connection failed: ${event.message || "error"}`));
      };

      ws.addEventListener("open", onOpen, { once: true });
      ws.addEventListener("error", onOpenError, { once: true });

      ws.addEventListener("message", (event) => {
        const payload = JSON.parse(String(event.data));
        if (payload.id !== undefined) {
          const entry = this.pending.get(payload.id);
          if (!entry) return;
          this.pending.delete(payload.id);
          if (payload.error) {
            entry.reject(new Error(`CDP ${entry.method}: ${payload.error.message}`));
          } else {
            entry.resolve(payload.result || {});
          }
          return;
        }

        if (payload.method) {
          const listeners = this.eventListeners.get(payload.method);
          if (!listeners) return;
          for (const listener of [...listeners]) {
            listener(payload.params || {});
          }
        }
      });

      ws.addEventListener("close", () => {
        for (const [, entry] of this.pending) {
          entry.reject(new Error("CDP WebSocket closed before response."));
        }
        this.pending.clear();
      });
    });
  }

  send(method, params = {}) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error(`CDP socket is not open for ${method}.`));
    }
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { method, resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  waitForEvent(method, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const listeners = this.eventListeners.get(method) || new Set();
      this.eventListeners.set(method, listeners);

      const timer = setTimeout(() => {
        listeners.delete(handler);
        reject(new Error(`Timed out waiting for CDP event ${method}.`));
      }, timeoutMs);

      const handler = (params) => {
        clearTimeout(timer);
        listeners.delete(handler);
        resolve(params);
      };

      listeners.add(handler);
    });
  }

  async evaluate(expression) {
    const result = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true
    });
    if (result.exceptionDetails) {
      const detail =
        result.exceptionDetails.exception?.description ||
        result.exceptionDetails.text ||
        "Evaluation error";
      throw new Error(`Page evaluation failed: ${detail}`);
    }
    return result.result?.value;
  }

  close() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.close();
    }
  }
}

function resolveViewport(viewport) {
  if (typeof viewport === "string") {
    const preset = VIEWPORT_PRESETS[viewport];
    if (!preset) {
      throw new Error(
        `Unknown viewport preset "${viewport}". Use "desktop", "mobile", or { width, height }.`
      );
    }
    return preset;
  }
  if (viewport && typeof viewport === "object" && viewport.width && viewport.height) {
    return {
      width: Number(viewport.width),
      height: Number(viewport.height),
      deviceScaleFactor: Number(viewport.deviceScaleFactor || 1),
      mobile: Boolean(viewport.mobile)
    };
  }
  return VIEWPORT_PRESETS.desktop;
}

async function applyViewport(cdp, viewport) {
  const metrics = resolveViewport(viewport);
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: metrics.width,
    height: metrics.height,
    deviceScaleFactor: metrics.deviceScaleFactor,
    mobile: metrics.mobile
  });
}

function ensureSafeOutputFile(outDir, filename) {
  if (!filename || typeof filename !== "string") {
    throw new Error("Screenshot step requires a non-empty \"file\" name.");
  }
  const resolvedOut = path.resolve(outDir);
  const targetPath = path.resolve(resolvedOut, filename);
  const relative = path.relative(resolvedOut, targetPath);
  if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error(`Screenshot file "${filename}" escapes output directory "${outDir}".`);
  }
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  return targetPath;
}

async function executeStep(cdp, step, outDir, scenarioDir) {
  const action = step.action;
  if (!action) throw new Error("Every scenario step must specify an \"action\".");

  if (action === "viewport") {
    await applyViewport(cdp, step.viewport);
    return;
  }

  if (action === "navigate") {
    if (!step.url) throw new Error("navigate step requires \"url\".");
    const loadPromise = cdp.waitForEvent("Page.loadEventFired", step.timeoutMs || 20000).catch(() => null);
    await cdp.send("Page.navigate", { url: step.url });
    await loadPromise;
    await sleep(step.delayMs ?? 400);
    return;
  }

  if (action === "wait") {
    await sleep(Number(step.ms || 0));
    return;
  }

  if (action === "waitForSelector") {
    if (!step.selector) throw new Error("waitForSelector step requires \"selector\".");
    const timeoutMs = Number(step.timeoutMs || 10000);
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const found = await cdp.evaluate(
        `Boolean(document.querySelector(${JSON.stringify(step.selector)}))`
      );
      if (found) return;
      await sleep(100);
    }
    throw new Error(`Timed out waiting for selector "${step.selector}".`);
  }

  if (action === "click") {
    if (!step.selector && !step.text) {
      throw new Error("click step requires \"selector\" or \"text\".");
    }
    const index = Number(step.index || 0);
    const clicked = await cdp.evaluate(`(() => {
      const selector = ${JSON.stringify(step.selector || null)};
      const text = ${JSON.stringify(step.text || null)};
      const index = ${index};
      let el = null;
      if (selector) {
        const list = Array.from(document.querySelectorAll(selector));
        el = list[index] || null;
      } else if (text) {
        const candidates = Array.from(
          document.querySelectorAll("button, a, [role='button'], input[type='submit'], input[type='button'], label")
        ).filter((node) => {
          const rect = node.getBoundingClientRect();
          const content = (node.innerText || node.textContent || node.value || "").trim();
          return rect.width > 0 && rect.height > 0 && content.includes(text);
        });
        el = candidates[index] || null;
      }
      if (!el) return false;
      el.scrollIntoView({ block: "center", inline: "center" });
      el.click();
      return true;
    })()`);
    if (!clicked) {
      throw new Error(`Could not find clickable element (${step.selector || `text="${step.text}"`}).`);
    }
    await sleep(step.delayMs ?? 200);
    return;
  }

  if (action === "fill") {
    if (!step.selector) throw new Error("fill step requires \"selector\".");
    const ok = await cdp.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(step.selector)});
      if (!el) return false;
      el.scrollIntoView({ block: "center" });
      el.focus();
      const proto = el.tagName === "TEXTAREA"
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
      if (setter) {
        setter.call(el, ${JSON.stringify(String(step.value ?? ""))});
      } else {
        el.value = ${JSON.stringify(String(step.value ?? ""))};
      }
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    })()`);
    if (!ok) throw new Error(`Could not find input "${step.selector}" for fill.`);
    return;
  }

  if (action === "select") {
    if (!step.selector) throw new Error("select step requires \"selector\".");
    const ok = await cdp.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(step.selector)});
      if (!el) return false;
      el.scrollIntoView({ block: "center" });
      el.value = ${JSON.stringify(String(step.value ?? ""))};
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    })()`);
    if (!ok) throw new Error(`Could not find select "${step.selector}".`);
    await sleep(step.delayMs ?? 200);
    return;
  }

  if (action === "scroll") {
    await cdp.evaluate(`(() => {
      const selector = ${JSON.stringify(step.selector || null)};
      if (selector) {
        const el = document.querySelector(selector);
        if (el) el.scrollIntoView({ block: "center" });
        return;
      }
      window.scrollTo(${Number(step.x || 0)}, ${Number(step.y || 0)});
    })()`);
    await sleep(150);
    return;
  }

  if (action === "upload") {
    if (!step.selector || !Array.isArray(step.files) || step.files.length === 0) {
      throw new Error("upload step requires \"selector\" and non-empty \"files\" array.");
    }
    const resolvedFiles = step.files.map((filePath) => {
      const abs = path.isAbsolute(filePath)
        ? filePath
        : path.resolve(scenarioDir, filePath);
      if (!fs.existsSync(abs)) {
        throw new Error(`Upload file does not exist: ${abs}`);
      }
      return abs;
    });
    const doc = await cdp.send("DOM.getDocument", { depth: -1 });
    const query = await cdp.send("DOM.querySelector", {
      nodeId: doc.root.nodeId,
      selector: step.selector
    });
    if (!query.nodeId) {
      throw new Error(`Could not find file input "${step.selector}" for upload.`);
    }
    await cdp.send("DOM.setFileInputFiles", {
      nodeId: query.nodeId,
      files: resolvedFiles
    });
    await sleep(step.delayMs ?? 250);
    return;
  }

  if (action === "eval") {
    if (!step.expression) throw new Error("eval step requires \"expression\".");
    await cdp.evaluate(step.expression);
    return;
  }

  if (action === "assertText") {
    if (step.contains === undefined) {
      throw new Error("assertText step requires \"contains\".");
    }
    const selector = step.selector || "body";
    const text = await cdp.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      return el ? (el.innerText || el.textContent || "") : null;
    })()`);
    if (text === null) {
      throw new Error(`assertText selector "${selector}" not found.`);
    }
    if (!String(text).includes(String(step.contains))) {
      const snippet = String(text).replace(/\s+/g, " ").slice(0, 220);
      throw new Error(
        `assertText failed on "${selector}": expected "${step.contains}", got "${snippet}".`
      );
    }
    return;
  }

  if (action === "screenshot") {
    const targetPath = ensureSafeOutputFile(outDir, step.file);
    const params = { format: "png" };
    if (step.fullPage) {
      const metrics = await cdp.send("Page.getLayoutMetrics");
      const contentSize = metrics.cssContentSize || metrics.contentSize;
      if (contentSize) {
        params.captureBeyondViewport = true;
        params.clip = {
          x: 0,
          y: 0,
          width: Math.ceil(contentSize.width),
          height: Math.ceil(contentSize.height),
          scale: 1
        };
      }
    }
    const { data } = await cdp.send("Page.captureScreenshot", params);
    const buffer = Buffer.from(data, "base64");
    if (buffer.length < PNG_MAGIC.length || !buffer.subarray(0, 8).equals(PNG_MAGIC)) {
      throw new Error(`Captured screenshot "${step.file}" is not a valid PNG.`);
    }
    fs.writeFileSync(targetPath, buffer);
    console.log(`Captured ${targetPath} (${buffer.length} bytes)`);
    return;
  }

  throw new Error(`Unsupported step action "${action}".`);
}

async function runScenario(argv) {
  const { values, flags } = parseFlags(
    argv,
    new Set(["--scenario", "--browser", "--out-dir"]),
    new Set()
  );
  if (flags.has("--help")) {
    printHelp();
    return;
  }
  if (typeof WebSocket !== "function") {
    fail("Node.js 22+ (built-in WebSocket) is required for feature-check.mjs run. Use feature-check.py instead.");
  }
  if (!values["--scenario"]) {
    fail("run requires --scenario <path/to/scenario.json>.");
  }

  const scenarioPath = path.resolve(values["--scenario"]);
  if (!fs.existsSync(scenarioPath)) {
    fail(`Scenario file not found: ${scenarioPath}`);
  }

  let scenario;
  try {
    scenario = JSON.parse(fs.readFileSync(scenarioPath, "utf8"));
  } catch (error) {
    fail(`Invalid scenario JSON: ${error.message}`);
  }

  const scenarioDir = path.dirname(scenarioPath);
  const outDir = path.resolve(values["--out-dir"] || scenario.outDir || process.cwd());
  const browserPath = findBrowser(values["--browser"]);
  if (!browserPath) {
    fail("Could not locate Chrome, Edge, or Chromium. Pass --browser <path> or set CHROME_PATH.");
  }

  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "feature-check-profile-"));
  let serverProc = null;
  let browserProc = null;
  let cdp = null;

  const cleanup = () => {
    try {
      if (cdp) cdp.close();
    } catch {
      // Ignore socket close error.
    }
    killProcessTree(browserProc);
    killProcessTree(serverProc);
  };

  const onSignal = (signal) => {
    cleanup();
    process.exit(signal === "SIGINT" ? 130 : 143);
  };
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);

  try {
    if (scenario.server) {
      const serverCfg = scenario.server;
      if (!Array.isArray(serverCfg.cmd) || serverCfg.cmd.length === 0) {
        throw new Error("scenario.server.cmd must be a non-empty string array.");
      }
      const [command, ...cmdArgs] = serverCfg.cmd;
      serverProc = spawn(command, cmdArgs, {
        cwd: serverCfg.cwd ? path.resolve(scenarioDir, serverCfg.cwd) : process.cwd(),
        env: { ...process.env, ...(serverCfg.env || {}) },
        stdio: "pipe",
        detached: process.platform !== "win32"
      });

      let serverStderr = "";
      let serverExitError = null;
      serverProc.stderr?.on("data", (chunk) => {
        serverStderr = (serverStderr + String(chunk)).slice(-2000);
      });
      serverProc.on("exit", (code) => {
        if (code !== null && code !== 0) {
          serverExitError = `Target server exited early with code ${code}${
            serverStderr ? `:\n${serverStderr.trim()}` : "."
          }`;
        }
      });

      if (serverCfg.readyUrl) {
        await waitForHttp(
          serverCfg.readyUrl,
          Number(serverCfg.readyTimeoutMs || 20000),
          "target server",
          () => serverExitError
        );
      } else {
        await sleep(1000);
        if (serverExitError) throw new Error(serverExitError);
      }
    }

    const debugPort = await getFreePort();
    const initialViewport = resolveViewport(scenario.viewport || "desktop");
    browserProc = spawn(
      browserPath,
      [
        "--headless=new",
        "--disable-gpu",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-background-networking",
        `--remote-debugging-port=${debugPort}`,
        `--user-data-dir=${profileDir}`,
        `--window-size=${initialViewport.width},${initialViewport.height}`,
        "about:blank"
      ],
      {
        stdio: ["ignore", "ignore", "pipe"],
        detached: process.platform !== "win32"
      }
    );

    let browserStderr = "";
    let browserExitError = null;
    browserProc.stderr?.on("data", (chunk) => {
      browserStderr = (browserStderr + String(chunk)).slice(-1500);
    });
    browserProc.on("exit", (code) => {
      if (code !== null && code !== 0) {
        browserExitError = `Headless browser exited early with code ${code}${
          browserStderr ? `:\n${browserStderr.trim()}` : "."
        }`;
      }
    });

    const wsUrl = await waitForCdpTarget(debugPort, 15000, () => browserExitError);
    cdp = new CdpClient(wsUrl);
    await cdp.connect();
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("DOM.enable");
    await applyViewport(cdp, initialViewport);

    const steps = Array.isArray(scenario.steps) ? scenario.steps : [];
    for (let index = 0; index < steps.length; index += 1) {
      await executeStep(cdp, steps[index], outDir, scenarioDir);
    }

    console.log(`Scenario completed successfully (${steps.length} steps).`);
  } finally {
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
    cleanup();
    await removeDirWithRetry(profileDir);
  }
}

function stripCodeFences(markdown) {
  const lines = markdown.split(/\r?\n/);
  const kept = [];
  let inFence = false;
  for (const line of lines) {
    if (/^\s*(`{3,}|~{3,})/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (!inFence) kept.push(line);
  }
  return kept.join("\n");
}

function isAbsoluteOrFileUrl(target) {
  return (
    /^file:\/\//i.test(target) ||
    /^[a-zA-Z]:[\\/]/.test(target) ||
    /^\/(Users|home|tmp|var|etc|opt|mnt|Volumes)\//.test(target)
  );
}

function verifyDoc(argv) {
  const { values, flags } = parseFlags(
    argv,
    new Set(["--dir", "--doc"]),
    new Set(["--non-ui"])
  );
  if (flags.has("--help")) {
    printHelp();
    return;
  }
  if (!values["--dir"]) {
    fail("verify-doc requires --dir <docs/features/<slug>>.");
  }

  const featureDir = path.resolve(values["--dir"]);
  if (!fs.existsSync(featureDir) || !fs.statSync(featureDir).isDirectory()) {
    fail(`Feature directory not found: ${featureDir}`);
  }

  const slug = path.basename(featureDir);
  const docName = values["--doc"] || `${slug}.md`;
  const docPath = path.resolve(featureDir, docName);
  const nonUi = flags.has("--non-ui");
  const errors = [];

  if (!fs.existsSync(docPath) || !fs.statSync(docPath).isFile()) {
    fail(`Feature doc not found: ${docPath}`);
  }

  const rawMarkdown = fs.readFileSync(docPath, "utf8");
  if (!rawMarkdown.trim()) {
    errors.push(`Feature doc "${docName}" is empty.`);
  }

  const prose = stripCodeFences(rawMarkdown);

  const hasHowToRun =
    /^#{2,3}\s+.*(how to run|cara menjalankan|running|setup\s*&\s*run|run\s*&\s*verify|run and verify)/im.test(
      prose
    );
  if (!hasHowToRun) {
    errors.push(
      `Missing a "How to Run" section heading in "${docName}" (e.g. "### How to Run & Verify").`
    );
  }

  const linkRegex = /(!?)\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  const embeddedImages = new Set();

  for (const match of prose.matchAll(linkRegex)) {
    const isImage = match[1] === "!";
    const rawTarget = match[2].replace(/^<|>$/g, "");

    if (isAbsoluteOrFileUrl(rawTarget)) {
      errors.push(`Forbidden local/file URL "${rawTarget}" in "${docName}". Use relative paths.`);
      continue;
    }

    if (!isImage) continue;
    if (/^https?:\/\//i.test(rawTarget)) continue;

    if (rawTarget.includes("\\")) {
      errors.push(`Use forward slashes in relative image path "${rawTarget}".`);
    }

    const cleanTarget = rawTarget.split(/[?#]/)[0];
    const resolvedImage = path.resolve(featureDir, cleanTarget);
    const relativeToDir = path.relative(featureDir, resolvedImage);
    if (
      !relativeToDir ||
      relativeToDir === ".." ||
      relativeToDir.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relativeToDir)
    ) {
      errors.push(`Embedded image "${rawTarget}" escapes feature directory "${featureDir}".`);
      continue;
    }

    if (!fs.existsSync(resolvedImage) || !fs.statSync(resolvedImage).isFile()) {
      errors.push(`Embedded image "${rawTarget}" does not exist on disk.`);
      continue;
    }

    embeddedImages.add(relativeToDir.split(path.sep).join("/"));
  }

  const diskImages = fs
    .readdirSync(featureDir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        !entry.name.startsWith(".") &&
        IMAGE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())
    )
    .map((entry) => entry.name)
    .sort();

  for (const imgName of diskImages) {
    const fullPath = path.join(featureDir, imgName);
    const stat = fs.statSync(fullPath);
    if (stat.size === 0) {
      errors.push(`Image file "${imgName}" is 0 bytes.`);
      continue;
    }
    if (path.extname(imgName).toLowerCase() === ".png") {
      const header = Buffer.alloc(8);
      const fd = fs.openSync(fullPath, "r");
      try {
        fs.readSync(fd, header, 0, 8, 0);
      } finally {
        fs.closeSync(fd);
      }
      if (!header.equals(PNG_MAGIC)) {
        errors.push(`File "${imgName}" does not have a valid PNG header.`);
      }
    }
  }

  if (nonUi) {
    const hasProofSection =
      /^#{2,3}\s+.*(verification|proof|bukti|output)/im.test(prose);
    if (!hasProofSection) {
      errors.push(
        `Non-UI feature doc "${docName}" must include a Verification / Proof heading.`
      );
    }
  } else {
    if (diskImages.length === 0) {
      errors.push(
        `No screenshots found in "${featureDir}". Capture real-app PNG screenshots or pass --non-ui for non-UI features.`
      );
    }

    for (const imgName of diskImages) {
      if (!embeddedImages.has(imgName)) {
        errors.push(
          `Image "${imgName}" exists in "${featureDir}" but is not embedded in "${docName}". Embed it with ![...](./${imgName}) or delete it if obsolete.`
        );
      }
    }
  }

  if (errors.length > 0) {
    console.error(`verify-doc FAILED for ${docPath}:`);
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log(
    `verify-doc PASSED for ${docPath} (${
      nonUi ? "non-ui mode" : `${diskImages.length} screenshot(s) verified & embedded`
    }).`
  );
}

async function main() {
  const [subcommand, ...rest] = process.argv.slice(2);
  if (!subcommand || subcommand === "--help" || subcommand === "-h") {
    printHelp();
    return;
  }

  if (subcommand === "find-browser") {
    const { values, flags } = parseFlags(rest, new Set(["--browser"]), new Set());
    if (flags.has("--help")) {
      printHelp();
      return;
    }
    const browserPath = findBrowser(values["--browser"]);
    if (!browserPath) {
      fail("No Chrome, Edge, or Chromium installation found.");
    }
    console.log(browserPath);
    return;
  }

  if (subcommand === "run") {
    await runScenario(rest);
    return;
  }

  if (subcommand === "verify-doc") {
    verifyDoc(rest);
    return;
  }

  fail(`Unknown subcommand "${subcommand}". Run with --help for usage.`);
}

main().catch((error) => {
  fail(error.message || String(error));
});
