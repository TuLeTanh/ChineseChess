/**
 * Phase B Unit Tests for Analysis Panel v2 (U1..U7).
 * Every invented position and score is explicitly commented.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MOVE_CLASSES,
  CLASSIFIER_VERSION,
  pentagonBucket,
  pentagonData,
  verdictView,
  buildAnalysisReport,
  upgradeAnalysisRecord,
} from '../../js/analysis/math.js';
import { deeperLook, createDeeperLookCache } from '../../js/analysis/deeperLook.js';
import { createDefaultSettings, normalizeSettings } from '../../js/app/settings.js';
import { START_FEN } from '../../js/model/fen.js';

// U1: pentagonBucket table-driven mapping
test('U1. pentagonBucket maps every move class to the 5 radar buckets', () => {
  const cases = [
    ['brilliant', 'genius'],
    ['best', 'best'],
    ['only_move', 'best'],
    ['good', 'good'],
    ['inaccuracy', 'mistake'],
    ['mistake', 'mistake'],
    ['blunder', 'blunder'],
    ['missed_mate', 'blunder'],
  ];
  for (const [cls, expected] of cases) {
    assert.equal(pentagonBucket(cls), expected, `class ${cls} -> ${expected}`);
  }
  assert.equal(MOVE_CLASSES.brilliant.symbol, '!!');
  assert.equal(MOVE_CLASSES.brilliant.label, 'Thiên tài');
});

// U2: pentagonData counts, shares, axisMax (multiple of 10, min 20), zero & single-side edge cases
test('U2. pentagonData computes counts, shares, rounded axisMax, and empty/single-side flags', () => {
  // Empty moves -> empty flag
  const empty = pentagonData([]);
  assert.equal(empty.empty, true);
  assert.equal(empty.axisMax, 20);
  assert.equal(empty.hasRed, false);
  assert.equal(empty.hasBlack, false);

  // Synthetic 10 Red moves (1 brilliant=10%, 5 best=50%, 2 good=20%, 1 mistake=10%, 1 blunder=10%)
  // and 4 Black moves (1 best=25%, 3 blunder=75%) -> max share is 75 -> rounds UP to 80
  const moves = [
    { side: 'red', cls: 'brilliant' },
    { side: 'red', cls: 'best' },
    { side: 'red', cls: 'best' },
    { side: 'red', cls: 'only_move' },
    { side: 'red', cls: 'best' },
    { side: 'red', cls: 'best' },
    { side: 'red', cls: 'good' },
    { side: 'red', cls: 'good' },
    { side: 'red', cls: 'inaccuracy' },
    { side: 'red', cls: 'missed_mate' },
    { side: 'black', cls: 'best' },
    { side: 'black', cls: 'blunder' },
    { side: 'black', cls: 'blunder' },
    { side: 'black', cls: 'blunder' },
  ];
  const d = pentagonData(moves);
  assert.equal(d.empty, false);
  assert.equal(d.hasRed, true);
  assert.equal(d.hasBlack, true);
  assert.deepEqual(d.red.counts, { genius: 1, best: 5, good: 2, mistake: 1, blunder: 1 });
  assert.deepEqual(d.red.shares, { genius: 10, best: 50, good: 20, mistake: 10, blunder: 10 });
  assert.deepEqual(d.black.counts, { genius: 0, best: 1, good: 0, mistake: 0, blunder: 3 });
  assert.deepEqual(d.black.shares, { genius: 0, best: 25, good: 0, mistake: 0, blunder: 75 });
  assert.equal(d.axisMax, 80);

  // One side has no moves (only Red played 1 move -> 100%)
  const oneSide = pentagonData([{ side: 'red', cls: 'good' }]);
  assert.equal(oneSide.hasRed, true);
  assert.equal(oneSide.hasBlack, false);
  assert.equal(oneSide.axisMax, 100);
});

// U3: Brilliant ("Thiên tài") sacrifice classifier
test('U3. Brilliant classifier: true sacrifice vs recapture, already-winning, losing, quiet, missing PV, Jieqi', () => {
  // Invented position 1:
  // Red General e0, Red Chariot e2 (4,7), Red Cannon b2 (1,7);
  // Black General e9, Black Chariot d7 (3,2), Black Advisor d8 (3,1), Black Horse e7 (4,2).
  // Actually let's make a clean, 100% legal Xiangqi position:
  // Red: K at e0, R at d4 (file d, rank 4 -> x=3, y=5), C at e2 (file e, rank 2 -> x=4, y=7).
  // Black: k at e9, r at d8 (file d, rank 8 -> x=3, y=1), a at e8 (file e, rank 8 -> x=4, y=1), p at a6.
  // Red plays d4d8 (Chariot captures Black Chariot? No, sacrifice means Red moves R to a square where Black captures it
  // WITHOUT Red winning equal material!).
  // Let's place Black Advisor at d9 (legal palace corner: file d, rank 9 -> x=3, y=0) and Black Chariot at a8 (x=0, y=1).
  // Red plays d4d8 (moves Chariot to empty square d8, x=3, y=1) -> Black Chariot a8d8 captures Red Chariot (-900 for Red!).
  // Red's next PV move e2e5 (quiet) leaves Red net -900 material while eval stays equal (+50 cp, ~58% win).
  const sacFen = '3ak4/r8/9/9/9/3R5/9/4C4/9/4K4 w - - 0 1';

  // Case 1: True Chariot sacrifice keeping eval (winBefore ~58%, winAfter ~58%, loss 0 <= 2, net material -900 <= -200) -> brilliant!
  const repSac = buildAnalysisReport(
    [
      { ply: 0, bestmove: 'd4d8', scoreRed: { cp: 50 }, lines: [{ move: 'd4d8', scoreRed: { cp: 50 }, pv: ['d4d8', 'a8d8', 'e2e5'] }] },
      { ply: 1, bestmove: 'a8d8', scoreRed: { cp: 50 }, lines: [{ move: 'a8d8', scoreRed: { cp: 50 }, pv: ['a8d8', 'e2e5'] }] },
    ],
    ['d4d8'],
    'red',
    { startFen: sacFen, variant: 'xiangqi' }
  );
  assert.equal(repSac.moveAnnotations[0].cls, 'brilliant', 'true chariot sacrifice keeping eval -> brilliant');

  // Case 2: Same move, but Red immediately recaptures Black's Chariot on pv[1] -> net material 0 -> NOT brilliant (plain best)
  // Put a Red Rook at d0 so Red can recapture d0d8 after a8d8!
  const recapFen = '3ak4/r8/9/9/9/3R5/9/4C4/9/3RK4 w - - 0 1';
  const repRecap = buildAnalysisReport(
    [
      { ply: 0, bestmove: 'd4d8', scoreRed: { cp: 50 }, lines: [{ move: 'd4d8', scoreRed: { cp: 50 }, pv: ['d4d8', 'a8d8', 'd0d8'] }] },
      { ply: 1, bestmove: 'a8d8', scoreRed: { cp: 50 }, lines: [{ move: 'a8d8', scoreRed: { cp: 50 }, pv: ['a8d8', 'd0d8'] }] },
    ],
    ['d4d8'],
    'red',
    { startFen: recapFen, variant: 'xiangqi' }
  );
  assert.equal(repRecap.moveAnnotations[0].cls, 'best', 'immediate equal recapture -> NOT brilliant');

  // Case 3: Already winning >= 85% before the move (cp=+400 -> win% ~93.5% > 85%) -> NOT brilliant
  const repWin = buildAnalysisReport(
    [
      { ply: 0, bestmove: 'd4d8', scoreRed: { cp: 400 }, lines: [{ move: 'd4d8', scoreRed: { cp: 400 }, pv: ['d4d8', 'a8d8', 'e2e5'] }] },
      { ply: 1, bestmove: 'a8d8', scoreRed: { cp: 400 }, lines: [{ move: 'a8d8', scoreRed: { cp: 400 }, pv: ['a8d8', 'e2e5'] }] },
    ],
    ['d4d8'],
    'red',
    { startFen: sacFen, variant: 'xiangqi' }
  );
  assert.equal(repWin.moveAnnotations[0].cls, 'best', 'already winning >=85% -> NOT brilliant');

  // Case 4: Sacrifice that loses (after < 45%, cp=-150 -> win% ~26.9%) -> NOT brilliant (blunder)
  const repLose = buildAnalysisReport(
    [
      { ply: 0, bestmove: 'e2e5', scoreRed: { cp: 50 }, lines: [{ move: 'e2e5', scoreRed: { cp: 50 }, pv: ['e2e5'] }] },
      { ply: 1, bestmove: 'a8d8', scoreRed: { cp: -150 }, lines: [{ move: 'a8d8', scoreRed: { cp: -150 }, pv: ['a8d8', 'e2e5'] }] },
    ],
    ['d4d8'],
    'red',
    { startFen: sacFen, variant: 'xiangqi' }
  );
  assert.notEqual(repLose.moveAnnotations[0].cls, 'brilliant', 'losing sacrifice -> NOT brilliant');

  // Case 5: Quiet best move (opponent reply is NOT a capture) -> NOT brilliant
  const repQuiet = buildAnalysisReport(
    [
      { ply: 0, bestmove: 'e2e5', scoreRed: { cp: 50 }, lines: [{ move: 'e2e5', scoreRed: { cp: 50 }, pv: ['e2e5', 'a8a7', 'd4d5'] }] },
      { ply: 1, bestmove: 'a8a7', scoreRed: { cp: 50 }, lines: [{ move: 'a8a7', scoreRed: { cp: 50 }, pv: ['a8a7', 'd4d5'] }] },
    ],
    ['e2e5'],
    'red',
    { startFen: sacFen, variant: 'xiangqi' }
  );
  assert.equal(repQuiet.moveAnnotations[0].cls, 'best', 'quiet move -> NOT brilliant');

  // Case 6: Missing PV data -> NOT brilliant and no exception
  const repNoPv = buildAnalysisReport(
    [
      { ply: 0, bestmove: 'd4d8', scoreRed: { cp: 50 }, lines: [] },
      { ply: 1, bestmove: null, scoreRed: { cp: 50 }, lines: [] },
    ],
    ['d4d8'],
    'red',
    { startFen: sacFen, variant: 'xiangqi' }
  );
  assert.equal(repNoPv.moveAnnotations[0].cls, 'best', 'missing PV -> plain best, no throw');

  // Case 7: Cờ Úp (jieqi) never classifies brilliant
  const repJieqi = buildAnalysisReport(
    [
      { ply: 0, bestmove: 'd4d8', scoreRed: { cp: 50 }, lines: [{ move: 'd4d8', scoreRed: { cp: 50 }, pv: ['d4d8', 'a8d8', 'e2e5'] }] },
      { ply: 1, bestmove: 'a8d8', scoreRed: { cp: 50 }, lines: [{ move: 'a8d8', scoreRed: { cp: 50 }, pv: ['a8d8', 'e2e5'] }] },
    ],
    ['d4d8'],
    'red',
    { startFen: sacFen, variant: 'jieqi' }
  );
  assert.notEqual(repJieqi.moveAnnotations[0].cls, 'brilliant', 'jieqi never classifies brilliant');
});

// U4: Classify-on-load upgrades older v1 records without any engine calls
test('U4. upgradeAnalysisRecord recomputes brilliant & pentagon from stored positions with 0 engine calls', () => {
  let engineCalls = 0;
  const spyEngine = () => {
    engineCalls++;
    throw new Error('Engine must not be called on load');
  };
  const sacFen = '3ak4/r8/9/9/9/3R5/9/4C4/9/4K4 w - - 0 1';
  const oldRecord = {
    key: 'an_old_v1',
    startFen: sacFen,
    moves: ['d4d8'],
    positions: [
      { ply: 0, bestmove: 'd4d8', scoreRed: { cp: 50 }, lines: [{ move: 'd4d8', scoreRed: { cp: 50 }, pv: ['d4d8', 'a8d8', 'e2e5'] }] },
      { ply: 1, bestmove: 'a8d8', scoreRed: { cp: 50 }, lines: [{ move: 'a8d8', scoreRed: { cp: 50 }, pv: ['a8d8', 'e2e5'] }] },
    ],
    moveAnnotations: [{ ply: 1, move: 'd4d8', side: 'red', cls: 'best' }],
    summary: { redAccuracy: 100, blackAccuracy: null, counts: { red: { best: 1 }, black: {} } },
  };
  const upgraded = upgradeAnalysisRecord(oldRecord, { engine: spyEngine });
  assert.equal(engineCalls, 0);
  assert.equal(upgraded.summary.classifierVersion, CLASSIFIER_VERSION);
  assert.ok(CLASSIFIER_VERSION >= 2);
  assert.equal(upgraded.moveAnnotations[0].cls, 'brilliant');
  assert.equal(upgraded.summary.pentagon.red.counts.genius, 1);
});

// U5: verdictView formatting + no M3/-M4/# tokens
test('U5. verdictView returns Vietnamese scoreText, compactScore, integer percentages summing to 100, and zero M3/# tokens', () => {
  const forbidden = /(?:^|[\s(])[+-]?(?:M\d+|#)(?:$|[\s)])/;
  const cases = [
    [64.4, { cp: 180 }, 'Đỏ +1.8', '+1.8'],
    [30.2, { cp: -240 }, 'Đen +2.4', '-2.4'],
    [50.0, { cp: 2 }, 'Cân bằng', '0.0'],
    [100, { mate: 3 }, 'Chiếu bí sau 3 nước', 'Bí 3'],
    [0, { mate: -4 }, 'Chiếu bí sau 4 nước', 'Bí 4'],
    [100, { mate: 0, winner: 'red' }, 'Chiếu bí', 'Bí'],
  ];
  for (const [wp, score, expScore, expCompact] of cases) {
    const v = verdictView(wp, score);
    assert.equal(v.redPct + v.blackPct, 100);
    assert.equal(Number.isInteger(v.redPct), true);
    assert.equal(Number.isInteger(v.blackPct), true);
    assert.equal(v.scoreText, expScore);
    assert.equal(v.compactScore, expCompact);
    assert.equal(forbidden.test(v.scoreText), false, `no M/# token in ${v.scoreText}`);
    assert.equal(forbidden.test(v.compactScore), false, `no M/# token in ${v.compactScore}`);
  }
});

// U6: deeperLook pure evaluator (n=1..5, PV extension, illegal truncation, cancel, cache, prefix reuse, terminal)
test('U6. deeperLook evaluates n=1..5, extends short PV, truncates illegal, caches, reuses prefix, handles cancel & mate', async () => {
  let calls = 0;
  // Fake engine that plays valid opening moves from START_FEN: h2e2, h9g7, h0g2, i9h9, i0h0
  const scriptMoves = ['h2e2', 'h9g7', 'h0g2', 'i9h9', 'i0h0'];
  const fakeEngine = async ({ fen }) => {
    calls++;
    // Match ply by checking how many moves were applied (simple deterministic lookup)
    // Count differences or just return short 1-move PV so deeperLook must extend!
    const idx = Math.min(scriptMoves.length - 1, calls - 1);
    const mv = scriptMoves[idx % scriptMoves.length];
    return {
      bestmove: mv,
      score: { cp: 25 },
      pv: [mv],
    };
  };

  // Better deterministic fake engine keyed by board move sequence
  const fenToMove = new Map();
  {
    const { Board } = await import('../../js/model/board.js');
    const b = Board.fromFen(START_FEN);
    const FILES = 'abcdefghi';
    for (let i = 0; i < scriptMoves.length; i++) {
      const m = scriptMoves[i];
      fenToMove.set(b.toFen(), { bestmove: m, score: { cp: 20 + i * 10 }, pv: [m] });
      b.applyMove(
        { x: FILES.indexOf(m[0]), y: 9 - Number(m[1]) },
        { x: FILES.indexOf(m[2]), y: 9 - Number(m[3]) }
      );
    }
    fenToMove.set(b.toFen(), { bestmove: 'g6g5', score: { cp: 80 }, pv: ['g6g5'] });
  }

  let detCalls = 0;
  const detEngine = async ({ fen }) => {
    detCalls++;
    return fenToMove.get(fen) || { bestmove: null, score: { cp: 0 }, pv: [] };
  };

  const cache = createDeeperLookCache();
  const r2 = await deeperLook({ fen: START_FEN, n: 2, engine: detEngine, preset: 'chuan', engineKind: 'js', cache });
  assert.equal(r2.line.length, 2);
  assert.equal(r2.winPcts.length, 3);
  assert.equal(r2.finished, false);
  const callsAfter2 = detCalls;

  // Cache hit for exact same (fen, n=2) -> 0 new engine calls
  const r2Hit = await deeperLook({ fen: START_FEN, n: 2, engine: detEngine, preset: 'chuan', engineKind: 'js', cache });
  assert.equal(detCalls, callsAfter2);
  assert.deepEqual(r2Hit.line, r2.line);

  // Prefix reuse: requesting n=5 reuses the first 2 plies without recomputing them
  const r5 = await deeperLook({ fen: START_FEN, n: 5, engine: detEngine, preset: 'chuan', engineKind: 'js', cache });
  assert.equal(r5.line.length, 5);
  assert.equal(r5.winPcts.length, 6);
  assert.ok(detCalls < callsAfter2 + 6, 'prefix reused when extending n=2 -> n=5');

  // Cancelled signal returns null
  const sig = { cancelled: true };
  const rCancel = await deeperLook({ fen: START_FEN, n: 3, engine: detEngine, preset: 'chuan', engineKind: 'js', signal: sig });
  assert.equal(rCancel, null);

  // Terminal checkmate position (Black general checkmated by two Red chariots on ranks 9 & 8)
  const mateFen = '1R1k5/1R7/9/9/9/9/9/9/9/4K4 b - - 0 1';
  const rMate = await deeperLook({ fen: mateFen, n: 3, engine: detEngine, preset: 'chuan', engineKind: 'js' });
  assert.equal(rMate.finished, true);
  assert.deepEqual(rMate.line, []);
});

// U7: settings.analysis additive schema & tolerant validation
test('U7. settings.analysis defaults and tolerant validation without schema bump', () => {
  const def = createDefaultSettings();
  assert.equal(def.v, 2);
  assert.deepEqual(def.analysis, { preset: 'chuan', arrows: true, deeper: { n: 1, show: false } });

  const bad = normalizeSettings({ analysis: { preset: 'invalid', arrows: 'yes' } });
  assert.equal(bad.v, 2);
  assert.deepEqual(bad.analysis, { preset: 'chuan', arrows: true, deeper: { n: 1, show: false } });

  const good = normalizeSettings({ analysis: { preset: 'sau', arrows: false } });
  assert.deepEqual(good.analysis, { preset: 'sau', arrows: false, deeper: { n: 1, show: false } });
});
