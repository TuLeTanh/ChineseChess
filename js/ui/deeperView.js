/**
 * "Tính sâu hơn" sub-view for Analysis Panel v2 (C5).
 * Allows inspecting 1..5 plies ahead from the currently viewed position,
 * displaying win% trajectory, single muted move line in current notation,
 * numbered arrows 1..N on the board, and non-destructive 700ms/ply board playback.
 */
import { Board } from '../model/board.js';
import { XiangqiRules } from '../rules.js';
import {
  deeperLook,
  createDeeperLookCache,
  isFakeEngineEnabled,
  createFakeEngineAdapter,
} from '../analysis/deeperLook.js';
import { verdictView } from '../analysis/math.js';
import { formatLine } from './moveText.js';
import { leakTracker } from '../app/router.js';

const FILES = 'abcdefghi';
const rules = new XiangqiRules();

function parseIccs(str) {
  if (!str || str.length !== 4) return null;
  const fx = FILES.indexOf(str[0]);
  const fy = 9 - Number(str[1]);
  const tx = FILES.indexOf(str[2]);
  const ty = 9 - Number(str[3]);
  if (fx < 0 || tx < 0 || Number.isNaN(fy) || Number.isNaN(ty)) return null;
  return { from: { x: fx, y: fy }, to: { x: tx, y: ty } };
}

export class DeeperView {
  /**
   * @param {{
   *   hostEl: HTMLElement,
   *   ctx: any,
   *   isPikafishAvailable: () => boolean,
   *   getArrowsEnabled: () => boolean,
   *   getPreset: () => string,
   *   getNotation: () => 'traditional'|'coord',
   *   onBack: () => void,
   *   onSetArrows: (arrows: any[]) => void,
   *   onPreviewFen: (fen: string | null, arrows?: any[]) => void,
   * }} opts
   */
  constructor(opts) {
    this.hostEl = opts.hostEl;
    this.ctx = opts.ctx;
    this.isPikafishAvailable = opts.isPikafishAvailable || (() => false);
    this.getArrowsEnabled = opts.getArrowsEnabled || (() => true);
    this.getPreset = opts.getPreset || (() => 'chuan');
    this.getNotation = opts.getNotation || (() => 'traditional');
    this.getInitialN = opts.getInitialN || (() => 1);
    this.getStartEval = opts.getStartEval || (() => null);
    this.onChangeN = opts.onChangeN || (() => {});
    this.onResult = opts.onResult || (() => {});
    this.onBack = opts.onBack || (() => {});
    this.onSetArrows = opts.onSetArrows || (() => {});
    this.onPreviewFen = opts.onPreviewFen || (() => {});

    this.cache = opts.cache || createDeeperLookCache(120);
    this.visible = false;
    this.disposed = false;
    this.selectedN = 1;
    this.currentFen = null;
    this.lastResult = null;
    this._activeSignal = null;
    this._activeWorker = null;
    this._activeReqId = null;
    this._playTimer = null;
    this._playing = false;
    this._debounceTimer = null;

    this.el = document.createElement('div');
    this.el.className = 'an-deeper-view';
    this.el.dataset.testid = 'an-deeper-view';
    this.el.hidden = true;
    this.hostEl.appendChild(this.el);

    this._renderShell();
  }

  _renderShell() {
    this.el.innerHTML = `
      <div class="an-deeper-head">
        <button type="button" class="mini-seg-btn an-deeper-back" data-testid="an-deeper-back" title="Quay lại (Esc)">← Quay lại</button>
        <span class="an-title">Tính sâu hơn</span>
      </div>
      <div class="an-deeper-body">
        <div class="an-deeper-picker-block">
          <div class="an-deeper-q" id="deeper-q-lbl">Tính thêm bao nhiêu nước?</div>
          <div class="an-deeper-pills" role="radiogroup" aria-labelledby="deeper-q-lbl">
            ${[1, 2, 3, 4, 5]
              .map(
                (n) =>
                  `<button type="button" role="radio" class="an-deeper-pill${n === this.selectedN ? ' is-selected' : ''}" data-deeper-n="${n}" aria-checked="${n === this.selectedN}">${n}</button>`
              )
              .join('')}
          </div>
          <p class="an-deeper-hint">Mỗi nước là một lượt đi của một bên.</p>
        </div>

        <div class="an-deeper-loading" data-testid="an-deeper-loading" hidden>
          <span class="an-spinner" aria-hidden="true"></span>
          <span>Đang tính phương án…</span>
        </div>

        <div class="an-deeper-card" data-testid="an-deeper-result" hidden></div>
        <div class="an-deeper-error" data-testid="an-deeper-error" hidden></div>
      </div>
    `;

    this.backBtn = this.el.querySelector('[data-testid="an-deeper-back"]');
    this.pills = [...this.el.querySelectorAll('[data-deeper-n]')];
    this.loadingEl = this.el.querySelector('[data-testid="an-deeper-loading"]');
    this.resultEl = this.el.querySelector('[data-testid="an-deeper-result"]');
    this.errorEl = this.el.querySelector('[data-testid="an-deeper-error"]');

    this.backBtn.addEventListener('click', () => {
      this.close();
      this.onBack();
    });

    this.pills.forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        const n = Number(btn.dataset.deeperN) || 1;
        this.selectedN = n;
        this._syncPills();
        this.onChangeN(n);
        this.stopPlayback();
        if (this.currentFen) this._runForCurrent();
      });
    });
  }

  _syncPills(disabled = false) {
    this.pills.forEach((btn) => {
      const n = Number(btn.dataset.deeperN);
      const sel = n === this.selectedN;
      btn.classList.toggle('is-selected', sel);
      btn.setAttribute('aria-checked', String(sel));
      btn.disabled = disabled;
    });
  }

  open(fen) {
    this.visible = true;
    this.el.hidden = false;
    this.selectedN = Math.max(1, Math.min(5, Number(this.getInitialN()) || 1));
    this._syncPills(false);
    this.setPosition(fen, { immediate: true });
  }

  close() {
    if (!this.visible) return;
    this.visible = false;
    this.el.hidden = true;
    this.stopPlayback();
    this.cancelJob();
  }

  setPosition(fen, { immediate = false } = {}) {
    if (this.disposed) return;
    this.currentFen = fen;
    this.stopPlayback();
    this.cancelJob();
    if (!this.visible || !fen) return;
    if (immediate) {
      this._runForCurrent();
    } else {
      this._debounceTimer = window.setTimeout(() => {
        this._debounceTimer = null;
        if (this.visible && !this.disposed) this._runForCurrent();
      }, 250);
    }
  }

  refreshNotation() {
    if (this.visible && this.lastResult) {
      this._renderResult(this.lastResult);
    }
  }

  refreshArrows() {
    if (this.visible && this.lastResult && !this._playing) {
      this._applyBoardArrows(this.lastResult);
    }
  }

  cancelJob() {
    if (this._debounceTimer) {
      window.clearTimeout(this._debounceTimer);
      this._debounceTimer = null;
    }
    if (this._activeSignal) {
      this._activeSignal.cancelled = true;
      this._activeSignal = null;
    }
    if (this._activeWorker) {
      try {
        this._activeWorker.postMessage({ type: 'stop', id: -1 });
        this._activeWorker.terminate();
      } catch {}
      this._activeWorker = null;
      leakTracker.trackWorker(-1);
    }
    if (this._activeReqId && this.isPikafishAvailable() && typeof fetch === 'function') {
      const id = this._activeReqId;
      this._activeReqId = null;
      fetch('/api/engine/stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      }).catch(() => {});
    }
  }

  stopPlayback() {
    if (this._playTimer) {
      window.clearTimeout(this._playTimer);
      this._playTimer = null;
    }
    if (this._playing) {
      this._playing = false;
      this.onPreviewFen(null);
      const playBtn = this.resultEl?.querySelector('[data-testid="an-deeper-play"]');
      if (playBtn) playBtn.textContent = '▶ Xem trên bàn cờ';
      if (this.visible && this.lastResult) {
        this._applyBoardArrows(this.lastResult);
      }
    }
  }

  _makeEngineAdapter(signal) {
    if (isFakeEngineEnabled()) {
      return createFakeEngineAdapter();
    }
    const usePikafish = this.isPikafishAvailable() && typeof fetch === 'function';
    if (usePikafish) {
      return async ({ fen, movetimeMs }) => {
        if (signal.cancelled) return null;
        const reqId = `deep_${Date.now()}_${Math.floor(Math.random() * 1e5)}`;
        this._activeReqId = reqId;
        const res = await fetch('/api/engine/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: reqId, fen, movetime_ms: movetimeMs || 300, multipv: 1 }),
        });
        if (this._activeReqId === reqId) this._activeReqId = null;
        if (!res.ok) {
          const msg = res.status === 409 ? 'Động cơ đang bận ở tác vụ khác. Vui lòng thử lại.' : `HTTP ${res.status}`;
          throw new Error(msg);
        }
        const data = await res.json();
        return {
          bestmove: data.bestmove || data.lines?.[0]?.move || null,
          score: data.score || data.lines?.[0]?.score || { cp: 0 },
          wdl: data.wdl || data.lines?.[0]?.wdl || null,
          pv: data.pv || data.lines?.[0]?.pv || (data.bestmove ? [data.bestmove] : []),
        };
      };
    }

    // JS Worker adapter (reuses one worker per deeperLook run)
    return async ({ fen, depth }) => {
      if (signal.cancelled) return null;
      if (!this._activeWorker) {
        this._activeWorker = new Worker(new URL('../ai/worker.js', import.meta.url), { type: 'module' });
        leakTracker.trackWorker(1);
      }
      const w = this._activeWorker;
      const reqId = Math.floor(Math.random() * 1e6) + 1;
      return await new Promise((resolve, reject) => {
        const onMsg = (ev) => {
          const d = ev.data;
          if (!d || d.id !== reqId || d.type !== 'analyze_result') return;
          w.removeEventListener('message', onMsg);
          w.removeEventListener('error', onErr);
          const isMate0 = !d.move && typeof d.score === 'number' && d.score <= -29000;
          const score = isMate0
            ? { mate: 0 }
            : typeof d.score === 'number' && Math.abs(d.score) >= 29000
              ? { mate: d.score > 0 ? 1 : -1 }
              : { cp: d.score || 0 };
          const bestmove =
            typeof d.move === 'string'
              ? d.move
              : d.move && d.move.from
                ? `${FILES[d.move.from.x]}${9 - d.move.from.y}${FILES[d.move.to.x]}${9 - d.move.to.y}`
                : null;
          resolve({
            bestmove,
            score,
            wdl: null,
            pv: Array.isArray(d.pv) && d.pv.length > 0 ? d.pv : bestmove ? [bestmove] : [],
          });
        };
        const onErr = (err) => {
          w.removeEventListener('message', onMsg);
          w.removeEventListener('error', onErr);
          reject(err);
        };
        w.addEventListener('message', onMsg);
        w.addEventListener('error', onErr);
        w.postMessage({
          type: 'analyze_pos',
          id: reqId,
          fen,
          depth: depth || 4,
          timeBudgetMs: 650,
        });
      });
    };
  }

  async _runForCurrent() {
    this.cancelJob();
    const fen = this.currentFen;
    const n = this.selectedN;
    if (!fen) return;

    const signal = { cancelled: false };
    this._activeSignal = signal;
    this.errorEl.hidden = true;
    this.loadingEl.hidden = false;

    const engineKind = isFakeEngineEnabled() ? 'fake' : this.isPikafishAvailable() ? 'pikafish' : 'js';
    const engine = this._makeEngineAdapter(signal);
    const startEval = this.getStartEval();

    try {
      const res = await deeperLook({
        fen,
        n,
        engine,
        preset: this.getPreset(),
        engineKind,
        signal,
        cache: this.cache,
        startScoreRed: startEval?.scoreRed || null,
        startWdlRed: startEval?.wdlRed || null,
      });
      if (this._activeWorker) {
        try { this._activeWorker.terminate(); } catch {}
        this._activeWorker = null;
        leakTracker.trackWorker(-1);
      }
      if (signal.cancelled || this.disposed || !this.visible || !res) return;
      this.loadingEl.hidden = true;
      this.lastResult = res;
      this._renderResult(res);
      this._applyBoardArrows(res);
      this.onResult(res, fen);
    } catch (err) {
      if (this._activeWorker) {
        try { this._activeWorker.terminate(); } catch {}
        this._activeWorker = null;
        leakTracker.trackWorker(-1);
      }
      if (signal.cancelled || this.disposed || !this.visible) return;
      this.loadingEl.hidden = true;
      this.errorEl.hidden = false;
      this.errorEl.textContent = err?.message || 'Không thể tính phương án sâu hơn.';
    }
  }

  _applyBoardArrows(res) {
    if (!this.getArrowsEnabled() || !res || !Array.isArray(res.line) || res.line.length === 0) {
      this.onSetArrows([]);
      return;
    }
    const moverSide = /\s+b(\s|$)/.test(this.currentFen || '') ? 'black' : 'red';
    const arrows = [];
    for (let i = 0; i < res.line.length; i++) {
      const m = parseIccs(res.line[i]);
      if (!m) continue;
      const side = i % 2 === 0 ? moverSide : moverSide === 'red' ? 'black' : 'red';
      arrows.push({
        from: m.from,
        to: m.to,
        move: res.line[i],
        kind: i === 0 ? 'best' : 'pv',
        color: side === moverSide ? '#38BDF8' : '#94A3B8',
        opacity: Math.max(0.5, 0.92 - i * 0.08),
        badge: String(i + 1),
      });
    }
    this.onSetArrows(arrows);
  }

  _renderTrajectorySvg(winPcts, actualN) {
    const W = 260;
    const H = 64;
    const padX = 14;
    const padTop = 10;
    const padBot = 18;
    const plotH = H - padTop - padBot;
    const count = Math.max(2, winPcts.length);
    const minWp = Math.min(...winPcts);
    const maxWp = Math.max(...winPcts);
    // P2: Auto-zoom Y-range to [min-8, max+8] clamped to 0..100
    const yMin = Math.max(0, Math.floor(minWp - 8));
    const yMax = Math.min(100, Math.ceil(maxWp + 8));
    const span = Math.max(10, yMax - yMin);
    const mapY = (wp) => padTop + (1 - Math.max(0, Math.min(1, (wp - yMin) / span))) * plotH;

    const pts = winPcts.map((wp, i) => {
      const x = padX + (i / (count - 1)) * (W - padX * 2);
      const y = mapY(wp);
      return { x, y, wp: Math.round(wp) };
    });
    const poly = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const dots = pts
      .map(
        (p, i) =>
          `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${i === pts.length - 1 ? 4 : 3}" fill="${i === pts.length - 1 ? 'var(--accent-gold, #D9A441)' : 'var(--an-red-bar, #E05A4F)'}"/>`
      )
      .join('');
    const first = pts[0];
    const last = pts[pts.length - 1];
    const midLineHtml =
      yMin <= 50 && yMax >= 50
        ? `<line x1="${padX}" y1="${mapY(50).toFixed(1)}" x2="${W - padX}" y2="${mapY(50).toFixed(1)}" stroke="rgba(255,255,255,0.24)" stroke-dasharray="3 3" stroke-width="1"/>`
        : '';
    return `
      <svg class="an-deeper-traj" viewBox="0 0 ${W} ${H}" data-y-range="${yMin}..${yMax}" aria-label="Quỹ đạo tỉ lệ thắng qua ${actualN} nước">
        ${midLineHtml}
        <polyline points="${poly}" fill="none" stroke="var(--accent-gold, #D9A441)" stroke-width="2" stroke-linejoin="round"/>
        ${dots}
        <text x="${padX}" y="${H - 2}" text-anchor="start" fill="var(--text-muted, #9C8A74)" font-size="11">Hiện tại ${first.wp} %</text>
        <text x="${W - padX}" y="${H - 2}" text-anchor="end" fill="var(--text-primary, #EADBC4)" font-size="11" font-weight="600">${last.wp} %</text>
      </svg>
    `;
  }

  _renderResult(res) {
    this.resultEl.hidden = false;
    this.resultEl.dataset.n = String(res.n);

    if (res.finished && res.line.length === 0) {
      this._syncPills(true);
      this.resultEl.innerHTML = `<p class="an-deeper-ended">Thế cờ đã kết thúc</p>`;
      return;
    }

    this._syncPills(false);
    const actualN = res.line.length;
    const endWp = res.winPcts[res.winPcts.length - 1] ?? 50;
    const endScore = res.scores[res.scores.length - 1] || { cp: 0 };
    const vv = verdictView(endWp, endScore);

    const notation = this.getNotation();
    const moveTexts =
      notation === 'coord'
        ? res.line
        : formatLine(this.currentFen, res.line, { variant: 'xiangqi', style: 'short' });
    const lineJoined = moveTexts.join(' › ');

    // P1: Show "Sau N nước" ONCE (no duplication)
    this.resultEl.innerHTML = `
      <div class="an-deeper-res-head">
        <span class="an-deeper-summary-txt">Sau ${actualN} nước: Đỏ ưu ${vv.redPct} % · Đen ưu ${vv.blackPct} %</span>
        <span class="an-deeper-res-score">${vv.scoreText}</span>
      </div>
      <div class="an-winprob-bar" role="img" aria-label="Đỏ ${vv.redPct}%, Đen ${vv.blackPct}%">
        <div class="an-winprob-red" style="width:${vv.redPct}%"></div>
      </div>
      ${this._renderTrajectorySvg(res.winPcts, actualN)}
      <div class="an-deeper-line" data-testid="an-deeper-line" title="${lineJoined}">${lineJoined}</div>
      <button type="button" class="pill-btn pill-btn-gold an-deeper-play" data-testid="an-deeper-play">
        ${this._playing ? '■ Dừng' : '▶ Xem trên bàn cờ'}
      </button>
    `;

    const playBtn = this.resultEl.querySelector('[data-testid="an-deeper-play"]');
    if (playBtn) {
      playBtn.addEventListener('click', () => {
        if (this._playing) this.stopPlayback();
        else this._startPlayback(res);
      });
    }
  }

  _startPlayback(res) {
    if (!res || !res.line || res.line.length === 0 || !this.currentFen) return;
    this.stopPlayback();
    let board;
    try {
      board = Board.fromFen(this.currentFen);
    } catch {
      return;
    }

    const frames = [];
    const moverSide = board.sideToMove;
    for (let i = 0; i < res.line.length; i++) {
      const m = parseIccs(res.line[i]);
      if (!m) break;
      const side = board.sideToMove;
      const legal = rules.legalMoves(board, m.from);
      if (!legal.some((sq) => sq.x === m.to.x && sq.y === m.to.y)) break;
      board.applyMove(m.from, m.to);
      frames.push({
        fen: board.toFen(),
        arrow: {
          from: m.from,
          to: m.to,
          move: res.line[i],
          kind: i === 0 ? 'best' : 'pv',
          color: side === moverSide ? '#38BDF8' : '#94A3B8',
          opacity: 0.92,
          badge: String(i + 1),
        },
      });
    }
    if (frames.length === 0) return;

    this._playing = true;
    const playBtn = this.resultEl?.querySelector('[data-testid="an-deeper-play"]');
    if (playBtn) playBtn.textContent = '■ Dừng';

    let idx = 0;
    const step = () => {
      if (!this._playing || this.disposed) return;
      const f = frames[idx];
      const arrowsUpTo = frames.slice(0, idx + 1).map((x) => x.arrow);
      this.onPreviewFen(f.fen, arrowsUpTo);
      idx++;
      if (idx < frames.length) {
        this._playTimer = window.setTimeout(step, 700);
      } else {
        this._playTimer = window.setTimeout(() => {
          this.stopPlayback();
        }, 900);
      }
    };
    step();
  }

  dispose() {
    this.disposed = true;
    this.stopPlayback();
    this.cancelJob();
    if (this.el && this.el.parentNode) this.el.parentNode.removeChild(this.el);
  }
}
