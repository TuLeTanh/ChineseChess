# Analysis Panel v2 — Redesign Map & Specification (`feat/analysis-panel-v2`)

Base branch: `origin/feat/traditional-notation` (commit `294caef`, since `main` did not yet contain `js/notation/traditional.js`).

---

## 1. Phase A — Map of Current Elements → New v2 Design

### A. Analysis Panel (`js/ui/analysisView.js`)

| Current Element / Selector | Current Role | Status in v2 | Target / New Selector |
|---|---|---|---|
| `.an-sticky-header` (`← Về ván`, `Phân tích`, `[data-testid="an-engine-badge"]`, `[data-an="more"]`) | Sticky header (42 px) + overflow menu (`preset-fast/standard/deep`, `rerun`, `toggle-arrows`) | **KEPT & SIMPLIFIED** | `[data-testid="an-header"]` (40 px): `← Về ván` (`[data-testid="an-back-btn"]`), `Phân tích` + muted engine badge, `⋯` menu containing `"Cài đặt phân tích…"` (`[data-an-act="settings"]`) & `"Kèm phân tích khi xuất"` (`[data-an-act="export-include"]`) |
| `[data-testid="an-stepper"]` (`⏮ ◀ Nước X/Y ▶ ⏭`) | Step navigation inside analysis panel | **KEPT** | `[data-testid="an-review-nav"]` (40 px, keeps `[data-an-step]` & `[data-testid="an-step-counter"]`) |
| `[data-testid="an-run-row"]` (`[data-an="run"]` yellow "Phân tích lại", `[data-an="arrows"]` "Mũi tên", `[data-an="filter"]` "Chỉ hiện sai lầm") | Run/arrows/filter toolbar row | **REMOVED** | Yellow "Phân tích lại" moved into dialog (`⋯ → Cài đặt phân tích…`); arrows toggle moved to `settings.analysis.arrows` (Settings tab + dialog); "Chỉ hiện sai lầm" move-list filter **deleted** |
| `.an-progress-wrap` (`Đang phân tích…`, `[data-an="stop"]`) | Progress bar + cancel | **KEPT (COMPACT)** | `[data-testid="an-progress-card"]`: `"Đang phân tích nước X/Y"` + thin bar + `"Hủy"` (`[data-an="stop"]`) |
| `.an-notice` | Empty/error/notice box | **REPLACED BY DEDICATED STATES** | Empty state card (`[data-testid="an-empty-card"]`: `"Ván này chưa được phân tích"`, primary `"Phân tích ván"`, text `"Đổi mức…"`), error card with `"Thử lại"`, partial badge `[data-testid="analysis-incomplete"]` (`"Chưa đầy đủ"`) |
| `[data-testid="an-verdict-card"]` | 5-band Vietnamese verdict + score + 2-color win% bar | **KEPT & REFINED (INSIDE TOP CARD)** | `[data-testid="an-verdict"]` inside single top card: line 1 band (18 px, 600) + `scoreText` (`Đỏ +1.8` / `Chiếu bí sau 3 nước`, never `M3`/`#`); line 2 10 px two-color bar + 20 px tabular `"Đỏ x %"` / `"Đen y %"` (`x + y = 100`) |
| `[data-testid="an-quality-card"]` | Move quality + sentence + "Xem nước tốt hơn" / "Thử nước này" | **KEPT & COMPACTED (INSIDE TOP CARD)** | `[data-testid="an-quality"]`: class symbol + Vietnamese label (incl. `!! Thiên tài` teal), move text + muted paren, `"-x %"` right for mistakes; for mistake classes only: compact 2nd line `"Nước tốt hơn: <text> [Xem] [Thử nước này]"` |
| `[data-testid="an-next-moves"]` (`.an-pv-line-block`, `.an-pv-chip`, `.an-deeper-btn` "Sâu hơn", `.an-try-btn`, `[data-testid="an-played-row"]`) | Multi-line 6/8-ply PV chip list + ghost preview | **REMOVED & REPLACED** | Replaced by single 40 px outline button `[data-testid="an-deeper-btn"]` (`"Tính sâu hơn ›"`) opening full sub-view `js/ui/deeperView.js` (`[data-testid="an-deeper-view"]`, N = 1..5 picker, trajectory, single muted line, `"▶ Xem trên bàn cờ"` 700 ms/ply preview) |
| `.an-graph-wrap` (`.an-graph-svg` 72 px + legend) | Win% area graph | **KEPT & COMPACTED (INSIDE CHART CARD)** | `[data-testid="an-graph"]`: thin strip (48 px desktop / 44 px phone), 50% midline, brilliant (teal) + mistake (orange) + blunder (red) dots, pointer-capture scrub, `[` / `]` mistake jump, `←`/`→` keyboard focus |
| `.an-summary-card` (`.an-rings-row`, `.an-counts`, `.an-top-mistakes`, `.an-mistake-item`) | Accuracy rings + text counts + top-3 mistakes list | **REMOVED & REPLACED** | Replaced by pure-SVG **Pentagon Radar Chart** `js/ui/radarChart.js` (`[data-testid="an-pentagon"]`, 5 axes: `Thiên tài`, `Tốt nhất`, `Tốt`, `Sai lầm`, `Sai lầm nặng`, Đỏ solid + Đen dashed, interactive 44 px hit targets + `aria-live` + hidden a11y table) + compact legend line `[data-testid="an-legend"]` (`"● Đỏ x % chính xác ◆ Đen y % chính xác"` + `"Tỉ lệ nước đi theo từng loại"`) |

### B. Analysis Setup Dialog (`js/ui/analysisView.js` → `openSetupModal`)

| Current Element / Selector | Status in v2 | Target |
|---|---|---|
| `#an-setup-title` ("Phân tích cả ván") | **RENAMED** | `"Cài đặt phân tích"` |
| `.an-preset-row` (`[data-preset="fast\|standard\|deep"]`) | **FIXED** | Selected state visibly highlighted (gold border + check icon + `aria-pressed="true"`), synced with `settings.analysis.preset` |
| `[data-testid="an-est-line"]`, `[data-testid="an-long-warn"]` | **KEPT** | Format `"~8 giây (51 thế cờ)"`, range selector for `> 150` plies or `> 5` min |
| *(new)* Arrows toggle | **ADDED** | `"Hiện mũi tên nước tốt nhất trên bàn cờ"` synced with `settings.analysis.arrows` |
| `.modal-cancel`, `.modal-an-start` | **KEPT** | `"Đóng"` + contextual primary button: `"Bắt đầu phân tích"` / `"Phân tích lại"` / `"Phân tích cả ván"` |

### C. Settings Modal (`js/ui/settingsModal.js`)

- Add `"Phân tích"` tab (`[data-tab="analysis"]`) with the same `preset` (`Nhanh` / `Chuẩn` / `Sâu`) and `arrows` toggle, sharing `settingsStore` state (`settings.analysis`).

---

## 2. Old Tests Referencing Removed / Changed Elements

| Test File | Old Reference | Planned v2 Update |
|---|---|---|
| `tools/verify_analysis.py` | `[data-an="run"]`, `[data-an="arrows"]`, `[data-an="filter"]`, `.an-mistake-item`, `[data-testid="an-played-row"]`, `.an-rings-row` | Update to v2 selectors (`[data-testid="an-empty-card"]`, `[data-testid="an-pentagon"]`, `[data-testid="an-legend"]`, `[data-testid="an-quality"]`, `[data-testid="an-verdict"]`, `settings.analysis.arrows`, `[` / `]` or graph mistake dot click) |
| `tools/verify_panel.py` | `[data-testid="an-verdict-card"]`, `[data-testid="an-next-moves"]`, `.an-pv-chip`, `[data-an="deeper"]` | Update to `[data-testid="an-verdict"]`, `[data-testid="an-deeper-btn"]`, `[data-testid="an-deeper-view"]`, `"▶ Xem trên bàn cờ"` preview banner |
| `tools/verify_notation.py` | `.an-mistake-item`, `[data-testid="an-quality-card"]`, `[data-testid="an-played-row"]`, `.an-pv-chip` | Update to click blunder dot on `[data-testid="an-graph"]`, inspect `[data-testid="an-quality"]` & deeper view move line |
| `tools/verify_dialogs.py` | `settings` tabs (`account`, `appearance`, `game`, `audio`), `analysis_setup` | Add `settings_analysis` tab audit + keep `analysis_setup` audit |

*(Selector changes will be finalized in Phase D once all suites are green.)*


## Deeper-Look Persistence & Polish (`feat/layout-matrix`)

- **Persistent deeper arrows (`settings.analysis.deeper`)**: additive `{ n: 1..5, show: boolean }` inside `v: 2` settings (default `{ n: 1, show: false }`). Leaving the deeper view back to the main analysis panel keeps the numbered arrows (`1..N`) on the board and shows `[data-testid="deeper-chip"]` (`"Đang hiện N nước trên bàn cờ ✕"`) plus dynamic `"Tính sâu hơn · N nước ›"`.
- **Ply stepping & concurrency**: stepping to another ply clears stale arrows immediately and debounces (`250 ms`) recomputation for the new FEN, queuing cleanly behind any active whole-game analysis (`"Đang chờ máy…"`). Dismissing `✕` clears arrows and sets `show: false`.
- **Visual Polish (P1–P5)**:
  - **P1**: single `"Sau N nước"` label (removed duplication).
  - **P2**: auto-zoomed trajectory Y-axis `[min-8, max+8]` clamped to `0..100` (`data-y-range`) with `11 px` end labels and D10 point-0 alignment with the verdict bar.
  - **P3**: enlarged radar chart viewBox (`280×216`, `R=74`, `max-height: 260px`) filling ~95% of free card height; `.an-chart-card { justify-content: flex-start }` removes tall-screen vertical gaps.
  - **P4**: clustered graph markers (`brilliant`/`blunder`/`missed_mate` capped at 12; `mistake` rendered as `2 px` baseline ticks; gold cursor dot).
  - **P5**: `?test=1&fakeEngine=1` deterministic fake engine adapter strictly guarded by `?test`.
- **Curated screenshots**: [`docs/screenshots/analysis_deeper_kept.png`](screenshots/analysis_deeper_kept.png), [`docs/screenshots/analysis_peek_mobile.png`](screenshots/analysis_peek_mobile.png).
