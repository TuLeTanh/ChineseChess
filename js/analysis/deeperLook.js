/**
 * Pure Deeper-Look Evaluator (U6, zero DOM, works in Node & Browser).
 * Computes a validated continuation of N plies (1..5) from any Xiangqi FEN,
 * extending short engine PVs by searching the frontier position, caching
 * results by (fen, n, preset, engineKind) and reusing already-computed prefixes.
 */
import { Board } from '../model/board.js';
import { XiangqiRules } from '../rules.js';
import { normalizeToRed, wdlToRed, winPercent } from './math.js';

const FILES = 'abcdefghi';
const rules = new XiangqiRules();

function parseIccs(str) {
  if (!str || typeof str !== 'string' || str.length !== 4) return null;
  const fx = FILES.indexOf(str[0]);
  const fy = 9 - Number(str[1]);
  const tx = FILES.indexOf(str[2]);
  const ty = 9 - Number(str[3]);
  if (fx < 0 || tx < 0 || Number.isNaN(fy) || Number.isNaN(ty)) return null;
  return { from: { x: fx, y: fy }, to: { x: tx, y: ty } };
}

function hasAnyLegalMove(board) {
  const side = board.sideToMove;
  for (let y = 0; y < 10; y++) {
    for (let x = 0; x < 9; x++) {
      const p = board.at({ x, y });
      if (p && p.side === side && rules.legalMoves(board, { x, y }).length > 0) {
        return true;
      }
    }
  }
  return false;
}

function tryApplyLegal(board, iccs) {
  const m = parseIccs(iccs);
  if (!m) return false;
  const p = board.at(m.from);
  if (!p || p.side !== board.sideToMove) return false;
  const legal = rules.legalMoves(board, m.from);
  if (!legal.some((sq) => sq.x === m.to.x && sq.y === m.to.y)) return false;
  board.applyMove(m.from, m.to);
  return true;
}

export function createDeeperLookCache(maxEntries = 120) {
  const map = new Map();
  return {
    get(key) {
      if (!map.has(key)) return null;
      const v = map.get(key);
      map.delete(key);
      map.set(key, v);
      return v;
    },
    set(key, value) {
      if (map.has(key)) map.delete(key);
      map.set(key, value);
      if (map.size > maxEntries) {
        const firstKey = map.keys().next().value;
        map.delete(firstKey);
      }
    },
    findLongestPrefix(baseKey, maxN) {
      for (let k = maxN; k >= 1; k--) {
        const hit = map.get(`${baseKey}|${k}`);
        if (hit) return hit;
      }
      return null;
    },
    clear() {
      map.clear();
    },
  };
}

/**
 * Evaluate a continuation of `n` plies (1..5) from `fen`.
 * @param {{
 *   fen: string,
 *   n: number,
 *   engine: (req: { fen: string, sideToMove: 'red'|'black', movetimeMs: number, depth: number, signal?: { cancelled: boolean } }) => Promise<{ bestmove?: string|null, score?: { cp?: number, mate?: number }, wdl?: number[]|null, pv?: string[] } | null>,
 *   preset?: 'nhanh' | 'chuan' | 'sau' | 'fast' | 'standard' | 'deep',
 *   engineKind?: 'pikafish' | 'js',
 *   signal?: { cancelled: boolean } | null,
 *   cache?: ReturnType<typeof createDeeperLookCache> | null,
 * }} opts
 */
export async function deeperLook(opts) {
  const {
    fen,
    n: rawN = 1,
    engine,
    preset = 'chuan',
    engineKind = 'js',
    signal = null,
    cache = null,
  } = opts || {};

  if (signal?.cancelled) return null;
  const n = Math.max(1, Math.min(5, Math.floor(Number(rawN) || 1)));
  const cleanFen = String(fen || '').trim();
  const baseKey = `${cleanFen}|${preset}|${engineKind}`;
  const exactKey = `${baseKey}|${n}`;

  if (cache) {
    const exactHit = cache.get(exactKey);
    if (exactHit) return { ...exactHit, cached: true };
  }

  let board;
  try {
    board = Board.fromFen(cleanFen);
  } catch {
    return { line: [], winPcts: [50], scores: [{ cp: 0 }], finished: true, engineKind, n };
  }

  if (!hasAnyLegalMove(board)) {
    const scoreRed = { mate: 0, winner: board.sideToMove === 'red' ? 'black' : 'red' };
    const wp = winPercent(scoreRed, null);
    const res = { line: [], winPcts: [wp], scores: [scoreRed], finished: true, engineKind, n };
    if (cache) cache.set(exactKey, res);
    return res;
  }

  const line = [];
  const scores = [];
  const winPcts = [];
  let finished = false;
  let pendingPv = [];

  // Reuse already-computed prefix if available
  const prefix = cache ? cache.findLongestPrefix(baseKey, n - 1) : null;
  if (prefix && Array.isArray(prefix.line) && prefix.line.length > 0 && prefix.scores.length === prefix.line.length + 1) {
    for (let i = 0; i < prefix.line.length; i++) {
      if (!tryApplyLegal(board, prefix.line[i])) break;
      line.push(prefix.line[i]);
    }
    for (let i = 0; i <= line.length; i++) {
      scores.push(prefix.scores[i]);
      winPcts.push(prefix.winPcts[i]);
    }
    if (prefix.finished) {
      const res = { line, winPcts, scores, finished: true, engineKind, n };
      cache.set(exactKey, res);
      return res;
    }
  } else {
    // Evaluate starting position (index 0)
    if (signal?.cancelled) return null;
    const r0 = await engine({
      fen: board.toFen(),
      sideToMove: board.sideToMove,
      movetimeMs: 300,
      depth: 4,
      signal,
    });
    if (signal?.cancelled) return null;
    const s0 = normalizeToRed(r0?.score || { cp: 0 }, board.sideToMove);
    const w0 = wdlToRed(r0?.wdl, board.sideToMove);
    scores.push(s0);
    winPcts.push(winPercent(s0, w0));
    pendingPv = Array.isArray(r0?.pv) && r0.pv.length > 0 ? [...r0.pv] : r0?.bestmove ? [r0.bestmove] : [];
  }

  // Step through up to N plies, extending when PV runs short
  while (line.length < n) {
    if (signal?.cancelled) return null;
    if (!hasAnyLegalMove(board)) {
      finished = true;
      break;
    }

    let nextMove = pendingPv.shift() || null;
    if (!nextMove) {
      const rStep = await engine({
        fen: board.toFen(),
        sideToMove: board.sideToMove,
        movetimeMs: 300,
        depth: 4,
        signal,
      });
      if (signal?.cancelled) return null;
      const pv = Array.isArray(rStep?.pv) && rStep.pv.length > 0 ? [...rStep.pv] : rStep?.bestmove ? [rStep.bestmove] : [];
      nextMove = pv.shift() || null;
      pendingPv = pv;
    }

    if (!nextMove || !tryApplyLegal(board, nextMove)) {
      // Truncate immediately at first illegal / missing move
      break;
    }
    line.push(nextMove);

    // Evaluate resulting position for exact trajectory point k
    if (!hasAnyLegalMove(board)) {
      const sMate = { mate: 0, winner: board.sideToMove === 'red' ? 'black' : 'red' };
      scores.push(sMate);
      winPcts.push(winPercent(sMate, null));
      finished = true;
      break;
    }

    if (signal?.cancelled) return null;
    const rk = await engine({
      fen: board.toFen(),
      sideToMove: board.sideToMove,
      movetimeMs: 300,
      depth: 4,
      signal,
    });
    if (signal?.cancelled) return null;
    const sk = normalizeToRed(rk?.score || { cp: 0 }, board.sideToMove);
    const wk = wdlToRed(rk?.wdl, board.sideToMove);
    scores.push(sk);
    winPcts.push(winPercent(sk, wk));

    // Refresh pending PV from the frontier search so subsequent steps are accurate
    if (Array.isArray(rk?.pv) && rk.pv.length > 0) {
      pendingPv = [...rk.pv];
    } else if (rk?.bestmove) {
      pendingPv = [rk.bestmove];
    }

    // Store intermediate prefix into cache for instant N switching
    if (cache && line.length < n) {
      cache.set(`${baseKey}|${line.length}`, {
        line: [...line],
        winPcts: [...winPcts],
        scores: [...scores],
        finished: false,
        engineKind,
        n: line.length,
      });
    }
  }

  const res = { line, winPcts, scores, finished, engineKind, n };
  if (cache) cache.set(exactKey, res);
  return res;
}
