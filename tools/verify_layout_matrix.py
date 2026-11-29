"""Phase B5/D Layout Matrix verification suite (L1..L12, --quick / --full / --theme / --browser)."""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from layout_lib import (
    PREVIEW_LAYOUT_DIR,
    attach_strict_listener,
    build_url,
    collect_layout_metrics,
    create_matrix_context,
    load_devices,
    load_feature_map,
    load_fixture,
    seed_fixtures,
    start_py_server,
    stop_server,
)
from make_contact_sheet import make_contact_sheet


def expected_mode(w: int, h: int) -> str:
    if w >= 960 and h >= 600:
        return "desktop"
    if h > 0 and (w / h) >= 1.2:
        return "side"
    return "stack"


def expected_tier(w: int, h: int, mode: str) -> str:
    if mode == "stack":
        return "xs" if w < 360 else ("sm" if w < 600 else "md")
    if mode == "side":
        return "short" if h < 420 else "std"
    return "wide" if w >= 1600 else "std"


def run_matrix(
    mode: str = "quick",
    theme_opt: str = "alternate",
    browser_name: str = "chromium",
    save_shots: bool = False,
    baseline: bool = False,
) -> dict:
    t_start = time.monotonic()
    devices = load_devices(mode)
    features = load_feature_map()
    planted = load_fixture("planted_10ply.json")
    long72 = load_fixture("long_72ply.json")

    proc, base = start_py_server()
    errors: list[str] = []
    checks: dict[str, dict] = {
        "L1_no_overflow": {"pass": 0, "fail": 0, "fails": []},
        "L2_board_bounds": {"pass": 0, "fail": 0, "fails": []},
        "L6_reachability": {"pass": 0, "fail": 0, "fails": []},
        "L7_scrollbars_fit": {"pass": 0, "fail": 0, "fails": []},
        "L9_data_attrs": {"pass": 0, "fail": 0, "fails": []},
        "L12_phone_sheet": {"pass": 0, "fail": 0, "fails": []},
    }
    shots_by_group: dict[str, list[tuple[str, Path]]] = {}

    def rec(key: str, ok: bool, detail: str = ""):
        if ok:
            checks[key]["pass"] += 1
        else:
            checks[key]["fail"] += 1
            if len(checks[key]["fails"]) < 12:
                checks[key]["fails"].append(detail)

    try:
        with sync_playwright() as p:
            launcher = getattr(p, browser_name)
            browser = launcher.launch()

            for idx, dev in enumerate(devices):
                # For firefox, only run desktop/zoom groups
                if browser_name == "firefox" and dev["group"] not in ("desktop_large", "desktop_small", "zoom"):
                    continue
                themes = ["go-lim", "ngoc-bich"] if theme_opt == "both" else (
                    [theme_opt] if theme_opt in ("go-lim", "ngoc-bich") else (["go-lim" if idx % 2 == 0 else "ngoc-bich"])
                )
                exp_m = expected_mode(dev["w"], dev["h"])
                exp_t = expected_tier(dev["w"], dev["h"], exp_m)
                is_stress = bool(dev.get("stress"))
                allow_scroll = bool(dev.get("allowScroll"))

                for theme in themes:
                    tag = f"{dev['id']}_{theme}"
                    ctx = create_matrix_context(browser, dev, engine=browser_name)
                    page = ctx.new_page()
                    attach_strict_listener(page, tag, errors)

                    # Seed fixtures via library
                    page.goto(build_url(base, "/library", dev, theme), wait_until="domcontentloaded")
                    page.wait_for_function("() => Boolean(window.__gameStore)", timeout=10000)
                    seed_fixtures(page, [planted, long72])

                    # 1. Live local game state
                    page.goto(build_url(base, "/play/cotuong/local", dev, theme), wait_until="domcontentloaded")
                    page.wait_for_selector("svg.board-svg", timeout=8000)
                    page.wait_for_timeout(120)
                    m_live = collect_layout_metrics(page)

                    if not is_stress:
                        rec("L1_no_overflow", not m_live["ovfX"] and not m_live["ovfY"], f"{tag}/live ovfX={m_live['ovfX']} ovfY={m_live['ovfY']}")
                        rec("L2_board_bounds", m_live["boardInBounds"], f"{tag}/live board={m_live['boardW']}x{m_live['boardH']}")
                    rec("L9_data_attrs", m_live["layout"] == exp_m and m_live["tier"] == exp_t, f"{tag} got=({m_live['layout']},{m_live['tier']}) exp=({exp_m},{exp_t})")

                    # L6 Feature reachability (game_local features)
                    if not is_stress:
                        for feat in features:
                            if feat["state"] != "game_local":
                                continue
                            steps = feat["paths"].get(exp_m, [])
                            ok_f = True
                            for st in steps:
                                loc = page.locator(st["selector"]).first
                                if st["action"] == "click":
                                    if loc.count() == 0 or not loc.is_visible():
                                        ok_f = False
                                        break
                                    loc.click()
                                    page.wait_for_timeout(60)
                                elif st["action"] == "check":
                                    if loc.count() == 0 or not loc.is_visible():
                                        ok_f = False
                                        break
                            # Close any opened menu/modal/sheet cleanly
                            page.keyboard.press("Escape")
                            page.wait_for_timeout(40)
                            # If overflow menu is still open, click its trigger to close
                            if page.locator('[data-testid="panel-overflow-menu"]:not([hidden])').count() > 0:
                                page.locator('[data-testid="panel-menu-btn"]').click()
                                page.wait_for_timeout(30)
                            rec("L6_reachability", ok_f, f"{tag}/{feat['id']} ({exp_m})")

                    # 2. Analysed 72-ply review state
                    page.goto(build_url(base, "/play/cotuong/review?id=fix-long-72&analyze=1", dev, theme), wait_until="domcontentloaded")
                    page.wait_for_selector('[data-testid="analysis-panel"]', timeout=8000)
                    page.wait_for_timeout(200)
                    m_an = collect_layout_metrics(page)
                    if not is_stress:
                        rec("L1_no_overflow", not m_an["ovfX"] and not m_an["ovfY"], f"{tag}/an ovfX={m_an['ovfX']} ovfY={m_an['ovfY']}")
                        l7_ok = m_an["badScrollbars"] == 0 and (allow_scroll or not m_an["anScrollOvf"])
                        rec("L7_scrollbars_fit", l7_ok, f"{tag}/an badBar={m_an['badScrollbars']} scrollOvf={m_an['anScrollOvf']}")

                    # L12 Phone sheet non-modal / peek check on stack phones
                    if exp_m == "stack" and not is_stress:
                        l12_info = page.evaluate("""() => {
                            const sheet = document.querySelector('#side-panel');
                            const bd = document.querySelector('[data-testid="sheet-backdrop"]');
                            const handle = document.querySelector('[data-testid="sheet-handle"]');
                            const peekBar = document.querySelector('[data-testid="an-peek-bar"]');
                            return {
                                hasPeek: Boolean(peekBar),
                                backdropHidden: Boolean(!bd || bd.hidden),
                                handleIsBtn: Boolean(handle && (handle.tagName === 'BUTTON' || handle.getAttribute('role') === 'button')),
                            };
                        }""")
                        rec("L12_phone_sheet", l12_info["hasPeek"] and l12_info["backdropHidden"] and l12_info["handleIsBtn"], f"{tag} {l12_info}")

                    if save_shots and theme == themes[0]:
                        PREVIEW_LAYOUT_DIR.mkdir(parents=True, exist_ok=True)
                        sp = PREVIEW_LAYOUT_DIR / f"{dev['id']}_{theme}_analysis.png"
                        page.screenshot(path=str(sp))
                        shots_by_group.setdefault(dev["group"], []).append((f"{dev['id']} ({dev['w']}x{dev['h']})", sp))

                    ctx.close()

            browser.close()
    finally:
        stop_server(proc)

    if save_shots:
        for grp, items in shots_by_group.items():
            if items:
                make_contact_sheet(items, PREVIEW_LAYOUT_DIR / f"contact_{grp}_analysis.jpg", cols=3)

    elapsed = round(time.monotonic() - t_start, 1)
    return {
        "mode": mode,
        "browser": browser_name,
        "devices_tested": len(devices),
        "elapsed_s": elapsed,
        "checks": checks,
        "console_errors": {"count": len(errors), "samples": errors[:8]},
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--quick", action="store_true", default=False)
    ap.add_argument("--full", action="store_true", default=False)
    ap.add_argument("--theme", default="alternate", choices=["alternate", "go-lim", "ngoc-bich", "both"])
    ap.add_argument("--browser", default="chromium", choices=["chromium", "webkit", "firefox"])
    ap.add_argument("--shots", action="store_true", default=False)
    ap.add_argument("--baseline", action="store_true", default=False)
    args = ap.parse_args()
    run_mode = "full" if args.full else "quick"
    res = run_matrix(mode=run_mode, theme_opt=args.theme, browser_name=args.browser, save_shots=args.shots, baseline=args.baseline)
    print(f"=== verify_layout_matrix.py ({run_mode}, {args.browser}, {res['devices_tested']} devices, {res['elapsed_s']}s) ===")
    any_fail = res["console_errors"]["count"] > 0
    for k, v in res["checks"].items():
        st = "PASS" if v["fail"] == 0 else "FAIL"
        if st == "FAIL":
            any_fail = True
        print(f"  {k:20s} {st:6s} pass={v['pass']} fail={v['fail']} {v['fails'][:10]}")
    print(f"  {'console_errors':20s} {'PASS' if res['console_errors']['count']==0 else 'FAIL':6s} {res['console_errors']}")
    if args.baseline:
        return 0
    return 1 if any_fail else 0


if __name__ == "__main__":
    raise SystemExit(main())
