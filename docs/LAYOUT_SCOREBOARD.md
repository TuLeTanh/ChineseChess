# Layout Matrix & Deeper Persistence Scoreboard (`feat/layout-matrix`)

## Baseline (before implementation — RED)

| Suite / Check | Baseline Status | Key Numbers |
|---|---|---|
| `tests/layout/layoutMath.test.js` (B3) | **RED (FAIL)** | `computeTier`, `sheetHeights`, `isFakeEngineEnabled`, `settings.analysis.deeper` not implemented |
| `verify_deeper_persist.py` (D1–D10, P1–P5) | **RED (FAIL)** | Deeper arrows not persisted on back, no `deeper-chip`, duplicated `"Sau N nước"`, no trajectory auto-zoom |
| `verify_resize_sweep.py` (104 steps) | **RED (FAIL)** | `node_id_kept=False` (`missing svg.board-svg data-node-id`), `errors=0` |
| `verify_layout_matrix.py --quick` (18 REP, 29.2s) | **RED (FAIL)** | `L1`: 34/34, `L2`: 17/17, `L6`: 110/136 (`resign` & `save` in stack sheet), `L7`: 17/17, `L9`: 0/18 (`data-tier` missing), `L12`: 0/8 (no `peek` bar / modal backdrop on analysis tab), `console_errors`: 0 |

*(After-implementation numbers will be appended in Phase D.)*
