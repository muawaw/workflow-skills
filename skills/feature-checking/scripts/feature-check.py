#!/usr/bin/env python3
"""Zero-dependency Python 3 stdlib CDP runner and feature-doc verification gate."""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import os
import platform
import re
import shutil
import signal
import socket
import struct
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp"}
VIEWPORT_PRESETS: dict[str, dict[str, Any]] = {
    "desktop": {"width": 1280, "height": 800, "deviceScaleFactor": 1, "mobile": False},
    "mobile": {"width": 430, "height": 880, "deviceScaleFactor": 2, "mobile": True},
}


def fail(message: str) -> None:
    print(f"ERROR: {message}", file=sys.stderr)
    sys.exit(1)


def find_browser(override: str | None = None) -> str | None:
    candidates: list[str] = []
    if override:
        candidates.append(override)
    env_chrome = os.environ.get("CHROME_PATH")
    if env_chrome:
        candidates.append(env_chrome)

    system = platform.system()
    if system == "Windows":
        local_app = os.environ.get("LOCALAPPDATA", "")
        candidates.extend(
            [
                r"C:\Program Files\Google\Chrome\Application\chrome.exe",
                r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
                os.path.join(local_app, r"Google\Chrome\Application\chrome.exe"),
                r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
                r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
                os.path.join(local_app, r"Microsoft\Edge\Application\msedge.exe"),
            ]
        )
    elif system == "Darwin":
        candidates.extend(
            [
                "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
                "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
                "/Applications/Chromium.app/Contents/MacOS/Chromium",
            ]
        )
    else:
        candidates.extend(
            [
                "/usr/bin/google-chrome",
                "/usr/bin/google-chrome-stable",
                "/usr/bin/chromium",
                "/usr/bin/chromium-browser",
                "/usr/bin/microsoft-edge",
                "/snap/bin/chromium",
            ]
        )

    for candidate in candidates:
        if candidate and os.path.isfile(candidate):
            return candidate

    for name in (
        "google-chrome",
        "google-chrome-stable",
        "chromium",
        "chromium-browser",
        "msedge",
        "chrome",
    ):
        found = shutil.which(name)
        if found:
            return found

    return None


def get_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def kill_process_tree(proc: subprocess.Popen[Any] | None) -> None:
    if proc is None or proc.pid is None:
        return
    try:
        if platform.system() == "Windows":
            subprocess.run(
                ["taskkill", "/PID", str(proc.pid), "/T", "/F"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                check=False,
            )
        else:
            try:
                os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
            except OSError:
                proc.terminate()
            time.sleep(0.25)
            try:
                os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
            except OSError:
                pass
    except OSError:
        pass


def remove_dir_with_retry(dir_path: str) -> None:
    if not dir_path or not os.path.exists(dir_path):
        return
    for _ in range(6):
        try:
            shutil.rmtree(dir_path, ignore_errors=False)
            return
        except OSError:
            time.sleep(0.15)
    shutil.rmtree(dir_path, ignore_errors=True)


def wait_for_http(url: str, timeout_ms: int, label: str, proc: subprocess.Popen[Any] | None = None) -> None:
    deadline = time.monotonic() + (timeout_ms / 1000.0)
    last_error = "no response"
    while time.monotonic() < deadline:
        if proc is not None and proc.poll() is not None:
            stderr_out = ""
            if proc.stderr is not None:
                try:
                    stderr_out = proc.stderr.read().decode("utf-8", errors="replace").strip()[-2000:]
                except Exception:  # noqa: BLE001
                    pass
            detail = f":\n{stderr_out}" if stderr_out else "."
            raise RuntimeError(f"Target server exited early with code {proc.returncode}{detail}")
        try:
            with urllib.request.urlopen(url, timeout=2) as resp:
                if resp.status < 500:
                    return
                last_error = f"HTTP {resp.status}"
        except urllib.error.HTTPError as err:
            if err.code < 500:
                return
            last_error = f"HTTP {err.code}"
        except Exception as exc:  # noqa: BLE001
            last_error = str(exc)
        time.sleep(0.2)
    raise RuntimeError(f"Timed out waiting for {label} at {url} ({last_error}).")


def wait_for_cdp_target(
    debug_port: int, timeout_ms: int = 15000, proc: subprocess.Popen[Any] | None = None
) -> str:
    url = f"http://127.0.0.1:{debug_port}/json/list"
    deadline = time.monotonic() + (timeout_ms / 1000.0)
    while time.monotonic() < deadline:
        if proc is not None and proc.poll() is not None:
            stderr_out = ""
            if proc.stderr is not None:
                try:
                    stderr_out = proc.stderr.read().decode("utf-8", errors="replace").strip()[-1500:]
                except Exception:  # noqa: BLE001
                    pass
            detail = f":\n{stderr_out}" if stderr_out else "."
            raise RuntimeError(f"Headless browser exited early with code {proc.returncode}{detail}")
        try:
            with urllib.request.urlopen(url, timeout=2) as resp:
                targets = json.loads(resp.read().decode("utf-8"))
                for item in targets:
                    if item.get("type") == "page" and item.get("webSocketDebuggerUrl"):
                        return str(item["webSocketDebuggerUrl"])
        except Exception:  # noqa: BLE001
            pass
        time.sleep(0.15)
    raise RuntimeError(f"Timed out waiting for Chrome DevTools target on port {debug_port}.")


class MinimalWebSocket:
    """Minimal RFC 6455 text-frame WebSocket client using Python stdlib sockets."""

    def __init__(self, ws_url: str, timeout: float = 20.0) -> None:
        parsed = urllib.parse.urlparse(ws_url)
        if parsed.scheme != "ws":
            raise RuntimeError(f"Only ws:// local CDP URLs are supported, got: {ws_url}")
        host = parsed.hostname or "127.0.0.1"
        port = parsed.port or 80
        resource = parsed.path or "/"
        if parsed.query:
            resource += f"?{parsed.query}"

        self.sock = socket.create_connection((host, port), timeout=timeout)
        self.buffer = bytearray()

        key = base64.b64encode(os.urandom(16)).decode("ascii")
        handshake = (
            f"GET {resource} HTTP/1.1\r\n"
            f"Host: {host}:{port}\r\n"
            f"Upgrade: websocket\r\n"
            f"Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\n"
            f"Sec-WebSocket-Version: 13\r\n\r\n"
        )
        self.sock.sendall(handshake.encode("ascii"))

        while b"\r\n\r\n" not in self.buffer:
            chunk = self.sock.recv(4096)
            if not chunk:
                raise RuntimeError("CDP WebSocket closed during handshake.")
            self.buffer.extend(chunk)

        sep = self.buffer.index(b"\r\n\r\n")
        header_text = self.buffer[:sep].decode("iso-8859-1")
        del self.buffer[: sep + 4]

        if "101" not in header_text.splitlines()[0]:
            raise RuntimeError(f"CDP WebSocket handshake failed: {header_text.splitlines()[0]}")

        expected_accept = base64.b64encode(
            hashlib.sha1((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode("ascii")).digest()
        ).decode("ascii")
        if expected_accept not in header_text:
            raise RuntimeError("CDP WebSocket Sec-WebSocket-Accept mismatch.")

    def _read_exact(self, length: int) -> bytes:
        while len(self.buffer) < length:
            chunk = self.sock.recv(max(4096, length - len(self.buffer)))
            if not chunk:
                raise RuntimeError("CDP WebSocket closed unexpectedly.")
            self.buffer.extend(chunk)
        data = bytes(self.buffer[:length])
        del self.buffer[:length]
        return data

    def send_text(self, text: str) -> None:
        payload = text.encode("utf-8")
        mask_key = os.urandom(4)
        length = len(payload)

        header = bytearray([0x81])
        if length < 126:
            header.append(0x80 | length)
        elif length < 65536:
            header.append(0x80 | 126)
            header.extend(struct.pack("!H", length))
        else:
            header.append(0x80 | 127)
            header.extend(struct.pack("!Q", length))

        masked = bytes(b ^ mask_key[i % 4] for i, b in enumerate(payload))
        self.sock.sendall(bytes(header) + mask_key + masked)

    def _send_pong(self, payload: bytes) -> None:
        mask_key = os.urandom(4)
        header = bytearray([0x8A, 0x80 | len(payload)])
        masked = bytes(b ^ mask_key[i % 4] for i, b in enumerate(payload))
        self.sock.sendall(bytes(header) + mask_key + masked)

    def recv_text(self, timeout: float | None = None) -> str:
        if timeout is not None:
            self.sock.settimeout(timeout)
        fragments: list[bytes] = []
        while True:
            first_two = self._read_exact(2)
            fin = (first_two[0] & 0x80) != 0
            opcode = first_two[0] & 0x0F
            masked = (first_two[1] & 0x80) != 0
            length = first_two[1] & 0x7F

            if length == 126:
                length = struct.unpack("!H", self._read_exact(2))[0]
            elif length == 127:
                length = struct.unpack("!Q", self._read_exact(8))[0]

            mask_key = self._read_exact(4) if masked else None
            payload = self._read_exact(length)
            if mask_key:
                payload = bytes(b ^ mask_key[i % 4] for i, b in enumerate(payload))

            if opcode == 0x8:
                raise RuntimeError("CDP WebSocket closed by browser.")
            if opcode == 0x9:
                self._send_pong(payload)
                continue
            if opcode == 0xA:
                continue

            fragments.append(payload)
            if fin:
                return b"".join(fragments).decode("utf-8")

    def close(self) -> None:
        try:
            self.sock.close()
        except OSError:
            pass


class CdpClient:
    def __init__(self, ws_url: str) -> None:
        self.ws = MinimalWebSocket(ws_url)
        self.next_id = 0
        self.queued_events: list[dict[str, Any]] = []

    def send(self, method: str, params: dict[str, Any] | None = None, timeout: float = 20.0) -> dict[str, Any]:
        self.next_id += 1
        req_id = self.next_id
        self.ws.send_text(json.dumps({"id": req_id, "method": method, "params": params or {}}))

        deadline = time.monotonic() + timeout
        while True:
            remaining = max(0.1, deadline - time.monotonic())
            msg = json.loads(self.ws.recv_text(timeout=remaining))
            if msg.get("id") == req_id:
                if "error" in msg:
                    raise RuntimeError(f"CDP {method}: {msg['error'].get('message')}")
                return dict(msg.get("result") or {})
            if "method" in msg:
                self.queued_events.append(msg)

    def wait_for_event(self, method: str, timeout_ms: int = 15000) -> dict[str, Any]:
        for idx, event in enumerate(self.queued_events):
            if event.get("method") == method:
                self.queued_events.pop(idx)
                return dict(event.get("params") or {})

        deadline = time.monotonic() + (timeout_ms / 1000.0)
        while time.monotonic() < deadline:
            remaining = max(0.1, deadline - time.monotonic())
            try:
                msg = json.loads(self.ws.recv_text(timeout=remaining))
            except socket.timeout:
                break
            if msg.get("method") == method:
                return dict(msg.get("params") or {})
            if "method" in msg:
                self.queued_events.append(msg)
        raise RuntimeError(f"Timed out waiting for CDP event {method}.")

    def evaluate(self, expression: str) -> Any:
        result = self.send(
            "Runtime.evaluate",
            {"expression": expression, "awaitPromise": True, "returnByValue": True},
        )
        if "exceptionDetails" in result:
            details = result["exceptionDetails"]
            desc = details.get("exception", {}).get("description") or details.get("text") or "Evaluation error"
            raise RuntimeError(f"Page evaluation failed: {desc}")
        return result.get("result", {}).get("value")

    def close(self) -> None:
        self.ws.close()


def resolve_viewport(viewport: Any) -> dict[str, Any]:
    if isinstance(viewport, str):
        if viewport not in VIEWPORT_PRESETS:
            raise RuntimeError(f'Unknown viewport preset "{viewport}". Use "desktop", "mobile", or {{width, height}}.')
        return VIEWPORT_PRESETS[viewport]
    if isinstance(viewport, dict) and viewport.get("width") and viewport.get("height"):
        return {
            "width": int(viewport["width"]),
            "height": int(viewport["height"]),
            "deviceScaleFactor": float(viewport.get("deviceScaleFactor", 1)),
            "mobile": bool(viewport.get("mobile", False)),
        }
    return VIEWPORT_PRESETS["desktop"]


def apply_viewport(cdp: CdpClient, viewport: Any) -> None:
    metrics = resolve_viewport(viewport)
    cdp.send("Emulation.setDeviceMetricsOverride", metrics)


def ensure_safe_output_file(out_dir: Path, filename: str) -> Path:
    if not filename or not isinstance(filename, str):
        raise RuntimeError('Screenshot step requires a non-empty "file" name.')
    resolved_out = out_dir.resolve()
    target = (resolved_out / filename).resolve()
    try:
        rel = target.relative_to(resolved_out)
    except ValueError as exc:
        raise RuntimeError(f'Screenshot file "{filename}" escapes output directory "{out_dir}".') from exc
    if not str(rel):
        raise RuntimeError(f'Invalid screenshot filename "{filename}".')
    target.parent.mkdir(parents=True, exist_ok=True)
    return target


def execute_step(cdp: CdpClient, step: dict[str, Any], out_dir: Path, scenario_dir: Path) -> None:
    action = step.get("action")
    if not action:
        raise RuntimeError('Every scenario step must specify an "action".')

    if action == "viewport":
        apply_viewport(cdp, step.get("viewport"))
        return

    if action == "navigate":
        url = step.get("url")
        if not url:
            raise RuntimeError('navigate step requires "url".')
        cdp.queued_events.clear()
        cdp.send("Page.navigate", {"url": url})
        try:
            cdp.wait_for_event("Page.loadEventFired", int(step.get("timeoutMs", 20000)))
        except RuntimeError:
            pass
        time.sleep(float(step.get("delayMs", 400)) / 1000.0)
        return

    if action == "wait":
        time.sleep(float(step.get("ms", 0)) / 1000.0)
        return

    if action == "waitForSelector":
        selector = step.get("selector")
        if not selector:
            raise RuntimeError('waitForSelector step requires "selector".')
        deadline = time.monotonic() + (float(step.get("timeoutMs", 10000)) / 1000.0)
        while time.monotonic() < deadline:
            if cdp.evaluate(f"Boolean(document.querySelector({json.dumps(selector)}))"):
                return
            time.sleep(0.1)
        raise RuntimeError(f'Timed out waiting for selector "{selector}".')

    if action == "click":
        selector = step.get("selector")
        text = step.get("text")
        if not selector and not text:
            raise RuntimeError('click step requires "selector" or "text".')
        index = int(step.get("index", 0))
        expr = f"""(() => {{
            const selector = {json.dumps(selector)};
            const text = {json.dumps(text)};
            const index = {index};
            let el = null;
            if (selector) {{
                el = Array.from(document.querySelectorAll(selector))[index] || null;
            }} else if (text) {{
                const candidates = Array.from(
                    document.querySelectorAll("button, a, [role='button'], input[type='submit'], input[type='button'], label")
                ).filter((node) => {{
                    const rect = node.getBoundingClientRect();
                    const content = (node.innerText || node.textContent || node.value || "").trim();
                    return rect.width > 0 && rect.height > 0 && content.includes(text);
                }});
                el = candidates[index] || null;
            }}
            if (!el) return false;
            el.scrollIntoView({{ block: "center", inline: "center" }});
            el.click();
            return true;
        }})()"""
        if not cdp.evaluate(expr):
            raise RuntimeError(f'Could not find clickable element ({selector or text}).')
        time.sleep(float(step.get("delayMs", 200)) / 1000.0)
        return

    if action == "fill":
        selector = step.get("selector")
        if not selector:
            raise RuntimeError('fill step requires "selector".')
        value = str(step.get("value", ""))
        expr = f"""(() => {{
            const el = document.querySelector({json.dumps(selector)});
            if (!el) return false;
            el.scrollIntoView({{ block: "center" }});
            el.focus();
            const proto = el.tagName === "TEXTAREA"
                ? HTMLTextAreaElement.prototype
                : HTMLInputElement.prototype;
            const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
            if (setter) setter.call(el, {json.dumps(value)});
            else el.value = {json.dumps(value)};
            el.dispatchEvent(new Event("input", {{ bubbles: true }}));
            el.dispatchEvent(new Event("change", {{ bubbles: true }}));
            return true;
        }})()"""
        if not cdp.evaluate(expr):
            raise RuntimeError(f'Could not find input "{selector}" for fill.')
        return

    if action == "select":
        selector = step.get("selector")
        if not selector:
            raise RuntimeError('select step requires "selector".')
        value = str(step.get("value", ""))
        expr = f"""(() => {{
            const el = document.querySelector({json.dumps(selector)});
            if (!el) return false;
            el.scrollIntoView({{ block: "center" }});
            el.value = {json.dumps(value)};
            el.dispatchEvent(new Event("input", {{ bubbles: true }}));
            el.dispatchEvent(new Event("change", {{ bubbles: true }}));
            return true;
        }})()"""
        if not cdp.evaluate(expr):
            raise RuntimeError(f'Could not find select "{selector}".')
        time.sleep(float(step.get("delayMs", 200)) / 1000.0)
        return

    if action == "scroll":
        selector = step.get("selector")
        x = int(step.get("x", 0))
        y = int(step.get("y", 0))
        expr = f"""(() => {{
            const selector = {json.dumps(selector)};
            if (selector) {{
                const el = document.querySelector(selector);
                if (el) el.scrollIntoView({{ block: "center" }});
                return;
            }}
            window.scrollTo({x}, {y});
        }})()"""
        cdp.evaluate(expr)
        time.sleep(0.15)
        return

    if action == "upload":
        selector = step.get("selector")
        files = step.get("files")
        if not selector or not isinstance(files, list) or not files:
            raise RuntimeError('upload step requires "selector" and non-empty "files" array.')
        resolved_files: list[str] = []
        for item in files:
            p = Path(item)
            if not p.is_absolute():
                p = (scenario_dir / p).resolve()
            if not p.is_file():
                raise RuntimeError(f"Upload file does not exist: {p}")
            resolved_files.append(str(p))
        doc = cdp.send("DOM.getDocument", {"depth": -1})
        query = cdp.send("DOM.querySelector", {"nodeId": doc["root"]["nodeId"], "selector": selector})
        node_id = query.get("nodeId")
        if not node_id:
            raise RuntimeError(f'Could not find file input "{selector}" for upload.')
        cdp.send("DOM.setFileInputFiles", {"nodeId": node_id, "files": resolved_files})
        time.sleep(float(step.get("delayMs", 250)) / 1000.0)
        return

    if action == "eval":
        expression = step.get("expression")
        if not expression:
            raise RuntimeError('eval step requires "expression".')
        cdp.evaluate(expression)
        return

    if action == "assertText":
        if "contains" not in step:
            raise RuntimeError('assertText step requires "contains".')
        selector = step.get("selector", "body")
        expected = str(step["contains"])
        text = cdp.evaluate(
            f"""(() => {{
                const el = document.querySelector({json.dumps(selector)});
                return el ? (el.innerText || el.textContent || "") : null;
            }})()"""
        )
        if text is None:
            raise RuntimeError(f'assertText selector "{selector}" not found.')
        if expected not in str(text):
            snippet = " ".join(str(text).split())[:220]
            raise RuntimeError(f'assertText failed on "{selector}": expected "{expected}", got "{snippet}".')
        return

    if action == "screenshot":
        target = ensure_safe_output_file(out_dir, str(step.get("file", "")))
        params: dict[str, Any] = {"format": "png"}
        if step.get("fullPage"):
            metrics = cdp.send("Page.getLayoutMetrics")
            size = metrics.get("cssContentSize") or metrics.get("contentSize")
            if size:
                params["captureBeyondViewport"] = True
                params["clip"] = {
                    "x": 0,
                    "y": 0,
                    "width": int(size["width"] + 0.999),
                    "height": int(size["height"] + 0.999),
                    "scale": 1,
                }
        res = cdp.send("Page.captureScreenshot", params)
        raw = base64.b64decode(res["data"])
        if len(raw) < len(PNG_MAGIC) or not raw.startswith(PNG_MAGIC):
            raise RuntimeError(f'Captured screenshot "{step.get("file")}" is not a valid PNG.')
        target.write_bytes(raw)
        print(f"Captured {target} ({len(raw)} bytes)")
        return

    raise RuntimeError(f'Unsupported step action "{action}".')


def cmd_run(args: argparse.Namespace) -> None:
    scenario_path = Path(args.scenario).resolve()
    if not scenario_path.is_file():
        fail(f"Scenario file not found: {scenario_path}")

    try:
        scenario = json.loads(scenario_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        fail(f"Invalid scenario JSON: {exc}")

    scenario_dir = scenario_path.parent
    out_dir = Path(args.out_dir or scenario.get("outDir") or os.getcwd()).resolve()
    browser_path = find_browser(args.browser)
    if not browser_path:
        fail("Could not locate Chrome, Edge, or Chromium. Pass --browser <path> or set CHROME_PATH.")

    profile_dir = tempfile.mkdtemp(prefix="feature-check-profile-")
    server_proc: subprocess.Popen[Any] | None = None
    browser_proc: subprocess.Popen[Any] | None = None
    cdp: CdpClient | None = None

    def cleanup() -> None:
        if cdp is not None:
            cdp.close()
        kill_process_tree(browser_proc)
        kill_process_tree(server_proc)

    def handle_signal(signum: int, _frame: Any) -> None:
        cleanup()
        remove_dir_with_retry(profile_dir)
        sys.exit(130 if signum == signal.SIGINT else 143)

    prev_sigint = signal.signal(signal.SIGINT, handle_signal)
    prev_sigterm = signal.signal(signal.SIGTERM, handle_signal)

    try:
        server_cfg = scenario.get("server")
        if server_cfg:
            cmd = server_cfg.get("cmd")
            if not isinstance(cmd, list) or not cmd:
                raise RuntimeError("scenario.server.cmd must be a non-empty list.")
            cwd = (scenario_dir / server_cfg["cwd"]).resolve() if server_cfg.get("cwd") else Path.cwd()
            env = {**os.environ, **{str(k): str(v) for k, v in (server_cfg.get("env") or {}).items()}}
            popen_kwargs: dict[str, Any] = {
                "cwd": str(cwd),
                "env": env,
                "stdout": subprocess.DEVNULL,
                "stderr": subprocess.PIPE,
            }
            if platform.system() != "Windows":
                popen_kwargs["start_new_session"] = True
            server_proc = subprocess.Popen(cmd, **popen_kwargs)

            if server_cfg.get("readyUrl"):
                wait_for_http(
                    str(server_cfg["readyUrl"]),
                    int(server_cfg.get("readyTimeoutMs", 20000)),
                    "target server",
                    proc=server_proc,
                )
            else:
                time.sleep(1.0)
                if server_proc.poll() is not None and server_proc.returncode != 0:
                    raise RuntimeError(f"Target server exited early with code {server_proc.returncode}.")

        debug_port = get_free_port()
        initial_vp = resolve_viewport(scenario.get("viewport", "desktop"))
        browser_kwargs: dict[str, Any] = {
            "stdout": subprocess.DEVNULL,
            "stderr": subprocess.PIPE,
        }
        if platform.system() != "Windows":
            browser_kwargs["start_new_session"] = True
        browser_proc = subprocess.Popen(
            [
                browser_path,
                "--headless=new",
                "--disable-gpu",
                "--no-first-run",
                "--no-default-browser-check",
                "--disable-background-networking",
                f"--remote-debugging-port={debug_port}",
                f"--user-data-dir={profile_dir}",
                f"--window-size={initial_vp['width']},{initial_vp['height']}",
                "about:blank",
            ],
            **browser_kwargs,
        )

        ws_url = wait_for_cdp_target(debug_port, proc=browser_proc)
        cdp = CdpClient(ws_url)
        cdp.send("Page.enable")
        cdp.send("Runtime.enable")
        cdp.send("DOM.enable")
        apply_viewport(cdp, initial_vp)

        steps = scenario.get("steps") or []
        for step in steps:
            execute_step(cdp, step, out_dir, scenario_dir)

        print(f"Scenario completed successfully ({len(steps)} steps).")
    finally:
        signal.signal(signal.SIGINT, prev_sigint)
        signal.signal(signal.SIGTERM, prev_sigterm)
        cleanup()
        remove_dir_with_retry(profile_dir)


def strip_code_fences(markdown: str) -> str:
    kept: list[str] = []
    in_fence = False
    for line in markdown.splitlines():
        if re.match(r"^\s*(`{3,}|~{3,})", line):
            in_fence = not in_fence
            continue
        if not in_fence:
            kept.append(line)
    return "\n".join(kept)


def is_absolute_or_file_url(target: str) -> bool:
    return bool(
        re.match(r"^file://", target, re.IGNORECASE)
        or re.match(r"^[a-zA-Z]:[\\/]", target)
        or re.match(r"^/(Users|home|tmp|var|etc|opt|mnt|Volumes)/", target)
    )


def cmd_verify_doc(args: argparse.Namespace) -> None:
    feature_dir = Path(args.dir).resolve()
    if not feature_dir.is_dir():
        fail(f"Feature directory not found: {feature_dir}")

    doc_name = args.doc or f"{feature_dir.name}.md"
    doc_path = (feature_dir / doc_name).resolve()
    if not doc_path.is_file():
        fail(f"Feature doc not found: {doc_path}")

    errors: list[str] = []
    raw_md = doc_path.read_text(encoding="utf-8")
    if not raw_md.strip():
        errors.append(f'Feature doc "{doc_name}" is empty.')

    prose = strip_code_fences(raw_md)
    if not re.search(
        r"^#{2,3}\s+.*(how to run|cara menjalankan|running|setup\s*&\s*run|run\s*&\s*verify|run and verify)",
        prose,
        re.IGNORECASE | re.MULTILINE,
    ):
        errors.append(f'Missing a "How to Run" section heading in "{doc_name}" (e.g. "### How to Run & Verify").')

    embedded_images: set[str] = set()
    for match in re.finditer(r'(!?)\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)', prose):
        is_image = match.group(1) == "!"
        raw_target = match.group(2).strip("<>")

        if is_absolute_or_file_url(raw_target):
            errors.append(f'Forbidden local/file URL "{raw_target}" in "{doc_name}". Use relative paths.')
            continue

        if not is_image or re.match(r"^https?://", raw_target, re.IGNORECASE):
            continue

        if "\\" in raw_target:
            errors.append(f'Use forward slashes in relative image path "{raw_target}".')

        clean_target = re.split(r"[?#]", raw_target, maxsplit=1)[0]
        resolved_img = (feature_dir / clean_target).resolve()
        try:
            rel_img = resolved_img.relative_to(feature_dir)
        except ValueError:
            errors.append(f'Embedded image "{raw_target}" escapes feature directory "{feature_dir}".')
            continue

        if not resolved_img.is_file():
            errors.append(f'Embedded image "{raw_target}" does not exist on disk.')
            continue

        embedded_images.add(rel_img.as_posix())

    disk_images = sorted(
        p.name
        for p in feature_dir.iterdir()
        if p.is_file() and not p.name.startswith(".") and p.suffix.lower() in IMAGE_EXTENSIONS
    )

    for img_name in disk_images:
        full_path = feature_dir / img_name
        if full_path.stat().st_size == 0:
            errors.append(f'Image file "{img_name}" is 0 bytes.')
            continue
        if full_path.suffix.lower() == ".png":
            with full_path.open("rb") as fh:
                if fh.read(8) != PNG_MAGIC:
                    errors.append(f'File "{img_name}" does not have a valid PNG header.')

    if args.non_ui:
        if not re.search(
            r"^#{2,3}\s+.*(verification|proof|bukti|output)",
            prose,
            re.IGNORECASE | re.MULTILINE,
        ):
            errors.append(f'Non-UI feature doc "{doc_name}" must include a Verification / Proof heading.')
    else:
        if not disk_images:
            errors.append(
                f'No screenshots found in "{feature_dir}". Capture real-app PNG screenshots or pass --non-ui for non-UI features.'
            )
        for img_name in disk_images:
            if img_name not in embedded_images:
                errors.append(
                    f'Image "{img_name}" exists in "{feature_dir}" but is not embedded in "{doc_name}". '
                    f"Embed it with ![...](./{img_name}) or delete it if obsolete."
                )

    if errors:
        print(f"verify-doc FAILED for {doc_path}:", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        sys.exit(1)

    mode_msg = "non-ui mode" if args.non_ui else f"{len(disk_images)} screenshot(s) verified & embedded"
    print(f"verify-doc PASSED for {doc_path} ({mode_msg}).")


def main() -> None:
    parser = argparse.ArgumentParser(
        prog="feature-check.py",
        description="Zero-dependency CDP E2E runner and co-located feature-doc verifier.",
    )
    sub = parser.add_subparsers(dest="subcommand")

    p_find = sub.add_parser("find-browser", help="Locate Chrome, Edge, or Chromium.")
    p_find.add_argument("--browser", help="Explicit browser binary path.")

    p_run = sub.add_parser("run", help="Execute a CDP scenario JSON and save PNG screenshots.")
    p_run.add_argument("--scenario", required=True, help="Path to scenario JSON file.")
    p_run.add_argument("--browser", help="Explicit browser binary path.")
    p_run.add_argument("--out-dir", dest="out_dir", help="Override scenario outDir.")

    p_doc = sub.add_parser("verify-doc", help="Validate feature doc and embedded relative screenshots.")
    p_doc.add_argument("--dir", required=True, help="Path to docs/features/<feature-slug>.")
    p_doc.add_argument("--doc", help="Markdown filename inside --dir (defaults to <slug>.md).")
    p_doc.add_argument("--non-ui", dest="non_ui", action="store_true", help="Validate a backend/API/CLI-only feature doc.")

    args = parser.parse_args()
    if not args.subcommand:
        parser.print_help()
        return

    try:
        if args.subcommand == "find-browser":
            found = find_browser(args.browser)
            if not found:
                fail("No Chrome, Edge, or Chromium installation found.")
            print(found)
        elif args.subcommand == "run":
            cmd_run(args)
        elif args.subcommand == "verify-doc":
            cmd_verify_doc(args)
    except Exception as exc:  # noqa: BLE001
        fail(str(exc))


if __name__ == "__main__":
    main()
