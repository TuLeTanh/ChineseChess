"""Shared helpers for Phase B/D Layout Matrix, Resize Sweep, Feature Flows, and Deeper Persistence."""
from __future__ import annotations

import json
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
DEVICES_PATH = ROOT / "tests" / "layout" / "devices.json"
FEATURE_MAP_PATH = ROOT / "tests" / "layout" / "featureMap.json"
FIXTURES_DIR = ROOT / "tests" / "fixtures"
PREVIEW_LAYOUT_DIR = ROOT / "preview" / "layout"


def load_devices(mode: str = "quick") -> list[dict[str, Any]]:
    data = json.loads(DEVICES_PATH.read_text(encoding="utf-8"))
    devs = data["devices"]
    if mode == "quick":
        return [d for d in devs if d.get("rep")]
    return devs


def load_feature_map() -> list[dict[str, Any]]:
    return json.loads(FEATURE_MAP_PATH.read_text(encoding="utf-8"))["features"]


def load_fixture(name: str) -> dict[str, Any]:
    return json.loads((FIXTURES_DIR / name).read_text(encoding="utf-8"))


def pick_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def start_py_server(port: int | None = None) -> tuple[subprocess.Popen, str]:
    port = port or pick_free_port()
    proc = subprocess.Popen(
        [sys.executable, str(ROOT / "tools" / "server.py"), "--port", str(port)],
        cwd=str(ROOT),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    base = f"http://127.0.0.1:{port}"
    deadline = time.monotonic() + 15.0
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(f"{base}/index.html", timeout=2) as r:
                if r.status == 200:
                    return proc, base
        except Exception:
            time.sleep(0.15)
    proc.terminate()
    raise RuntimeError("tools/server.py failed to start")


def stop_server(proc: subprocess.Popen | None) -> None:
    if not proc:
        return
    proc.terminate()
    try:
        proc.wait(timeout=3)
    except Exception:
        proc.kill()


def create_matrix_context(browser, dev: dict[str, Any], engine: str = "chromium"):
    is_touch = dev["pointer"] in ("touch", "hybrid")
    opts: dict[str, Any] = {
        "viewport": {"width": int(dev["w"]), "height": int(dev["h"])},
        "device_scale_factor": float(dev.get("dpr", 1)),
        "reduced_motion": "reduce",
    }
    if engine != "firefox":
        opts["has_touch"] = is_touch
        opts["is_mobile"] = bool(dev.get("mobile", False))
    return browser.new_context(**opts)


def attach_strict_listener(page, label: str, bucket: list[str]) -> None:
    def on_console(msg):
        if msg.type in ("error", "warning"):
            bucket.append(f"[{label}] console.{msg.type}: {msg.text}")

    def on_pageerror(err):
        bucket.append(f"[{label}] pageerror: {err}")

    page.on("console", on_console)
    page.on("pageerror", on_pageerror)


def build_url(base: str, route: str, dev: dict[str, Any], theme: str = "go-lim", fake_engine: bool = True) -> str:
    q = ["test", f"theme={theme}"]
    if dev.get("safe"):
        q.append("safe=" + ",".join(str(x) for x in dev["safe"]))
    if fake_engine:
        q.append("fakeEngine=1")
    return f"{base}/?{'&'.join(q)}#{route}"


def seed_fixtures(page, records: list[dict[str, Any]]) -> None:
    page.evaluate(
        """async (recs) => {
            if (!window.__gameStore) return;
            for (const r of recs) {
                const { analysis, ...gameOnly } = r;
                await window.__gameStore.saveGame(gameOnly);
                if (analysis) {
                    await window.__gameStore.putAnalysis(analysis);
                }
            }
        }""",
        records,
    )


def collect_layout_metrics(page) -> dict[str, Any]:
    return page.evaluate("""() => {
        const w = window.innerWidth;
        const h = window.innerHeight;
        const root = document.querySelector('[data-layout]');
        const svg = document.querySelector('svg.board-svg');
        const panel = document.querySelector('#side-panel');
        const anPanel = document.querySelector('[data-testid="analysis-panel"]');
        const sr = svg ? svg.getBoundingClientRect() : null;
        const pr = panel && panel.offsetParent ? panel.getBoundingClientRect() : null;
        const ovfX = document.documentElement.scrollWidth > w + 1;
        const ovfY = document.documentElement.scrollHeight > h + 1;
        const boardInBounds = sr
            ? (sr.left >= -1 && sr.top >= -1 && sr.right <= w + 1 && sr.bottom <= h + 1 && sr.width >= 80 && sr.height >= 80)
            : true;

        // Check scrollbars (L7)
        let badScrollbars = 0;
        for (const el of document.querySelectorAll('*')) {
            const cs = getComputedStyle(el);
            if (cs.overflowY === 'auto' || cs.overflowY === 'scroll') {
                const barW = el.offsetWidth - el.clientWidth;
                if (barW > 0 && cs.scrollbarWidth !== 'none' && cs.scrollbarWidth !== 'thin') {
                    badScrollbars++;
                }
            }
        }

        const anBody = document.querySelector('.an-scroll-body');
        const anScrollOvf = anBody && anBody.offsetParent
            ? (anBody.scrollHeight > anBody.clientHeight + 2)
            : false;

        return {
            w, h,
            layout: root?.dataset?.layout || null,
            tier: root?.dataset?.tier || null,
            windowLayout: window.__layout ? { mode: window.__layout.mode, tier: window.__layout.tier } : null,
            ovfX, ovfY,
            boardInBounds,
            boardW: sr ? Math.round(sr.width) : 0,
            boardH: sr ? Math.round(sr.height) : 0,
            panelW: pr ? Math.round(pr.width) : 0,
            badScrollbars,
            anScrollOvf,
            boardNodeId: svg?.dataset?.nodeId || null,
        };
    }""")
