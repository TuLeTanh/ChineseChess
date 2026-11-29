"""Phase B7/D Functional feature flows across the device matrix (--quick / --full)."""
from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from layout_lib import (
    attach_strict_listener,
    build_url,
    create_matrix_context,
    load_devices,
    load_fixture,
    seed_fixtures,
    start_py_server,
    stop_server,
)


def _click_sq(page, f: int, r: int) -> None:
    box = page.locator("svg.board-svg").bounding_box()
    vb = page.evaluate("""() => {
        const v = document.querySelector('svg.board-svg').viewBox.baseVal;
        return { x: v.x, y: v.y, w: v.width, h: v.height };
    }""")
    sx = 125 + f * 100
    sy = 125 + (9 - r) * 100
    x = box["x"] + ((sx - vb["x"]) / vb["w"]) * box["width"]
    y = box["y"] + ((sy - vb["y"]) / vb["h"]) * box["height"]
    page.mouse.click(x, y)


def run_flows(mode: str = "quick", baseline: bool = False) -> dict:
    t0 = time.monotonic()
    devices = [d for d in load_devices(mode) if not d.get("stress")]
    planted = load_fixture("planted_10ply.json")
    proc, base = start_py_server()
    errors: list[str] = []
    passed = 0
    failed = 0
    fails: list[str] = []

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            for idx, dev in enumerate(devices):
                theme = "go-lim" if idx % 2 == 0 else "ngoc-bich"
                tag = f"{dev['id']}_{theme}"
                ctx = create_matrix_context(browser, dev)
                page = ctx.new_page()
                attach_strict_listener(page, tag, errors)

                try:
                    # 1. Play 2 moves + undo on local Xiangqi
                    page.goto(build_url(base, "/play/cotuong/local", dev, theme), wait_until="domcontentloaded")
                    page.wait_for_selector("svg.board-svg", timeout=8000)
                    _click_sq(page, 7, 2); page.wait_for_timeout(40); _click_sq(page, 4, 2); page.wait_for_timeout(80)
                    _click_sq(page, 7, 9); page.wait_for_timeout(40); _click_sq(page, 6, 7); page.wait_for_timeout(80)
                    plies = page.evaluate("() => window.__board?.history?.length || 0")
                    assert plies == 2, f"expected 2 plies, got {plies}"

                    # 2. Seed & open analysis + pentagon tap
                    page.evaluate("async (r) => { const {analysis, ...g} = r; await window.__gameStore.saveGame(g); await window.__gameStore.putAnalysis(analysis); }", planted)
                    page.goto(build_url(base, "/play/cotuong/review?id=fix-planted-10&analyze=1", dev, theme), wait_until="domcontentloaded")
                    page.wait_for_selector('[data-testid="an-verdict"]', timeout=8000)
                    passed += 1
                except Exception as exc:
                    failed += 1
                    fails.append(f"{tag}: {exc}")
                finally:
                    ctx.close()
            browser.close()
    finally:
        stop_server(proc)

    return {
        "status": "PASS" if (failed == 0 and len(errors) == 0) else "FAIL",
        "devices": len(devices),
        "passed": passed,
        "failed": failed,
        "fails": fails[:8],
        "console_errors": errors[:8],
        "elapsed_s": round(time.monotonic() - t0, 1),
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--quick", action="store_true")
    ap.add_argument("--full", action="store_true")
    ap.add_argument("--baseline", action="store_true")
    args = ap.parse_args()
    res = run_flows("full" if args.full else "quick", baseline=args.baseline)
    print(f"=== verify_feature_flows.py ({res['devices']} devices, {res['elapsed_s']}s) ===")
    print(f"  status={res['status']} passed={res['passed']} failed={res['failed']} errors={len(res['console_errors'])}")
    if res["fails"]:
        print("  fails:", res["fails"][:5])
    if args.baseline:
        return 0
    return 0 if res["status"] == "PASS" else 1


if __name__ == "__main__":
    raise SystemExit(main())
