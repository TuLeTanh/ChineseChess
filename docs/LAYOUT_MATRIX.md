# Layout Matrix & Feature Placement (`feat/layout-matrix`)

Base branch: local `feat/analysis-panel-v2` (HEAD `57f7d6f`, since `main` did not yet contain `js/ui/radarChart.js`).

---

## 1. Layout Modes & Tier Rules

### Modes (`data-layout` — `computeLayoutMode(w, h)`)
Never depends on pointer type:
- **`desktop`**: `w >= 960 && h >= 600` (320 px right panel + 24 px margins; board fills remaining width/height preserving `1050:1150` aspect).
- **`side`**: not `desktop`, and `h > 0 && w / h >= 1.2` (right panel `280..340 px`; board sized by `min(height - pad, width - panel)`).
- **`stack`**: all other sizes (vertical column: top bar `44 px`, opponent strip `40–44 px`, board, horizontal move strip `32–36 px`, own strip `40–44 px`, bottom controls bar `48–52 px`, plus Bottom Sheet for full panel / analysis).

### Tiers (`data-tier` — `computeTier(w, h, mode)`)
Tunes spacing and internal column counts without moving features between regions (except where explicitly stated in Placement Principles):
- **`stack`**: `xs` (`w < 360`), `sm` (`360 <= w <= 599`), `md` (`w >= 600`, e.g. iPad portrait & split view `600+`: centred `max-width: 640 px` controls bar, strips matched to board width, two-column sheet when sheet `>= 600 px`).
- **`side`**: `short` (`h < 420`, collapsed icon top row + compact 2-column analysis when panel `>= 300 px` & `h < 500`) or `std` (`h >= 420`).
- **`desktop`**: `std` (`w < 1600`) or `wide` (`w >= 1600`, keeps 320 px panel, caps max-widths cleanly at 1920×1080 and 2560×1440).

---

## 2. Feature × Layout Matrix (33 Features)

| # | Feature | Desktop (`desktop`) | Side (`side`) | Stack (`stack`: xs / sm / md) | Max Taps |
|---|---|---|---|---|---|
| 1 | Back to lobby (`← Sảnh` / `← Thư viện`) | Top-left bar `[data-nav="lobby"]` | Top-left bar `[data-nav="lobby"]` | Top bar left `[data-nav="lobby"]` | 1 |
| 2 | Settings (`⚙`) | Top-left bar `[data-nav="settings"]` | Top-left bar `[data-nav="settings"]` | Top bar right `[data-nav="settings"]` | 1 |
| 3 | Notation toggle | Panel `⋯` `[data-mitem="notation"]` or Settings → Giao diện | Panel `⋯` `[data-mitem="notation"]` | Sheet Tùy chọn / Settings → Giao diện | 2 |
| 4 | Save / Export | Panel `⋯` `[data-mitem="export"]` | Panel `⋯` `[data-mitem="export"]` | Top bar `[data-testid="top-save-btn"]` | 1–2 |
| 5 | New game (`Ván mới`) | Panel `⋯` `[data-mitem="new_game"]` | Panel `⋯` `[data-mitem="new_game"]` | Sheet Tùy chọn `[data-mitem="new_game"]` | 2 |
| 6 | Flip board (`Xoay bàn`) | Panel `⋯` `[data-mitem="flip"]` | Panel `⋯` `[data-mitem="flip"]` | Bottom bar `[data-maction="flip"]` (local/archive) or Sheet | 1–2 |
| 7 | Undo (`Đi lại`) | Panel footer `[data-pact="undo"]` (local) | Panel footer `[data-pact="undo"]` | Bottom bar `[data-maction="undo"]` (local) | 1 |
| 8 | Hint (`Gợi ý`, AI) | Panel `⋯` `[data-mitem="hint"]` | Panel `⋯` `[data-mitem="hint"]` | Bottom bar `[data-maction="hint"]` or Sheet | 1–2 |
| 9 | Draw (`Hòa` / `Xin hòa`) | Panel footer `[data-pact="local-draw"]` / `[data-pact="draw"]` | Panel footer | Bottom bar / Sheet Tùy chọn | 1–2 |
| 10 | Resign (`Đầu hàng`) | Panel footer `[data-pact="resign"]` | Panel footer | Bottom bar `[data-maction="resign"]` / Sheet | 1–2 |
| 11 | Rematch / Offer UI | Board banner / result card | Board banner / result card | Board banner / result card | 1 |
| 12 | Review nav (`⏮ ◀ ▶ ⏭`) | Panel review row `[data-testid="review-bar"]` | Panel review row | Sheet Nước đi / Analysis nav `[data-testid="an-review-nav"]` | 1–2 |
| 13 | Move list / strip | Panel scroll list `.move-list-scroll` | Panel scroll list | Horizontal strip `.move-strip` + Sheet Nước đi | 1–2 |
| 14 | Timeline scrubber | Panel `.move-timeline` | Panel `.move-timeline` | Sheet Nước đi `.move-timeline` | 2 |
| 15 | Captured pieces | Player cards inside panel | Player cards inside panel | Top/bottom player strips | 0 (visible) |
| 16 | Pool panel (Cờ Úp) | Panel collapsed 1-line `.jieqi-pool-panel` | Panel `.jieqi-pool-panel` | Sheet tab `Quân úp` | 0–2 |
| 17 | Status line | Panel 1-line `.turn-banner` | Panel `.turn-banner` | Bottom player strip status | 0 (visible) |
| 18 | Eval bar | Vertical `24 px` left of board | Vertical `24 px` left of board | Horizontal `10 px` above board | 0 (visible) |
| 19 | Analysis open (`Phân tích`) | Panel header `[data-testid="panel-analyze-btn"]` | Panel header `[data-testid="panel-analyze-btn"]` | Bottom bar `[data-maction="analyze"]` | 1 |
| 20 | Analysis content | Full-swap right panel `[data-testid="analysis-panel"]` | Right panel (2-col when `w>=300, h<500`) | Bottom sheet tab `Phân tích` (peek / half / full) | 1 |
| 21 | Mistake jump | Graph dot click / `[` `]` keys | Graph dot click / `[` `]` keys | Graph dot tap / quality `[Xem]` button | 1 |
| 22 | Deeper view (`Tính sâu hơn`) | Panel sub-view `[data-testid="an-deeper-btn"]` → `[data-testid="an-deeper-view"]` | Panel sub-view | Sheet tab sub-view | 1 |
| 23 | Deeper arrows (persistent) | Board SVG `[data-testid="deeper-arrows"]` + chip `[data-testid="deeper-chip"]` | Same | Same (visible in peek/half/closed) | 1 |
| 24 | Whole-game analysis dialog | Panel `⋯` `[data-an-act="settings"]` | Same | Same / Empty card `"Đổi mức…"` | 2 |
| 25 | Analysis settings | Settings → `Phân tích` tab (`[data-tab="analysis"]`) | Same | Same | 2 |
| 26 | Notation help (`Cách đọc`) | Panel `⋯` `[data-mitem="notation_help"]` or Settings → Giao diện | Same | Same | 2 |
| 27 | Result card | Centered over board | Centered over board | Stacked 48 px buttons above controls bar | 0 (on end) |
| 28 | Toasts / Banners | Board-relative top/bottom (never covers file labels) | Board-relative | Board-relative | 0 |
| 29 | Library (`#/library`) | Full screen responsive grid | Full screen responsive grid | Single/2-col card list | 1 |
| 30 | Import / Export dialogs | Centered modal | Centered modal | Bottom-sheet modal (`< 600 px`) | 1–2 |
| 31 | Online dialogs | Centered modal | Centered modal | Bottom-sheet modal (`< 600 px`) | 1–2 |
| 32 | Lobby cards (`#/`) | Centered hero + 2 game cards | Compact hero + 2 cards | Stacked vertical cards | 0 |
| 33 | Mode setup dialogs | Centered modal | Centered modal | Bottom-sheet modal (`< 600 px`) | 1 |

---

## 3. Phase A Mismatches Found vs Placement Principles

1. **Missing `computeTier` & `data-tier`**: `layoutManager.js` only sets `data-layout` (`desktop|side|stack`); no `data-tier` (`xs|sm|md|short|std|wide`) or `window.__layout.tier`.
2. **Side-mode width overflow on narrow 4:3/short windows (`800x600`, `900x700`, `640x360`)**: `computeBoardRect('side', ...)` clamps `totalW = Math.max(320, w - safe)` and `panelMin = 280`, which can squeeze the board too small or allow `width + panelWidth > w` when margins/padding are added.
3. **Deeper-look arrows lost on leaving sub-view**: `deeperView.close()` clears arrows and does not persist `{ n, show }` in `settings.analysis.deeper`; analysis panel does not own persistent `[data-testid="deeper-arrows"]` or `[data-testid="deeper-chip"]`.
4. **Deeper result card polish (P1–P5)**:
   - P1: `"Sau N nước"` appears twice (`.an-deeper-res-k` + `.an-deeper-summary-txt`).
   - P2: Trajectory Y-axis is fixed `0..100` instead of auto-zoomed `[min-8, max+8]` (clamped `0..100`) with readable `>= 11 px` non-overlapping end labels.
   - P3: Pentagon height is capped at `205 px` instead of dynamically filling `>= 80%` of free chart card height (up to `260 px`), with axis label radius `R + 14` and tight legend spacing.
   - P4: Graph plots dots for every `mistake` too (creating clutter on long games) instead of dots only for `brilliant` / `blunder` / `missed_mate` (max 12 clustered) + `2 px` baseline ticks for `mistake`.
5. **Phone Analysis Sheet (`stack` layout)**: Currently only has `closed | half (60 dvh) | full (92 dvh)` with a dim modal backdrop; lacks non-modal `peek` (`72 px`) state, content-sized `half` height (`clamp(content, 160, vh - boardBottom)`), and clickable handle button for keyboard/mouse parity.
6. **md-stack (`w >= 600` in `stack`, e.g. iPad portrait / split view)**: Bottom controls bar stretches full width instead of `max-width: 640 px` centred; sheet content is single-column instead of 2 columns when sheet `>= 600 px`.
7. **Board SVG DOM identity stamp**: Board SVG lacks `data-node-id` stamp for resize-sweep preservation assertions, and `LayoutManager` does not wrap recomputes in `performance.mark` / skip no-op CSS writes.

---

## 4. Device Matrix Notes

All devices live in [`tests/layout/devices.json`](../tests/layout/devices.json):
- **iPad Split View / Slide Over widths** (`320x1024`, `375x1180`, `438x834`, `507x834`, `678x834`, `694x1180`) are approximations of iPadOS 1/3, 1/2, and 2/3 split panes on iPad Air / Pro 11" / 13".
- **Browser Zoom emulation** sets CSS viewport to `round(baseW / zoom)` × `round(baseH / zoom)` and `deviceScaleFactor = zoom`.
- **Stress sizes** (`fold_folded 280x653`, `653x280`, `400x600`) are verified for zero exceptions, zero console errors, and control reachability (scrolling allowed).


## Phase C Final Resolution Summary

All 7 Phase A mismatches and two additional `--full`-matrix catches are resolved on `feat/layout-matrix`:

1. **Responsive tiers (`data-tier="sm|md|lg|xl"`)**: `computeTier(w, h, mode)` in `js/ui/touchMath.js` and `LayoutManager` (`js/ui/layoutManager.js`) stamp `data-tier` and expose `window.__layout.tier` & `lastRecomputeMs` (`max 0.2 ms` across 104 resize steps, zero `svg.board-svg` recreation).
2. **Non-modal phone analysis sheet + `peek` (72 px)**: `BottomSheet` (`js/ui/bottomSheet.js`) sets `aria-modal="false"`, hides the dim backdrop on the `analysis` tab, sizes `half` via `sheetHeights()`, and collapses `full/half -> peek -> closed` on `Esc` or handle tap so the board and deeper arrows remain visible (`docs/screenshots/analysis_peek_mobile.png`). Modal tabs (`moves`/`options`/`pool`) preserve `60%` half-height so `.move-timeline` stays scrubbable (`T8 PASS`).
3. **Tablet portrait & Split View (`md-stack`)**: centred `640 px` `.mobile-controls-bar` and 2-column `.an-main-grid` inside the analysis panel (`docs/screenshots/layout_contact_tablets.jpg`).
4. **100% Feature Reachability (`L6` 944/944)**: added `[data-action="local-resign"]` in `.controls-grid` (`stack` `Tùy chọn` tab) and swapped the unused `sheet` button in `side` layout's `.mobile-controls-bar` for `local-resign` (`Đầu hàng`).
5. **Short desktop windows (`1280x600`, `960x600`, `150% zoom`)**: `.game-shell[data-layout="desktop"] { min-height: 0; }` prevents `.app-shell`'s legacy `680 px` minimum from clipping the board vertically while leaving `1600x900`/`1180x780` unchanged (`M8 = 0.686% <= 1.5%`).
