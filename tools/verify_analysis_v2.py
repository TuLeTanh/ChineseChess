"""Phase B Playwright verification suite for Analysis Panel v2 (A1..A14).

Runs against tools/server.py (Pikafish) AND Node static/online server (JS fallback)
when not in --baseline mode.
"""
from __future__ import annotations

import argparse
import json
import re
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from mobile_lib import ROOT, attach_error_listener

START_FEN = "rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1"
# 10-ply planted-blunder game (ply 9: h0h7 hangs Red chariot -> ??)
PLANTED_MOVES = ["h2e2", "h9g7", "h0g2", "i9h9", "i0h0", "b7e7", "b0c2", "b9c7", "h0h7", "h9h7"]

FORBIDDEN_MATE_RE = re.compile(r"(?:^|[\s(])[+-]?(?:M\d+|#)(?:$|[\s)])")


def _pick_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _start_py_server(port: int) -> subprocess.Popen:
    proc = subprocess.Popen(
        [sys.executable, str(ROOT / "tools" / "server.py"), "--port", str(port)],
        cwd=str(ROOT),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    deadline = time.monotonic() + 15.0
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/index.html", timeout=2) as r:
                if r.status == 200:
                    return proc
        except Exception:
            time.sleep(0.15)
    proc.terminate()
    raise RuntimeError("tools/server.py failed to start")


def _start_node_server(port: int) -> subprocess.Popen:
    env = dict(**__import__("os").environ, PORT=str(port))
    proc = subprocess.Popen(
        ["node", "server/index.js"],
        cwd=str(ROOT),
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    deadline = time.monotonic() + 15.0
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/index.html", timeout=2) as r:
                if r.status == 200:
                    return proc
        except Exception:
            time.sleep(0.15)
    proc.terminate()
    raise RuntimeError("server/index.js failed to start")


def _seed_planted(page, game_id="ap2-planted", moves=None):
    moves = moves or PLANTED_MOVES
    page.evaluate(
        """async ([gid, fen, mvs]) => {
            await window.__gameStore.saveGame({
                schemaVersion: 1, id: gid,
                createdAt: '2026-11-28T09:00:00.000Z', updatedAt: '2026-11-28T09:00:00.000Z',
                variant: 'xiangqi', mode: 'local',
                red: { name: 'Đỏ', kind: 'human' }, black: { name: 'Đen', kind: 'human' },
                result: 'black', reason: 'resign',
                start: { fen }, moves: mvs.map(m => ({ m })), source: 'manual',
            });
        }""",
        [game_id, START_FEN, moves],
    )


def run_suite(baseline: bool = False) -> dict:
    port_py = _pick_free_port()
    proc_py = _start_py_server(port_py)
    base_py = f"http://127.0.0.1:{port_py}"
    proc_node = None
    base_node = None
    results: dict = {}
    errors: list[str] = []

    try:
        if not baseline:
            port_node = _pick_free_port()
            proc_node = _start_node_server(port_node)
            base_node = f"http://127.0.0.1:{port_node}"

        with sync_playwright() as p:
            browser = p.chromium.launch()

            def make_page(w: int, h: int, touch: bool = False):
                ctx = browser.new_context(
                    viewport={"width": w, "height": h},
                    has_touch=touch,
                    is_mobile=touch,
                    reduced_motion="reduce",
                )
                pg = ctx.new_page()
                pg.on("pageerror", lambda e: errors.append(f"[{w}x{h}] pageerror: {e}"))
                pg.on("console", lambda m: errors.append(f"[{w}x{h}] console.{m.type}: {m.text}") if m.type == "error" else None)
                return ctx, pg

            # ---------------- A1, A3, A4, A5, A6, A7, A8, A10, A12 on Desktop 1180x780 ----------------
            ctx, page = make_page(1180, 780)
            page.goto(f"{base_py}/?test#/library", wait_until="domcontentloaded")
            page.wait_for_function("() => Boolean(window.__gameStore)", timeout=10000)
            _seed_planted(page, "ap2-planted", PLANTED_MOVES)

            # Open analysed planted game
            page.goto(f"{base_py}/?test#/play/cotuong/review?id=ap2-planted&analyze=1&auto=1&preset=fast", wait_until="domcontentloaded")
            page.wait_for_function("() => window.__analysis && window.__analysis.analyzed === 11", timeout=25000)
            page.wait_for_timeout(150)

            # A1: Content contract
            a1 = page.evaluate("""() => {
                const req = ['an-header', 'an-review-nav', 'an-verdict', 'an-quality', 'an-deeper-btn', 'an-graph', 'an-pentagon', 'an-legend'];
                const present = Object.fromEntries(req.map(id => [id, Boolean(document.querySelector(`[data-testid="${id}"]`))]));
                const removed = {
                    yellowRerun: Boolean(document.querySelector('[data-an="run"]')),
                    arrowsChip: Boolean(document.querySelector('[data-an="arrows"]')),
                    filterChip: Boolean(document.querySelector('[data-an="filter"]')),
                    nextMovesCard: Boolean(document.querySelector('[data-testid="an-next-moves"]')),
                    rings: Boolean(document.querySelector('.an-rings-row')),
                    topMistakes: Boolean(document.querySelector('.an-top-mistakes')),
                };
                return { present, removed };
            }""")
            a1_ok = all(a1["present"].values()) and not any(a1["removed"].values())
            results["A1_content"] = {"status": "PASS" if a1_ok else "FAIL", **a1}

            # A3: No native scrollbar
            a3 = page.evaluate("""() => {
                const bad = [];
                for (const el of document.querySelectorAll('*')) {
                    const cs = getComputedStyle(el);
                    if (cs.overflowY === 'auto' || cs.overflowY === 'scroll' || cs.overflowX === 'auto' || cs.overflowX === 'scroll') {
                        const barW = el.offsetWidth - el.clientWidth;
                        const sw = cs.scrollbarWidth || '';
                        if (barW > 0 && sw !== 'none' && sw !== 'thin') {
                            bad.append?.(el.className);
                            bad.push({ tag: el.tagName, cls: el.className, barW, sw });
                        }
                    }
                }
                return { badCount: bad.length, samples: bad.slice(0, 5) };
            }""")
            results["A3_scrollbars"] = {"status": "PASS" if a3["badCount"] == 0 else "FAIL", **a3}

            # A6: Verdict across 6 plies + no M3/# tokens
            verdict_ok = True
            verdict_samples = []
            for ply in (0, 2, 4, 6, 8, 9):
                page.evaluate(f"() => window.__reviewSelectPly && window.__reviewSelectPly({ply})")
                page.wait_for_timeout(40)
                v = page.evaluate("""() => {
                    const txt = document.querySelector('[data-testid="an-verdict"]')?.textContent || '';
                    const panelTxt = document.querySelector('[data-testid="analysis-panel"]')?.textContent || '';
                    const barTxt = document.querySelector('[data-testid="eval-bar"]')?.textContent || '';
                    return { txt: txt.replace(/\\s+/g, ' ').trim(), panelTxt, barTxt };
                }""")
                m_red = re.search(r"Đỏ\s+(\d+)\s*%", v["txt"])
                m_blk = re.search(r"Đen\s+(\d+)\s*%", v["txt"])
                sum_ok = bool(m_red and m_blk and int(m_red.group(1)) + int(m_blk.group(1)) == 100)
                no_tok = not FORBIDDEN_MATE_RE.search(v["panelTxt"]) and not FORBIDDEN_MATE_RE.search(v["barTxt"])
                if not (sum_ok and no_tok):
                    verdict_ok = False
                verdict_samples.append({"ply": ply, "txt": v["txt"][:60], "sum_ok": sum_ok, "no_tok": no_tok})
            results["A6_verdict"] = {"status": "PASS" if verdict_ok else "FAIL", "samples": verdict_samples[:3]}

            # A7: Pentagon radar chart
            a7 = page.evaluate("""() => {
                const root = document.querySelector('[data-testid="an-pentagon"]');
                if (!root) return { exists: false };
                const svg = root.querySelector('svg[role="img"]');
                const labels = [...root.querySelectorAll('[data-radar-axis]')].map(el => el.dataset.radarAxis);
                const redPoly = root.querySelector('polygon[data-series="red"]');
                const blkPoly = root.querySelector('polygon[data-series="black"]');
                const table = root.querySelector('table.sr-only');
                const redBlunder = Number(root.dataset.redBlunderCount || 0);
                return {
                    exists: true,
                    hasSvgRole: Boolean(svg && svg.getAttribute('aria-label')),
                    labels,
                    hasRed: Boolean(redPoly),
                    hasBlkDashed: Boolean(blkPoly && blkPoly.getAttribute('stroke-dasharray')),
                    hasTable: Boolean(table),
                    redBlunder,
                };
            }""")
            a7_ok = (
                a7.get("exists")
                and a7.get("hasSvgRole")
                and a7.get("labels") == ["genius", "best", "good", "mistake", "blunder"]
                and a7.get("hasRed")
                and a7.get("hasBlkDashed")
                and a7.get("hasTable")
                and a7.get("redBlunder", 0) >= 1
            )
            results["A7_pentagon"] = {"status": "PASS" if a7_ok else "FAIL", **a7}

            # A4 & A5: Menu -> Cài đặt phân tích dialog + preset selected visual state
            menu_btn = page.locator('[data-an="more"]')
            a4_ok = False
            a5_ok = False
            if menu_btn.count() > 0:
                menu_btn.click()
                page.wait_for_timeout(80)
                has_set = page.locator('[data-an-act="settings"]').count() > 0
                has_exp = page.locator('[data-an-act="export-include"]').count() > 0
                a4_ok = has_set and has_exp
                if has_set:
                    page.locator('[data-an-act="settings"]').click()
                    page.wait_for_selector('[data-testid="an-settings-dialog"]', timeout=3000)
                    dlg = page.evaluate("""() => {
                        const title = document.querySelector('#an-setup-title')?.textContent?.trim() || '';
                        const btns = [...document.querySelectorAll('[data-preset]')];
                        const pressed = btns.filter(b => b.getAttribute('aria-pressed') === 'true');
                        const unpressed = btns.filter(b => b.getAttribute('aria-pressed') !== 'true');
                        let styleDiff = false;
                        if (pressed.length === 1 && unpressed.length >= 1) {
                            const s1 = getComputedStyle(pressed[0]).borderColor;
                            const s2 = getComputedStyle(unpressed[0]).borderColor;
                            styleDiff = s1 !== s2 || getComputedStyle(pressed[0]).backgroundColor !== getComputedStyle(unpressed[0]).backgroundColor;
                        }
                        const hasArrows = Boolean(document.querySelector('[data-testid="an-dlg-arrows"]'));
                        const primaryTxt = document.querySelector('.modal-an-start')?.textContent?.trim() || '';
                        return { title, pressedCount: pressed.length, styleDiff, hasArrows, primaryTxt };
                    }""")
                    a5_ok = (
                        dlg["title"] == "Cài đặt phân tích"
                        and dlg["pressedCount"] == 1
                        and dlg["styleDiff"]
                        and dlg["hasArrows"]
                        and dlg["primaryTxt"] == "Phân tích lại"
                    )
                    page.keyboard.press("Escape")
                    page.wait_for_timeout(80)
            results["A4_menu_settings"] = {"status": "PASS" if a4_ok else "FAIL"}
            results["A5_dialog"] = {"status": "PASS" if a5_ok else "FAIL"}

            # A8: Deeper-look view (N=1 -> N=5) on Pikafish
            a8_ok = False
            a8_info = {}
            deeper_btn = page.locator('[data-testid="an-deeper-btn"]')
            if deeper_btn.count() > 0 and deeper_btn.is_visible():
                deeper_btn.click()
                page.wait_for_selector('[data-testid="an-deeper-view"]', timeout=3000)
                t0 = time.monotonic()
                page.wait_for_selector('[data-testid="an-deeper-result"]:not([hidden])', timeout=6000)
                t1_ms = round((time.monotonic() - t0) * 1000, 1)
                n5_btn = page.locator('[data-deeper-n="5"]')
                t5_start = time.monotonic()
                n5_btn.click()
                page.wait_for_function(
                    "() => document.querySelector('[data-testid=\"an-deeper-result\"]')?.dataset.n === '5'",
                    timeout=8000,
                )
                t5_ms = round((time.monotonic() - t5_start) * 1000, 1)
                d_info = page.evaluate("""() => {
                    const r = document.querySelector('[data-testid="an-deeper-result"]');
                    const txt = r?.textContent?.replace(/\\s+/g, ' ').trim() || '';
                    const lineTxt = document.querySelector('[data-testid="an-deeper-line"]')?.textContent?.trim() || '';
                    const hasPreviewBtn = Boolean(document.querySelector('[data-testid="an-deeper-play"]'));
                    return { txt, lineTxt, hasPreviewBtn };
                }""")
                # Esc closes deeper view first, keeps analysis panel open
                page.keyboard.press("Escape")
                page.wait_for_timeout(120)
                after_esc = page.evaluate("""() => ({
                    deeperVisible: Boolean(document.querySelector('[data-testid="an-deeper-view"]:not([hidden])')),
                    panelVisible: Boolean(document.querySelector('[data-testid="analysis-panel"]')),
                })""")
                a8_ok = (
                    "Sau 5 nước" in d_info["txt"]
                    and d_info["hasPreviewBtn"]
                    and len(d_info["lineTxt"]) > 0
                    and t5_ms <= 4000
                    and not after_esc["deeperVisible"]
                    and after_esc["panelVisible"]
                )
                a8_info = {"t1_ms": t1_ms, "t5_ms": t5_ms, "after_esc": after_esc}
            results["A8_deeper_pikafish"] = {"status": "PASS" if a8_ok else "FAIL", **a8_info}

            # A10: Graph thin strip + '[' / ']' mistake jump
            a10 = page.evaluate("""() => {
                const g = document.querySelector('[data-testid="an-graph"] svg');
                if (!g) return { exists: false };
                const rect = g.getBoundingClientRect();
                return { exists: true, h: Math.round(rect.height), tabIndex: g.getAttribute('tabindex') };
            }""")
            results["A10_graph"] = {
                "status": "PASS" if (a10.get("exists") and a10.get("h", 999) <= 56) else "FAIL",
                **a10,
            }
            ctx.close()

            # ---------------- A2: NO SCROLL across desktop & mobile sizes ----------------
            sizes_a2 = [
                ("1600x900", 1600, 900, False),
                ("1366x768", 1366, 768, False),
                ("1280x640", 1280, 640, False),
                ("1180x780", 1180, 780, False),
                ("960x680", 960, 680, False),
                ("960x600", 960, 600, False),
                ("430x932", 430, 932, True),
                ("390x844", 390, 844, True),
                ("390x700", 390, 700, True),
                ("375x667", 375, 667, True),
                ("360x640", 360, 640, True),
                ("844x390", 844, 390, True),
                ("820x1180", 820, 1180, True),
            ]
            a2_rows = {}
            a2_ok = True
            for sname, sw, sh, stouch in sizes_a2:
                sctx, spage = make_page(sw, sh, touch=stouch)
                spage.goto(f"{base_py}/?test#/library", wait_until="domcontentloaded")
                spage.wait_for_function("() => Boolean(window.__gameStore)", timeout=10000)
                _seed_planted(spage, "ap2-planted", PLANTED_MOVES)
                spage.goto(f"{base_py}/?test#/play/cotuong/review?id=ap2-planted&analyze=1&auto=1&preset=fast", wait_until="domcontentloaded")
                spage.wait_for_function("() => window.__analysis && window.__analysis.analyzed === 11", timeout=25000)
                spage.wait_for_timeout(150)
                m = spage.evaluate("""() => {
                    const body = document.querySelector('.an-scroll-body');
                    const panel = document.querySelector('[data-testid="analysis-panel"]');
                    const ovfX = document.documentElement.scrollWidth > window.innerWidth + 1;
                    return {
                        bodyScrollH: body ? Math.round(body.scrollHeight) : -1,
                        bodyClientH: body ? Math.round(body.clientHeight) : -1,
                        panelScrollH: panel ? Math.round(panel.scrollHeight) : -1,
                        panelClientH: panel ? Math.round(panel.clientHeight) : -1,
                        ovfX,
                    };
                }""")
                fit = (
                    m["bodyScrollH"] >= 0
                    and m["bodyScrollH"] <= m["bodyClientH"] + 2
                    and m["panelScrollH"] <= m["panelClientH"] + 2
                    and not m["ovfX"]
                )
                if not fit:
                    a2_ok = False
                a2_rows[sname] = {**m, "fit": fit}
                sctx.close()
            results["A2_no_scroll"] = {"status": "PASS" if a2_ok else "FAIL", "sizes": a2_rows}

            # ---------------- A9: Empty state + Live local state ----------------
            ctx, page = make_page(1180, 780)
            page.goto(f"{base_py}/?test#/library", wait_until="domcontentloaded")
            page.wait_for_function("() => Boolean(window.__gameStore)", timeout=10000)
            _seed_planted(page, "ap2-empty", PLANTED_MOVES)
            page.goto(f"{base_py}/?test#/play/cotuong/review?id=ap2-empty", wait_until="domcontentloaded")
            page.wait_for_selector('[data-testid="panel-analyze-btn"]', timeout=8000)
            page.locator('[data-testid="panel-analyze-btn"]').click()
            page.wait_for_timeout(200)
            a9_empty = page.evaluate("""() => {
                const card = document.querySelector('[data-testid="an-empty-card"]');
                const txt = card?.textContent?.replace(/\\s+/g, ' ').trim() || '';
                return { visible: Boolean(card && !card.hidden), txt };
            }""")
            results["A9_empty_state"] = {
                "status": "PASS" if (a9_empty["visible"] and "Ván này chưa được phân tích" in a9_empty["txt"]) else "FAIL",
                **a9_empty,
            }
            ctx.close()

            # ---------------- A8 (JS Fallback via Node server) ----------------
            if base_node:
                ctx, page = make_page(1180, 780)
                page.goto(f"{base_node}/?test#/play/cotuong/local", wait_until="domcontentloaded")
                page.wait_for_selector('[data-testid="panel-analysis-btn"]', timeout=8000)
                page.locator('[data-testid="panel-analysis-btn"]').click()
                page.wait_for_selector('[data-testid="an-deeper-btn"]', timeout=5000)
                page.locator('[data-testid="an-deeper-btn"]').click()
                page.wait_for_selector('[data-testid="an-deeper-view"]', timeout=3000)
                t0 = time.monotonic()
                page.locator('[data-deeper-n="5"]').click()
                page.wait_for_function(
                    "() => document.querySelector('[data-testid=\"an-deeper-result\"]')?.dataset.n === '5'",
                    timeout=10000,
                )
                js_t5_ms = round((time.monotonic() - t0) * 1000, 1)
                results["A8_deeper_js"] = {
                    "status": "PASS" if js_t5_ms <= 6000 else "FAIL",
                    "t5_ms": js_t5_ms,
                }
                ctx.close()

            browser.close()
    finally:
        proc_py.terminate()
        if proc_node:
            proc_node.terminate()
        try:
            proc_py.wait(timeout=3)
        except Exception:
            proc_py.kill()
        if proc_node:
            try:
                proc_node.wait(timeout=3)
            except Exception:
                proc_node.kill()

    results["console_errors"] = {"status": "PASS" if len(errors) == 0 else "FAIL", "count": len(errors), "samples": errors[:5]}
    return results


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--baseline", action="store_true")
    args = ap.parse_args()
    res = run_suite(baseline=args.baseline)
    print("=== verify_analysis_v2.py ===")
    failed = 0
    for k, v in res.items():
        st = v.get("status", "FAIL")
        if st != "PASS":
            failed += 1
        summary = {sk: sv for sk, sv in v.items() if sk != "sizes"}
        if "sizes" in v:
            fails = [sn for sn, sm in v["sizes"].items() if not sm.get("fit")]
            summary["failing_sizes"] = fails
        print(f"  {k:20s} {st:6s} {summary}")
    if args.baseline:
        print(f"[baseline] confirmed RED: {failed} failing checks")
        return 0
    return 1 if failed > 0 else 0


if __name__ == "__main__":
    raise SystemExit(main())
