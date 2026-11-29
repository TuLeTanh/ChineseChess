# Layout Matrix & Deeper Persistence Scoreboard (`feat/layout-matrix`)

## 1. Before vs After Summary

| Suite / Check | Baseline (RED) | After (GREEN) | Key Numbers |
|---|---|---|---|
| `tests/layout/layoutMath.test.js` (B3.1–B3.5) | **FAIL** | **PASS (5/5)** | `computeTier`, `computeLayoutMode`, `computeBoardRect` (62 devices), `sheetHeights`, `settings.analysis.deeper` + `?test` guard |
| `node --test` (all 9 suites incl. `server.test.js`) | — | **PASS (68/68)** | 61 offline + 7 online server (`1` optional slow PERFT4 skipped), 0 failures |
| `verify_deeper_persist.py` (D1–D10, P1–P5) | **FAIL** | **PASS (10/10)** | `sauCount=1`, `yRange=43..71`, `pentH=227/239px`, `dots=1`, reload/panel/rotate persist, `console_errors=0` |
| `verify_resize_sweep.py` (104 steps) | **FAIL** | **PASS** | `steps=104`, `node_id_kept=True`, `max_recompute_ms=0.2ms <= 8ms`, `failures=0`, `errors=0` |
| `verify_feature_flows.py --quick` (17 REP) | — | **PASS (17/17)** | `16.7s`, `failed=0`, `errors=0` |
| `verify_layout_matrix.py --quick` (Chromium, 18 REP) | **FAIL** (`L6: 110/136`, `L9: 0/18`, `L12: 0/8`) | **PASS (39.6s)** | `L1=34/34`, `L2=17/17`, `L6=136/136`, `L7=17/17`, `L9=18/18`, `L12=8/8`, `console_errors=0` |
| `verify_layout_matrix.py --quick --browser webkit` (18 REP) | — | **PASS (79.2s)** | `L1=34/34`, `L2=17/17`, `L6=136/136`, `L7=17/17`, `L9=18/18`, `L12=8/8`, `console_errors=0` |
| `verify_layout_matrix.py --full --theme both` (Chromium, 62 devices × 2 themes = 124 configs) | — | **PASS (190.3s)** | `L1=236/236`, `L2=118/118`, `L6=944/944`, `L7=118/118`, `L9=124/124`, `L12=48/48`, `console_errors=0` |
| `verify_layout_matrix.py --browser firefox` | — | **SKIPPED** | Playwright Firefox binary not installed on this machine (`firefox-1538/firefox/firefox.exe` absent); Chromium + WebKit verified |
| `verify_analysis_v2.py` | — | **PASS (12/12)** | `A1..A10` PASS, `console_errors=0` |
| `verify_panel.py`, `verify_notation.py`, `verify_analysis.py` | — | **PASS** | All checks PASS, `console_errors=0` |
| `verify_dialogs.py` (Chromium + WebKit) | — | **PASS** | Chromium `147/147`, WebKit `66/66`, `offline_bug=0`, `console_errors=0` |
| `verify_mobile_all.py` (Chromium + WebKit) | — | **PASS** | `M1..M9`, `T1..T14`, `WK_T1`, `WK_T10`, `M8 max_diff_pct=0.686% <= 1.5%` (Chromium), `0.0%` (WebKit), `console_errors=0` |
| Legacy gates (`verify_jieqi`, `verify_saves`, `verify_sound`, `verify_security`) | — | **PASS** | All PASS, `0` console errors |

### Full 62-Device Breakdown (`--full --theme both`, 190.3s)
- **Phones portrait & landscape**: 100% PASS (`L1`, `L2`, `L6`, `L7`, `L9`, `L12`).
- **Tablets portrait, landscape & iPad Split View / Slide Over**: 100% PASS (`md-stack` 2-col analysis, `desktop` landscape).
- **Desktop resized windows & Browser Zoom (125%–200%)**: 100% PASS (short-window `1280x600` / `960x600` / `150% zoom` fixed via `.game-shell[data-layout="desktop"] { min-height: 0 }`).
- **Hybrid pointers (`any-pointer: fine` + `pointer: coarse`)**: 100% PASS.
- **Stress sizes (`280x653`, `653x280`, `400x600`)**: 100% PASS (zero exceptions, zero console errors, all controls reachable).

## 2. Visual Self-Evaluation Rubric (R1–R6, scale 1–5)

| Layout Group | Screenshots Inspected | R1 Board First | R2 Fit / Zero-Scroll | R3 Hierarchy & Contrast | R4 Polish (P1–P5) | R5 Touch / Hit Areas | R6 Theme Parity |
|---|---|---:|---:|---:|---:|---:|---:|
| **Phones portrait (`sm-stack`)** | `docs/screenshots/layout_contact_phones.jpg`, `docs/screenshots/analysis_peek_mobile.png` | 5 | 5 | 5 | 5 | 5 | 5 |
| **Phones landscape (`sm-side`)** | `docs/screenshots/layout_contact_phones.jpg` (`ip14_land 844x390`) | 5 | 5 | 5 | 5 | 5 | 5 |
| **Tablets portrait & split (`md-stack`)** | `docs/screenshots/layout_contact_tablets.jpg` (`ipad_mini`, `ipad_air`, `split_507x834`) | 5 | 5 | 5 | 5 | 5 | 5 |
| **Tablets landscape & hybrid (`desktop`)** | `docs/screenshots/layout_contact_tablets.jpg` (`ipad_air_land`, `ipad_pro13_land`, `hybrid_ipad_air`) | 5 | 5 | 5 | 5 | 5 | 5 |
| **Desktop & resized / zoom (`desktop`/`side`/`md-stack`)** | `docs/screenshots/layout_contact_desktop_resized.jpg`, `docs/screenshots/analysis_deeper_kept.png` | 5 | 5 | 5 | 5 | 5 | 5 |

### Checked Items & Considered Improvements
1. **Tall-screen `.an-chart-card` vertical gap (`1920x1080`)** — *Fixed*: switched `.an-chart-card` from `justify-content: space-between` to `justify-content: flex-start`, eliminating the awkward middle gap while expanding the pentagon to `227/239 px` (95% of free card height).
2. **Short desktop window board clipping (`1280x600`, `960x600`, `150% zoom`)** — *Fixed*: `.app-shell { min-height: 680px }` forced a `632px` board on `600px`-tall viewports; scoped `.game-shell[data-layout="desktop"] { min-height: 0; }` so short windows fit cleanly without changing `1600x900`/`1180x780` (`M8 = 0.686%`).
3. **`side`-layout Resign reachability (`844x390`, `900x700`, `200% zoom`)** — *Fixed*: in `side` layout the docked panel has no bottom sheet, so the unused `sheet` button in `.mobile-controls-bar` was replaced with `local-resign` (`Đầu hàng`), making resign 1-tap reachable across every layout.
4. **Phone `moves` vs `analysis` sheet height (`T8` vs `L12`)** — *Fixed*: `BottomSheet._getHeights()` keeps modal tabs (`moves`/`options`/`pool`) at full `60%` height so `.move-timeline` stays interactive (`T8 PASS`), while the non-modal `analysis` tab stays below `boardBottom` and supports the 72 px `peek` bar (`L12 PASS`).
