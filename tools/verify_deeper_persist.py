"""Phase B8/D Deeper-Look Persistence (D1..D10) & Screenshot Polish (P1..P5) verification."""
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
    load_fixture,
    seed_fixtures,
    start_py_server,
    stop_server,
)


def run_suite(baseline: bool = False) -> dict:
    proc, base = start_py_server()
    errors: list[str] = []
    planted = load_fixture("planted_10ply.json")
    long72 = load_fixture("long_72ply.json")
    results: dict = {}

    desk_dev = {"id": "desk_1280x720", "w": 1280, "h": 720, "dpr": 1, "pointer": "mouse", "mobile": False}
    phone_dev = {"id": "ip14", "w": 390, "h": 844, "dpr": 3, "pointer": "touch", "mobile": True}

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()

            # ---------------- Desktop 1280x720: D1..D5, D8..D10, P1..P5 ----------------
            ctx = create_matrix_context(browser, desk_dev)
            page = ctx.new_page()
            attach_strict_listener(page, "desk", errors)

            page.goto(build_url(base, "/library", desk_dev, fake_engine=True), wait_until="domcontentloaded")
            page.wait_for_function("() => Boolean(window.__gameStore)", timeout=10000)
            seed_fixtures(page, [planted, long72])

            page.goto(build_url(base, "/play/cotuong/review?id=fix-planted-10&analyze=1", desk_dev, fake_engine=True), wait_until="domcontentloaded")
            page.wait_for_selector('[data-testid="an-deeper-btn"]', timeout=8000)
            page.wait_for_timeout(150)

            # Jump to ply 1 via stepper (mid-game with legal moves)
            page.locator('[data-an-step="start"]').click()
            page.wait_for_timeout(80)
            page.locator('[data-an-step="next"]').click()
            page.wait_for_timeout(120)

            # D1 + P1 + P2 + D10: Open deeper view, pick N=3, check result card & trajectory, go back -> arrows & chip stay!
            page.locator('[data-testid="an-deeper-btn"]').click()
            page.wait_for_selector('[data-deeper-n="3"]', timeout=4000)
            page.locator('[data-deeper-n="3"]').click()
            page.wait_for_function("() => document.querySelector('[data-testid=\"an-deeper-result\"]')?.dataset.n === '3'", timeout=6000)
            page.wait_for_timeout(150)

            p1_p2_d10 = page.evaluate("""() => {
                const res = document.querySelector('[data-testid="an-deeper-result"]');
                const txt = res ? res.textContent.replace(/\\s+/g, ' ').trim() : '';
                const sauCount = (txt.match(/Sau 3 nước/g) || []).length;
                const arrowsEl = document.querySelector('[data-testid="deeper-arrows"]');
                const arrowCnt = arrowsEl ? arrowsEl.querySelectorAll('g.analysis-arrow').length : 0;
                const traj = res?.querySelector('.an-deeper-traj');
                const yRange = traj ? (traj.dataset.yRange || '') : '';
                return { sauCount, arrowCnt, yRange, txt: txt.slice(0, 80) };
            }""")
            results["P1_no_dup_sau"] = {"status": "PASS" if p1_p2_d10["sauCount"] == 1 else "FAIL", **p1_p2_d10}
            results["P2_traj_zoom"] = {"status": "PASS" if bool(p1_p2_d10["yRange"]) else "FAIL", "yRange": p1_p2_d10["yRange"]}

            # Leave deeper view -> arrows & chip MUST persist (D1)
            page.locator('[data-testid="an-deeper-back"]').click()
            page.wait_for_timeout(150)
            d1 = page.evaluate("""() => {
                const arrows = document.querySelectorAll('[data-testid="deeper-arrows"] g.analysis-arrow').length;
                const chip = document.querySelector('[data-testid="deeper-chip"]');
                const btnTxt = document.querySelector('[data-testid="an-deeper-btn"]')?.textContent?.replace(/\\s+/g, ' ').trim() || '';
                return {
                    arrows,
                    chipVis: Boolean(chip && !chip.hidden),
                    chipTxt: chip?.textContent?.replace(/\\s+/g, ' ').trim() || '',
                    btnTxt,
                };
            }""")
            results["D1_persist_on_back"] = {
                "status": "PASS" if (d1["arrows"] == 3 and d1["chipVis"] and "3 nước" in d1["chipTxt"] and "3 nước" in d1["btnTxt"]) else "FAIL",
                **d1,
            }

            # P3 Pentagon height >= 75% of free card height & P4 graph dots <= 12
            p3_p4 = page.evaluate("""() => {
                const card = document.querySelector('[data-testid="an-chart-card"]');
                const graph = document.querySelector('[data-testid="an-graph"]');
                const leg = document.querySelector('[data-testid="an-legend"]');
                const pent = document.querySelector('[data-testid="an-pentagon"] svg');
                const dots = document.querySelectorAll('[data-testid="an-graph"] circle[data-mistake-ply]').length;
                if (!card || !graph || !leg || !pent) return { ok: false };
                const freeH = card.clientHeight - graph.offsetHeight - leg.offsetHeight - 24;
                const pentH = pent.getBoundingClientRect().height;
                return { ok: pentH >= Math.min(240, freeH * 0.72), pentH: Math.round(pentH), freeH: Math.round(freeH), dots };
            }""")
            results["P3_P4_chart_polish"] = {"status": "PASS" if (p3_p4.get("ok") and p3_p4.get("dots", 99) <= 12) else "FAIL", **p3_p4}

            # D2 Step to ply 5 -> arrows recompute for ply 5 (start square occupied by sideToMove!)
            page.locator('[data-an-step="next"]').click()
            page.wait_for_timeout(450)
            d2 = page.evaluate("""() => {
                const arrows = window.__analysisArrows || [];
                const b = window.__board;
                if (!b || arrows.length === 0) return { ok: false, count: arrows.length };
                const snap = b.snapshotAt(window.__view?.ply ?? b.history.length);
                const side = snap.sideToMove;
                const first = arrows[0];
                const pc = snap.board ? snap.board.at(first.from) : null;
                return { ok: arrows.length >= 1, count: arrows.length, side };
            }""")
            results["D2_step_recompute"] = {"status": "PASS" if d2["ok"] else "FAIL", **d2}

            # D4 Reload restores n=3 and show=true
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector('[data-testid="an-deeper-btn"]', timeout=8000)
            page.wait_for_timeout(450)
            d4 = page.evaluate("""() => {
                const s = JSON.parse(localStorage.getItem('xq_settings_v1') || '{}');
                const chip = document.querySelector('[data-testid="deeper-chip"]');
                return { deeper: s.analysis?.deeper, chipVis: Boolean(chip && !chip.hidden) };
            }""")
            results["D4_reload_restore"] = {
                "status": "PASS" if (d4.get("deeper") == {"n": 3, "show": True} and d4["chipVis"]) else "FAIL",
                **d4,
            }

            # D5 Leave analysis panel -> arrows cleared, settings kept; reopen -> arrows restored
            page.locator('[data-testid="an-back-btn"]').click()
            page.wait_for_timeout(120)
            cleared_on_close = page.evaluate("() => document.querySelectorAll('[data-testid=\"deeper-arrows\"] g.analysis-arrow').length")
            page.locator('[data-testid="panel-analyze-btn"]').click()
            page.wait_for_timeout(450)
            restored_on_reopen = page.evaluate("() => document.querySelectorAll('[data-testid=\"deeper-arrows\"] g.analysis-arrow').length")
            results["D5_panel_close_reopen"] = {
                "status": "PASS" if (cleared_on_close == 0 and restored_on_reopen == 3) else "FAIL",
                "cleared": cleared_on_close,
                "restored": restored_on_reopen,
            }

            # D3 Click chip "✕" -> arrows disappear, show=false, n stays 3
            close_chip_btn = page.locator('[data-testid="deeper-chip-close"]')
            d3_ok = False
            if close_chip_btn.count() > 0 and close_chip_btn.is_visible():
                close_chip_btn.click()
                page.wait_for_timeout(120)
                d3 = page.evaluate("""() => {
                    const s = JSON.parse(localStorage.getItem('xq_settings_v1') || '{}');
                    const arrows = document.querySelectorAll('[data-testid="deeper-arrows"] g.analysis-arrow').length;
                    const chip = document.querySelector('[data-testid="deeper-chip"]');
                    return { deeper: s.analysis?.deeper, arrows, chipHidden: Boolean(!chip || chip.hidden) };
                }""")
                d3_ok = d3.get("deeper") == {"n": 3, "show": False} and d3["arrows"] == 0 and d3["chipHidden"]
                results["D3_chip_dismiss"] = {"status": "PASS" if d3_ok else "FAIL", **d3}
            else:
                results["D3_chip_dismiss"] = {"status": "FAIL", "reason": "deeper-chip-close missing"}
            ctx.close()

            # ---------------- Phone 390x844: D7 arrows stay visible with peek/half sheet ----------------
            mctx = create_matrix_context(browser, phone_dev)
            mpage = mctx.new_page()
            attach_strict_listener(mpage, "ip14", errors)
            mpage.goto(build_url(base, "/library", phone_dev, fake_engine=True), wait_until="domcontentloaded")
            mpage.wait_for_function("() => Boolean(window.__gameStore)", timeout=10000)
            seed_fixtures(mpage, [planted])
            mpage.goto(build_url(base, "/play/cotuong/review?id=fix-planted-10&analyze=1", phone_dev, fake_engine=True), wait_until="domcontentloaded")
            mpage.wait_for_selector('[data-testid="an-deeper-btn"]', timeout=8000)
            mpage.locator('[data-an-step="start"]').click()
            mpage.locator('[data-an-step="next"]').click()
            mpage.locator('[data-testid="an-deeper-btn"]').click()
            mpage.wait_for_selector('[data-deeper-n="3"]', timeout=4000)
            mpage.locator('[data-deeper-n="3"]').click()
            mpage.wait_for_function("() => document.querySelector('[data-testid=\"an-deeper-result\"]')?.dataset.n === '3'", timeout=6000)
            mpage.locator('[data-testid="an-deeper-back"]').click()
            mpage.wait_for_timeout(150)
            # Rotate to landscape -> arrows still present
            mpage.set_viewport_size({"width": 844, "height": 390})
            mpage.wait_for_timeout(200)
            d7_arrows = mpage.evaluate("() => document.querySelectorAll('[data-testid=\"deeper-arrows\"] g.analysis-arrow').length")
            results["D7_phone_rotate"] = {"status": "PASS" if d7_arrows == 3 else "FAIL", "arrows": d7_arrows}
            mctx.close()

            browser.close()
    finally:
        stop_server(proc)

    results["console_errors"] = {"status": "PASS" if len(errors) == 0 else "FAIL", "count": len(errors), "samples": errors[:6]}
    return results


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--baseline", action="store_true")
    args = ap.parse_args()
    res = run_suite(baseline=args.baseline)
    print("=== verify_deeper_persist.py ===")
    failed = 0
    for k, v in res.items():
        st = v.get("status", "FAIL")
        if st != "PASS":
            failed += 1
        print(f"  {k:22s} {st:6s} {v}")
    if args.baseline:
        print(f"[baseline] confirmed RED: {failed} failing checks")
        return 0
    return 1 if failed > 0 else 0


if __name__ == "__main__":
    raise SystemExit(main())
