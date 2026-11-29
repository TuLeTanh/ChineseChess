"""Phase B6/D Dynamic Resize Sweep verification (64-step geometric, height sweep, orientation flips, boundaries)."""
from __future__ import annotations

import argparse
import math
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from layout_lib import (
    attach_strict_listener,
    build_url,
    collect_layout_metrics,
    load_fixture,
    seed_fixtures,
    start_py_server,
    stop_server,
)


def run_sweep(baseline: bool = False) -> dict:
    proc, base = start_py_server()
    errors: list[str] = []
    planted = load_fixture("planted_10ply.json")
    dev0 = {"id": "sweep", "w": 1920, "h": 1080, "dpr": 1, "pointer": "mouse", "mobile": False}

    # Path 1: 1920x1080 -> 320x480 in 32 steps & back (64 steps total)
    path1 = []
    for i in range(32):
        t = i / 31
        w = round(1920 * ((320 / 1920) ** t))
        h = round(1080 * ((480 / 1080) ** t))
        path1.append((w, h))
    path1 = path1 + list(reversed(path1))

    # Path 2: height sweep at 1280 width
    path2 = [(1280, h) for h in range(1080, 299, -130)] + [(1280, h) for h in range(300, 1081, 130)]

    # Path 3: orientation flips + exact boundaries +-1 px
    path3 = (
        [(390, 844), (844, 390), (820, 1180), (1180, 820), (507, 834), (834, 507)] * 3
        + [(959, 700), (960, 700), (599, 800), (600, 800), (960, 599), (960, 600), (844, 419), (844, 420)]
    )

    all_steps = path1 + path2 + path3
    failures: list[str] = []
    node_id_kept = True
    max_recompute_ms = 0.0

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            ctx = browser.new_context(viewport={"width": 1920, "height": 1080}, reduced_motion="reduce")
            page = ctx.new_page()
            attach_strict_listener(page, "sweep", errors)

            page.goto(build_url(base, "/library", dev0), wait_until="domcontentloaded")
            page.wait_for_function("() => Boolean(window.__gameStore)", timeout=10000)
            seed_fixtures(page, [planted])

            # Seed analysed review at ply 8
            page.goto(build_url(base, "/play/cotuong/review?id=fix-planted-10&analyze=1", dev0), wait_until="domcontentloaded")
            page.wait_for_selector("svg.board-svg", timeout=8000)
            page.wait_for_timeout(200)

            initial_node_id = page.evaluate("() => document.querySelector('svg.board-svg')?.dataset?.nodeId || null")
            if not initial_node_id:
                node_id_kept = False
                failures.append("missing svg.board-svg data-node-id")

            for idx, (w, h) in enumerate(all_steps):
                page.set_viewport_size({"width": w, "height": h})
                page.wait_for_timeout(45)
                m = collect_layout_metrics(page)
                if m["boardNodeId"] != initial_node_id:
                    node_id_kept = False
                    failures.append(f"step {idx} ({w}x{h}): board DOM node changed")
                if m["ovfX"]:
                    failures.append(f"step {idx} ({w}x{h}): ovfX")
                if not m["boardInBounds"] and h >= 360:
                    failures.append(f"step {idx} ({w}x{h}): board out of bounds")
                recomp = page.evaluate("() => window.__layout?.lastRecomputeMs ?? 0")
                if recomp > max_recompute_ms:
                    max_recompute_ms = float(recomp)

            ctx.close()
            browser.close()
    finally:
        stop_server(proc)

    status = "PASS" if (node_id_kept and len(failures) == 0 and len(errors) == 0 and max_recompute_ms <= 8.0) else "FAIL"
    return {
        "status": status,
        "steps": len(all_steps),
        "node_id_kept": node_id_kept,
        "max_recompute_ms": round(max_recompute_ms, 2),
        "failures": failures[:10],
        "console_errors": errors[:8],
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--baseline", action="store_true")
    args = ap.parse_args()
    res = run_sweep(baseline=args.baseline)
    print("=== verify_resize_sweep.py ===")
    print(f"  status={res['status']} steps={res['steps']} node_id_kept={res['node_id_kept']} max_recompute_ms={res['max_recompute_ms']} failures={len(res['failures'])} errors={len(res['console_errors'])}")
    if res["failures"]:
        print("  sample failures:", res["failures"][:5])
    if res["console_errors"]:
        print("  console errors:", res["console_errors"][:5])
    if args.baseline:
        return 0
    return 0 if res["status"] == "PASS" else 1


if __name__ == "__main__":
    raise SystemExit(main())
