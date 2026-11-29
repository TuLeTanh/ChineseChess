/**
 * Analysis Panel v2 (Compact, No-Scroll, Pentagon Radar Chart, Deeper-Look View, "Thiên tài" class).
 * Strictly enforces A1..A14 layout & accessibility contracts.
 */
import {
  CLASSIFIER_VERSION,
  winPercent,
  verdictView,
  pentagonData,
  normalizeToRed,
  wdlToRed,
  classifyMove,
  analysisKey,
  gameFingerprint,
  isMistakeClass,
  selectAnalysisPositionData,
  upgradeAnalysisRecord,
} from '../analysis/math.js';
import {
  ANALYSIS_PRESETS,
  probeAnalysisEngine,
  runGameAnalysis,
} from '../analysis/analyzer.js';
import {
  deeperLook,
  createDeeperLookCache,
  isFakeEngineEnabled,
  createFakeEngineAdapter,
} from '../analysis/deeperLook.js';
import { createLiveAnalysisScheduler } from '../app/panelPolicy.js';
import { formatMoveWithParen } from './moveText.js';
import { RadarChart } from './radarChart.js';
import { DeeperView } from './deeperView.js';
import { leakTracker } from '../app/router.js';

const FILES = 'abcdefghi';

const SETTING_TO_PRESET = { nhanh: 'fast', chuan: 'standard', sau: 'deep' };
const PRESET_TO_SETTING = { fast: 'nhanh', standard: 'chuan', deep: 'sau' };

function parseIccs(str) {
  if (!str || str.length !== 4) return null;
  const fx = FILES.indexOf(str[0]);
  const fy = 9 - Number(str[1]);
  const tx = FILES.indexOf(str[2]);
  const ty = 9 - Number(str[3]);
  if (fx < 0 || tx < 0 || Number.isNaN(fy) || Number.isNaN(ty)) return null;
  return { from: { x: fx, y: fy }, to: { x: tx, y: ty } };
}

export class AnalysisPanel {
  constructor(opts) {
    this.ctx = opts.ctx;
    this.hostEl = opts.hostEl;
    this.evalBar = opts.evalBar;
    this.boardView = opts.boardView;
    this.sidePanel = opts.sidePanel;
    this.startFen = opts.startFen;
    this.moves = opts.moves || [];
    this.variant = opts.variant || 'xiangqi';
    this.notation = opts.notation || opts.ctx?.settingsStore?.get?.()?.notation || 'traditional';
    this.isUnfinished = Boolean(opts.isUnfinished);
    this.isLiveLocal = Boolean(opts.isLiveLocal);
    this.getBoardState = opts.getBoardState || null;
    this.onSelectPly = opts.onSelectPly || (() => { });
    this.onTryMove = opts.onTryMove || null;
    this.onPreviewFen = opts.onPreviewFen || null;
    this.onClose = opts.onClose || null;
    this.onResultChange = opts.onResultChange || null;
    this.onOpenExport = opts.onOpenExport || null;

    this.gameKey = gameFingerprint(this.startFen, this.moves);
    this.key = analysisKey(this.startFen, this.moves);
    this.lastRunOpts = { preset: this._defaultRunPreset() };
    this.result = null;
    this.livePosData = null;
    this.prevLivePosData = null;
    this.running = null;
    this.active = false;
    this.viewPly = this.moves.length;
    this.focusedMistakePly = null;
    this.previewActive = false;
    this.disposed = false;
    this._scrubbing = false;
    this._engineBadgeText = 'Nội bộ (yếu hơn)';
    this._pikafishAvailable = false;
    this._deeperCache = createDeeperLookCache(120);
    this._deeperPersistent = null; // { fen, n, arrows }
    this._deeperDebounceTimer = null;
    this._deeperJobSignal = null;
    this._deeperJobWorker = null;
    this._deeperLoading = false;
    this._deeperWaiting = false;

    this._liveScheduler = createLiveAnalysisScheduler({
      debounceMs: 250,
      runSearch: ({ fen, ply, sideToMove }) => this._runSinglePositionSearch(fen, ply, sideToMove),
      onStart: () => { },
      onResult: (posRes) => {
        if (!posRes || this.disposed) return;
        if (this.livePosData && this.livePosData.ply === posRes.ply - 1) {
          this.prevLivePosData = this.livePosData;
        }
        this.livePosData = posRes;
        this._syncLiveUi();
      },
      onError: (err) => {
        if (this.disposed) return;
        this._showError(err?.message || 'Không thể phân tích thế cờ.', false);
      },
    });

    this._onDocKeyDown = (ev) => {
      if (!this.active || this.disposed) return;
      if (this.ctx.modalRoot && !this.ctx.modalRoot.hidden) return;
      if (ev.key === 'Escape') {
        if (this.deeperView?.visible) {
          ev.preventDefault();
          ev.stopPropagation();
          this.deeperView.close();
          this._onDeeperBack();
          return;
        }
        if (this.previewActive) {
          ev.preventDefault();
          ev.stopPropagation();
          this.clearPreview();
          return;
        }
      }
      if (ev.key === '[' || ev.key === ']') {
        if (document.activeElement && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
        if (this.result && !this.deeperView?.visible) {
          ev.preventDefault();
          this._jumpMistake(ev.key === ']' ? 1 : -1);
        }
      }
    };
    window.addEventListener('keydown', this._onDocKeyDown, true);

    this._unsubSettings = this.ctx.settingsStore
      ? this.ctx.settingsStore.subscribe((st) => {
        if (this.disposed) return;
        this.setNotation(st.notation);
        this._renderArrows(this.viewPly);
        if (this.deeperView) {
          this.deeperView.refreshArrows();
          this.deeperView.refreshNotation();
        }
      })
      : null;

    this._renderSkeleton();
    probeAnalysisEngine().then((info) => {
      if (this.disposed) return;
      this._pikafishAvailable = Boolean(info.available);
      this._engineBadgeText = info.available ? 'Pikafish' : 'Nội bộ (yếu hơn)';
      if (this.engineBadgeEl) this.engineBadgeEl.textContent = this._engineBadgeText;
    });
  }

  _getAnalysisSettings() {
    const s = this.ctx.settingsStore?.get?.()?.analysis;
    return {
      preset: s?.preset || 'chuan',
      arrows: s?.arrows !== false,
      deeper: {
        n: Math.max(1, Math.min(5, Number(s?.deeper?.n) || 1)),
        show: Boolean(s?.deeper?.show),
      },
    };
  }

  _updateDeeperSettings(patch) {
    if (!this.ctx.settingsStore) return;
    this.ctx.settingsStore.update((st) => {
      if (!st.analysis) st.analysis = { preset: 'chuan', arrows: true, deeper: { n: 1, show: false } };
      if (!st.analysis.deeper) st.analysis.deeper = { n: 1, show: false };
      if (typeof patch.n === 'number') st.analysis.deeper.n = Math.max(1, Math.min(5, Math.round(patch.n)));
      if (typeof patch.show === 'boolean') st.analysis.deeper.show = patch.show;
    });
  }

  _defaultRunPreset() {
    const settingPreset = this._getAnalysisSettings().preset;
    const isCoarse =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(pointer: coarse)').matches);
    if (isCoarse && !this._pikafishAvailable && settingPreset === 'chuan') {
      return 'fast';
    }
    return SETTING_TO_PRESET[settingPreset] || 'standard';
  }

  _renderSkeleton() {
    this.hostEl.innerHTML = '';
    this.root = document.createElement('section');
    this.root.className = 'analysis-panel';
    this.root.dataset.testid = 'analysis-panel';
    this.root.innerHTML = `
      <div class="an-peek-bar" data-testid="an-peek-bar">
        <span class="an-peek-verdict" data-testid="an-peek-verdict">Cân bằng</span>
        <span class="an-peek-qual" data-testid="an-peek-qual"></span>
      </div>

      <div class="an-sticky-header" data-testid="an-header">
        <button type="button" class="mini-seg-btn an-back-btn" data-testid="an-back-btn" title="Về bảng ván cờ (Esc)">← Về ván</button>
        <div class="an-title-group">
          <span class="an-title">Phân tích</span>
          <span class="an-engine-badge" data-testid="an-engine-badge">${this._engineBadgeText}</span>
        </div>
        <div class="an-menu-wrap">
          <button type="button" class="mini-seg-btn an-more-btn" data-an="more" aria-haspopup="menu" aria-expanded="false" aria-label="Tùy chọn phân tích" title="Tùy chọn phân tích">⋯</button>
          <div class="an-more-menu" role="menu" hidden>
            <button type="button" class="p-menu-item" role="menuitem" data-an-act="settings">Cài đặt phân tích…</button>
            <button type="button" class="p-menu-item" role="menuitem" data-an-act="export-include">Kèm phân tích khi xuất</button>
          </div>
        </div>
      </div>

      <div class="an-scroll-body no-scrollbar">
        <div class="an-stepper" data-testid="an-review-nav">
          <button type="button" class="rev-btn" data-an-step="start" title="Thế ban đầu (Home)" aria-label="Thế ban đầu">⏮</button>
          <button type="button" class="rev-btn" data-an-step="prev" title="Nước trước (←)" aria-label="Nước trước">◀</button>
          <span class="an-step-counter" data-testid="an-step-counter">0 / 0</span>
          <button type="button" class="rev-btn" data-an-step="next" title="Nước sau (→)" aria-label="Nước sau">▶</button>
          <button type="button" class="rev-btn" data-an-step="end" title="Nước cuối (End)" aria-label="Nước cuối">⏭</button>
        </div>

        <div class="an-progress-wrap" data-testid="an-progress-card" hidden>
          <div class="an-progress-top">
            <span class="an-progress-label">Đang phân tích…</span>
            <button type="button" class="mini-seg-btn an-btn-stop" data-an="stop">Hủy</button>
          </div>
          <div class="an-progress-bar"><div class="an-progress-fill"></div></div>
        </div>

        <div class="an-error-card" data-testid="an-error-card" hidden></div>

        <div class="an-empty-card" data-testid="an-empty-card" hidden>
          <p class="an-empty-title">Ván này chưa được phân tích</p>
          <div class="an-empty-actions">
            <button type="button" class="pill-btn pill-btn-gold an-empty-run" data-testid="an-empty-run">Phân tích ván</button>
            <button type="button" class="mini-seg-btn an-empty-opts" data-testid="an-empty-opts">Đổi mức…</button>
          </div>
        </div>

        <div class="an-main-grid" data-testid="an-main-grid">
          <!-- Column 1 (left on landscape): Top Card (Verdict + Quality + Deeper button) -->
          <div class="an-card an-top-card" data-testid="an-top-card">
            <div class="an-verdict" data-testid="an-verdict" aria-live="polite"></div>
            <div class="an-hairline"></div>
            <div class="an-quality" data-testid="an-quality" aria-live="polite"></div>
            <div class="an-hairline"></div>
            <button type="button" class="an-deeper-trigger" data-testid="an-deeper-btn">
              <span class="an-deeper-btn-lbl">Tính sâu hơn</span>
              <span class="an-deeper-chev" aria-hidden="true">›</span>
            </button>
            <div class="an-deeper-chip" data-testid="deeper-chip" hidden>
              <span class="an-deeper-chip-txt"></span>
              <button type="button" class="an-deeper-chip-close" data-testid="deeper-chip-close" aria-label="Tắt mũi tên tính sâu" title="Tắt mũi tên tính sâu">✕</button>
            </div>
          </div>

          <!-- Column 2 (right on landscape): Chart Card (Graph + Pentagon + Legend) -->
          <div class="an-card an-chart-card" data-testid="an-chart-card">
            <div class="an-graph-wrap" data-testid="an-graph">
              <svg class="an-graph-svg" viewBox="0 0 300 48" preserveAspectRatio="none" role="slider" tabindex="0" aria-label="Biểu đồ đánh giá (dùng phím mũi tên hoặc [ và ] để nhảy sai lầm)"></svg>
            </div>
            <div class="an-pentagon-host"></div>
            <div class="an-legend" data-testid="an-legend"></div>
          </div>
        </div>
      </div>

      <div class="an-deeper-host"></div>
    `;
    this.hostEl.appendChild(this.root);

    this.backBtn = this.root.querySelector('[data-testid="an-back-btn"]');
    this.engineBadgeEl = this.root.querySelector('[data-testid="an-engine-badge"]');
    this.moreBtn = this.root.querySelector('[data-an="more"]');
    this.moreMenu = this.root.querySelector('.an-more-menu');
    this.scrollBody = this.root.querySelector('.an-scroll-body');
    this.stepperEl = this.root.querySelector('[data-testid="an-review-nav"]');
    this.stepCounterEl = this.root.querySelector('[data-testid="an-step-counter"]');
    this.progressWrap = this.root.querySelector('[data-testid="an-progress-card"]');
    this.progressLabel = this.root.querySelector('.an-progress-label');
    this.progressFill = this.root.querySelector('.an-progress-fill');
    this.errorCard = this.root.querySelector('[data-testid="an-error-card"]');
    this.emptyCard = this.root.querySelector('[data-testid="an-empty-card"]');
    this.mainGrid = this.root.querySelector('[data-testid="an-main-grid"]');
    this.topCard = this.root.querySelector('[data-testid="an-top-card"]');
    this.verdictEl = this.root.querySelector('[data-testid="an-verdict"]');
    this.qualityEl = this.root.querySelector('[data-testid="an-quality"]');
    this.deeperBtn = this.root.querySelector('[data-testid="an-deeper-btn"]');
    this.deeperBtnLbl = this.root.querySelector('.an-deeper-btn-lbl');
    this.deeperChip = this.root.querySelector('[data-testid="deeper-chip"]');
    this.deeperChipTxt = this.root.querySelector('.an-deeper-chip-txt');
    this.deeperChipClose = this.root.querySelector('[data-testid="deeper-chip-close"]');
    this.peekVerdictEl = this.root.querySelector('[data-testid="an-peek-verdict"]');
    this.peekQualEl = this.root.querySelector('[data-testid="an-peek-qual"]');
    this.chartCard = this.root.querySelector('[data-testid="an-chart-card"]');
    this.graphWrap = this.root.querySelector('[data-testid="an-graph"]');
    this.graphSvg = this.root.querySelector('.an-graph-svg');
    this.pentagonHost = this.root.querySelector('.an-pentagon-host');
    this.legendEl = this.root.querySelector('[data-testid="an-legend"]');
    this.deeperHost = this.root.querySelector('.an-deeper-host');

    this.radarChart = new RadarChart({ container: this.pentagonHost });
    this.deeperView = new DeeperView({
      hostEl: this.deeperHost,
      ctx: this.ctx,
      cache: this._deeperCache,
      isPikafishAvailable: () => this._pikafishAvailable,
      getArrowsEnabled: () => this._getAnalysisSettings().arrows,
      getPreset: () => this._getAnalysisSettings().preset,
      getNotation: () => this.notation,
      getInitialN: () => this._getAnalysisSettings().deeper.n,
      getStartEval: () => {
        const p = this._activePosForPly(this.viewPly);
        return p ? { scoreRed: p.scoreRed, wdlRed: p.wdlRed } : null;
      },
      onChangeN: (n) => {
        this._updateDeeperSettings({ n, show: true });
        this._syncDeeperChipUi();
      },
      onResult: (res, fen) => {
        this._deeperPersistent = {
          fen,
          n: res.n,
          arrows: this._buildNumberedArrows(fen, res.line),
        };
        this._updateDeeperSettings({ n: res.n, show: true });
        this._syncDeeperChipUi();
      },
      onBack: () => this._onDeeperBack(),
      onSetArrows: (arrows) => {
        if (this.boardView && typeof this.boardView.setAnalysisArrows === 'function') {
          this.boardView.setAnalysisArrows(arrows);
        }
      },
      onPreviewFen: (fen, arrows) => {
        this.previewActive = Boolean(fen);
        if (this.onPreviewFen) this.onPreviewFen(fen, arrows);
      },
    });

    this.deeperChipClose.addEventListener('click', () => {
      this._cancelPersistentDeeper();
      this._deeperPersistent = null;
      this._updateDeeperSettings({ show: false });
      this._syncDeeperChipUi();
      this._renderArrows(this.viewPly);
    });

    this.backBtn.addEventListener('click', () => {
      this.deeperView.close();
      this.clearPreview();
      if (this.onClose) this.onClose();
    });

    this.moreBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const open = this.moreMenu.hidden;
      this.moreMenu.hidden = !open;
      this.moreBtn.setAttribute('aria-expanded', String(open));
    });
    this.moreMenu.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-an-act]');
      if (!b) return;
      const act = b.dataset.anAct;
      this.moreMenu.hidden = true;
      this.moreBtn.setAttribute('aria-expanded', 'false');
      if (act === 'settings') this.openSetupModal();
      else if (act === 'export-include') {
        if (this.onOpenExport) this.onOpenExport({ includeAnalysis: true });
        else {
          const saveBtn = document.querySelector('[data-testid="top-save-btn"]');
          if (saveBtn) saveBtn.click();
        }
      }
    });

    if (this.variant === 'jieqi') {
      this.mainGrid.hidden = true;
      this._showError('Cờ Úp chưa hỗ trợ phân tích.', false);
      return;
    }
    if (this.isUnfinished && !this.isLiveLocal) {
      this.mainGrid.hidden = true;
      this._showError('Ván chưa kết thúc — phân tích chỉ khả dụng sau khi kết thúc ván.', false);
      return;
    }

    this.root.querySelector('[data-an="stop"]').addEventListener('click', () => this.stop());
    this.root.querySelector('[data-testid="an-empty-run"]').addEventListener('click', () => {
      const preset = this._defaultRunPreset();
      if (this.moves.length > 150) {
        this.openSetupModal();
      } else {
        this.start({ preset });
      }
    });
    this.root.querySelector('[data-testid="an-empty-opts"]').addEventListener('click', () => this.openSetupModal());

    this.deeperBtn.addEventListener('click', () => {
      const fen = this._currentFenForPly(this.viewPly);
      this._updateDeeperSettings({ show: true });
      this._syncDeeperChipUi();
      this.scrollBody.hidden = true;
      this.root.querySelector('[data-testid="an-header"]').hidden = true;
      this.deeperView.open(fen);
    });

    this.stepperEl.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-an-step]');
      if (!b || b.disabled) return;
      const act = b.dataset.anStep;
      if (act === 'start') this.onSelectPly(0);
      else if (act === 'prev') this.onSelectPly(Math.max(0, this.viewPly - 1));
      else if (act === 'next') this.onSelectPly(Math.min(this.moves.length, this.viewPly + 1));
      else if (act === 'end') this.onSelectPly(this.moves.length);
    });

    this._bindGraphScrub();
  }

  _onDeeperBack() {
    this.scrollBody.hidden = false;
    this.root.querySelector('[data-testid="an-header"]').hidden = false;
    this._syncDeeperChipUi();
    this._renderArrows(this.viewPly);
    if (this.deeperBtn && typeof this.deeperBtn.focus === 'function') {
      try { this.deeperBtn.focus({ preventScroll: true }); } catch { }
    }
  }

  _buildNumberedArrows(fen, line) {
    if (!fen || !Array.isArray(line) || line.length === 0) return [];
    const moverSide = /\s+b(\s|$)/.test(fen) ? 'black' : 'red';
    const arrows = [];
    for (let i = 0; i < line.length; i++) {
      const m = parseIccs(line[i]);
      if (!m) continue;
      const side = i % 2 === 0 ? moverSide : moverSide === 'red' ? 'black' : 'red';
      arrows.push({
        from: m.from,
        to: m.to,
        move: line[i],
        kind: i === 0 ? 'best' : 'pv',
        color: side === moverSide ? '#38BDF8' : '#94A3B8',
        opacity: Math.max(0.5, 0.92 - i * 0.08),
        badge: String(i + 1),
      });
    }
    return arrows;
  }

  _syncDeeperChipUi() {
    if (!this.deeperChip || !this.deeperBtnLbl) return;
    const { deeper } = this._getAnalysisSettings();
    if (!deeper.show) {
      this.deeperBtnLbl.textContent = 'Tính sâu hơn';
      this.deeperChip.hidden = true;
      return;
    }
    this.deeperBtnLbl.textContent = `Tính sâu hơn · ${deeper.n} nước`;
    this.deeperChip.hidden = false;
    if (this._deeperWaiting) {
      this.deeperChipTxt.textContent = 'Đang chờ máy…';
    } else if (this._deeperLoading) {
      this.deeperChipTxt.textContent = `Đang tính ${deeper.n} nước…`;
    } else {
      this.deeperChipTxt.textContent = `Đang hiện ${deeper.n} nước trên bàn cờ`;
    }
  }

  _cancelPersistentDeeper() {
    if (this._deeperDebounceTimer) {
      window.clearTimeout(this._deeperDebounceTimer);
      this._deeperDebounceTimer = null;
    }
    if (this._deeperJobSignal) {
      this._deeperJobSignal.cancelled = true;
      this._deeperJobSignal = null;
    }
    if (this._deeperJobWorker) {
      try {
        this._deeperJobWorker.postMessage({ type: 'stop', id: -1 });
        this._deeperJobWorker.terminate();
      } catch {}
      this._deeperJobWorker = null;
      leakTracker.trackWorker(-1);
    }
    this._deeperLoading = false;
    this._deeperWaiting = false;
  }

  _schedulePersistentDeeperArrows(fen) {
    this._cancelPersistentDeeper();
    const { deeper, arrows: arrowsOn, preset } = this._getAnalysisSettings();
    this._syncDeeperChipUi();
    if (!this.active || !deeper.show || !arrowsOn || !fen || this.deeperView?.visible) return;

    // If cached for exact (fen, n) -> draw immediately with 0 delay!
    const engineKind = isFakeEngineEnabled() ? 'fake' : this._pikafishAvailable ? 'pikafish' : 'js';
    const exactHit = this._deeperCache.get(`${fen.trim()}|${preset}|${engineKind}|${deeper.n}`);
    if (exactHit && Array.isArray(exactHit.line)) {
      this._deeperPersistent = {
        fen,
        n: deeper.n,
        arrows: this._buildNumberedArrows(fen, exactHit.line),
      };
      this._renderArrows(this.viewPly);
      return;
    }

    // D10: Never run concurrently with whole-game analysis -> wait cleanly
    if (this.running) {
      this._deeperWaiting = true;
      this._syncDeeperChipUi();
      return;
    }

    this._deeperLoading = true;
    this._syncDeeperChipUi();
    this._deeperDebounceTimer = window.setTimeout(async () => {
      this._deeperDebounceTimer = null;
      if (this.disposed || !this.active || this.deeperView?.visible) return;
      if (this.running) {
        this._deeperLoading = false;
        this._deeperWaiting = true;
        this._syncDeeperChipUi();
        return;
      }
      const signal = { cancelled: false };
      this._deeperJobSignal = signal;
      const engine = isFakeEngineEnabled()
        ? createFakeEngineAdapter()
        : this.deeperView._makeEngineAdapter(signal);
      try {
        const res = await deeperLook({
          fen,
          n: deeper.n,
          engine,
          preset,
          engineKind,
          signal,
          cache: this._deeperCache,
        });
        if (signal.cancelled || this.disposed || !this.active) return;
        this._deeperLoading = false;
        if (res && this._currentFenForPly(this.viewPly) === fen) {
          this._deeperPersistent = {
            fen,
            n: deeper.n,
            arrows: this._buildNumberedArrows(fen, res.line),
          };
          this._syncDeeperChipUi();
          this._renderArrows(this.viewPly);
        }
      } catch {
        this._deeperLoading = false;
        this._syncDeeperChipUi();
      }
    }, 250);
  }

  _showError(msg, allowRetry = true) {
    this.errorCard.hidden = false;
    this.errorCard.innerHTML = '';
    const span = document.createElement('span');
    span.textContent = msg;
    this.errorCard.appendChild(span);
    if (allowRetry) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mini-seg-btn';
      btn.dataset.an = 'retry';
      btn.textContent = 'Thử lại';
      btn.addEventListener('click', () => this.start(this.lastRunOpts));
      this.errorCard.appendChild(btn);
    }
  }

  _hideError() {
    this.errorCard.hidden = true;
    this.errorCard.innerHTML = '';
  }

  _jumpMistake(dir) {
    const anns = (this.result?.moveAnnotations || []).filter((a) => isMistakeClass(a.cls));
    if (anns.length === 0) return;
    if (dir > 0) {
      const next = anns.find((a) => a.ply > this.viewPly) || anns[0];
      this.selectMove(next.ply);
    } else {
      const prev = [...anns].reverse().find((a) => a.ply < this.viewPly) || anns[anns.length - 1];
      this.selectMove(prev.ply);
    }
  }

  _bindGraphScrub() {
    const plyFromX = (clientX) => {
      const rect = this.graphSvg.getBoundingClientRect();
      if (rect.width <= 0) return 0;
      const t = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      return Math.round(t * this.moves.length);
    };
    this.graphSvg.addEventListener('pointerdown', (ev) => {
      if (!this.result) return;
      const dot = ev.target.closest('circle[data-mistake-ply]');
      if (dot) {
        this.selectMove(Number(dot.dataset.mistakePly));
        return;
      }
      this._scrubbing = true;
      try { this.graphSvg.setPointerCapture(ev.pointerId); } catch { }
      this.onSelectPly(plyFromX(ev.clientX), { isScrub: true });
    });
    this.graphSvg.addEventListener('pointermove', (ev) => {
      if (!this._scrubbing || !this.result) return;
      this.onSelectPly(plyFromX(ev.clientX), { isScrub: true });
    });
    const endScrub = (ev) => {
      if (this._scrubbing) {
        try {
          if (this.graphSvg.hasPointerCapture(ev.pointerId)) {
            this.graphSvg.releasePointerCapture(ev.pointerId);
          }
        } catch { }
      }
      this._scrubbing = false;
    };
    this.graphSvg.addEventListener('pointerup', endScrub);
    this.graphSvg.addEventListener('pointercancel', endScrub);
    this.graphSvg.addEventListener('keydown', (ev) => {
      if (!this.result) return;
      if (ev.key === 'ArrowLeft') {
        ev.preventDefault();
        this.onSelectPly(Math.max(0, this.viewPly - 1));
      } else if (ev.key === 'ArrowRight') {
        ev.preventDefault();
        this.onSelectPly(Math.min(this.moves.length, this.viewPly + 1));
      }
    });
  }

  _syncFromBoardState() {
    if (!this.getBoardState || this.disposed) return null;
    const st = this.getBoardState();
    const nextMoves = Array.isArray(st.moves) ? st.moves : [];
    const nextGameKey = gameFingerprint(st.startFen, nextMoves);
    const gameChanged = nextGameKey !== this.gameKey;
    this.startFen = st.startFen;
    this.moves = nextMoves;
    this.viewPly = typeof st.viewPly === 'number' ? st.viewPly : nextMoves.length;
    if (gameChanged) {
      this.gameKey = nextGameKey;
      this.key = analysisKey(this.startFen, this.moves);
      if (this.result && this.result.gameKey !== this.gameKey) {
        this.result = null;
        this.focusedMistakePly = null;
      }
    }
    this._syncStepper();
    return st;
  }

  _syncStepper() {
    if (!this.stepperEl || !this.stepCounterEl) return;
    const total = this.moves.length;
    this.stepCounterEl.textContent = `Nước ${this.viewPly} / ${total}`;
    const setDis = (sel, dis) => {
      const b = this.stepperEl.querySelector(sel);
      if (b) b.disabled = dis;
    };
    setDis('[data-an-step="start"]', total === 0 || this.viewPly <= 0);
    setDis('[data-an-step="prev"]', total === 0 || this.viewPly <= 0);
    setDis('[data-an-step="next"]', total === 0 || this.viewPly >= total);
    setDis('[data-an-step="end"]', total === 0 || this.viewPly >= total);
  }

  setNotation(notation) {
    const next = notation === 'coord' ? 'coord' : 'traditional';
    if (this.notation === next) return;
    this.notation = next;
    this._renderQuality(this.viewPly);
    if (this.deeperView) this.deeperView.refreshNotation();
  }

  setActive(active) {
    this.active = Boolean(active);
    if (!this.active) {
      this._cancelPersistentDeeper();
      this.deeperView.close();
      this.scrollBody.hidden = false;
      this.root.querySelector('[data-testid="an-header"]').hidden = false;
      this.clearPreview();
      this._liveScheduler.cancel();
      if (this.boardView && typeof this.boardView.setAnalysisArrows === 'function') {
        this.boardView.setAnalysisArrows([]);
      }
      return;
    }
    this._syncFromBoardState();
    this._syncDeeperChipUi();
    if (this.evalBar) this.evalBar.setVisible(true);
    if (this.isLiveLocal) {
      this.refreshLiveLocalState();
    } else {
      if (!this.result && this.moves.length > 0) {
        this._syncEmptyVisibility();
        this.loadCached().then((hit) => {
          if (this.disposed || !this.active) return;
          if (hit) this.syncPly(this.viewPly);
          else this._syncEmptyVisibility();
        });
      }
      this.syncPly(this.viewPly);
    }
  }

  _syncEmptyVisibility() {
    if (this.variant === 'jieqi' || (this.isUnfinished && !this.isLiveLocal)) return;
    const hasData = Boolean(this.result || this.livePosData || this.running);
    if (!this.isLiveLocal && !hasData) {
      this.emptyCard.hidden = false;
      this.mainGrid.hidden = true;
    } else {
      this.emptyCard.hidden = true;
      this.mainGrid.hidden = false;
    }
  }

  refreshLiveLocalState() {
    if (!this.getBoardState || this.disposed) return;
    const st = this._syncFromBoardState();
    if (!st) return;
    this.clearPreview();
    if (!this.active) return;
    if (this.deeperView.visible) {
      this.deeperView.setPosition(st.currentFen);
    }
    if (this.result) {
      this.syncPly(st.viewPly);
      return;
    }
    if (!this.isLiveLocal || this.running) return;
    this._syncEmptyVisibility();
    this._renderPentagonAndLegend();
    this._liveScheduler.schedule({
      fen: st.currentFen,
      ply: st.viewPly,
      sideToMove: st.sideToMove,
    });
  }

  _runSinglePositionSearch(fen, ply, sideToMove) {
    const reqId = `live_${Date.now()}_${Math.floor(Math.random() * 1e5)}`;
    let cancelled = false;
    let worker = null;

    const cancel = () => {
      cancelled = true;
      if (worker) {
        try { worker.terminate(); } catch { }
        worker = null;
      }
      if (this._pikafishAvailable && typeof fetch === 'function') {
        fetch('/api/engine/stop', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: reqId }),
        }).catch(() => { });
      }
    };

    const promise = (async () => {
      if (this._pikafishAvailable && typeof fetch === 'function') {
        const res = await fetch('/api/engine/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: reqId, fen, movetime_ms: 800, multipv: 2 }),
        });
        if (!res.ok) {
          const msg = res.status === 409 ? 'Động cơ đang bận ở tác vụ khác. Vui lòng thử lại.' : `HTTP ${res.status}`;
          const err = new Error(msg);
          err.status = res.status;
          throw err;
        }
        const data = await res.json();
        if (cancelled) return null;
        const rawLines = Array.isArray(data.lines) && data.lines.length > 0
          ? data.lines
          : data.bestmove
            ? [{ move: data.bestmove, score: data.score, wdl: data.wdl, depth: data.depth, pv: data.pv || [data.bestmove] }]
            : [];
        const lines = rawLines.map((ln) => ({
          move: ln.move,
          scoreRed: normalizeToRed(ln.score, sideToMove),
          wdlRed: wdlToRed(ln.wdl, sideToMove),
          depth: ln.depth || data.depth || 0,
          pv: Array.isArray(ln.pv) ? ln.pv : ln.move ? [ln.move] : [],
        }));
        return {
          ply,
          fen,
          sideToMove,
          bestmove: data.bestmove || lines[0]?.move || null,
          scoreRed: normalizeToRed(data.score, sideToMove),
          wdlRed: wdlToRed(data.wdl, sideToMove),
          depth: data.depth || 0,
          lines,
        };
      }

      return await new Promise((resolve, reject) => {
        worker = new Worker(new URL('../ai/worker.js', import.meta.url), { type: 'module' });
        worker.onmessage = (ev) => {
          const d = ev.data;
          if (!d || d.type !== 'analyze_result') return;
          try { worker.terminate(); } catch { }
          worker = null;
          if (cancelled) return resolve(null);
          const isMate0 = !d.move && typeof d.score === 'number' && d.score <= -29000;
          const rawScore = isMate0 ? { mate: 0 } : { cp: d.score || 0 };
          const scoreRed = normalizeToRed(rawScore, sideToMove);
          const pv = Array.isArray(d.pv) && d.pv.length > 0 ? d.pv : d.move ? [d.move] : [];
          resolve({
            ply,
            fen,
            sideToMove,
            bestmove: d.move || pv[0] || null,
            scoreRed,
            wdlRed: null,
            depth: d.depth || 5,
            lines: d.move ? [{ move: d.move, scoreRed, wdlRed: null, depth: d.depth || 5, pv }] : [],
          });
        };
        worker.onerror = (err) => {
          try { worker?.terminate(); } catch { }
          worker = null;
          reject(err);
        };
        worker.postMessage({ type: 'analyze_pos', id: 1, fen, depth: 5, timeBudgetMs: 1000 });
      });
    })();

    return { cancel, promise };
  }

  _syncLiveUi() {
    if (!this.livePosData) return;
    this._syncEmptyVisibility();
    if (this.evalBar) {
      this.evalBar.setVisible(true);
      this.evalBar.setScore(this.livePosData.scoreRed, this.livePosData.wdlRed);
    }
    this._renderVerdict(this.livePosData);
    this._renderQuality(this.viewPly);
    this._renderPentagonAndLegend();
    this._renderArrows(this.viewPly);
    if (this.ctx.testMode && typeof window !== 'undefined') {
      window.__liveAnalysis = this.livePosData;
    }
  }

  clearPreview() {
    if (!this.previewActive) return;
    this.previewActive = false;
    if (this.onPreviewFen) this.onPreviewFen(null);
    this._renderArrows(this.viewPly);
  }

  async loadCached() {
    if (this.variant === 'jieqi' || (this.isUnfinished && !this.isLiveLocal) || !this.ctx.gameStore) return null;
    const all = this.ctx.gameStore.listAnalyses ? await this.ctx.gameStore.listAnalyses() : [];
    const hit = all.find(
      (a) =>
        a &&
        (a.gameKey === this.gameKey ||
          (a.startFen === this.startFen &&
            Array.isArray(a.moves) &&
            a.moves.length === this.moves.length &&
            a.moves.every((m, i) => m === this.moves[i])))
    );
    if (hit && !this.disposed) {
      // U4: Classify-on-load without any engine calls
      const upgraded =
        hit.summary?.classifierVersion === CLASSIFIER_VERSION && hit.summary?.pentagon
          ? hit
          : upgradeAnalysisRecord(hit);
      this.applyResult(upgraded, { persist: upgraded !== hit });
      return upgraded;
    }
    return null;
  }

  async openSetupModal() {
    if (this.variant === 'jieqi' || (this.isUnfinished && !this.isLiveLocal)) return;
    this._syncFromBoardState();
    const modalRoot = this.ctx.modalRoot;
    if (!modalRoot) return;
    const engInfo = await probeAnalysisEngine();
    if (this.disposed) return;

    const curSettings = this._getAnalysisSettings();
    let selectedPreset = SETTING_TO_PRESET[curSettings.preset] || 'standard';
    const isTouch =
      Boolean(window.matchMedia?.('(pointer: coarse)').matches) ||
      (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0);
    if (isTouch && !engInfo.available && !this.ctx.settingsStore?.get?.()?.analysis?.preset) {
      selectedPreset = 'fast';
    }

    const maxPly = this.moves.length;
    const estMsPerPly = (preset) => {
      if (engInfo.available) return (ANALYSIS_PRESETS[preset] || ANALYSIS_PRESETS.fast).movetimeMs;
      return preset === 'deep' ? 1800 : preset === 'standard' ? 900 : 350;
    };
    const formatEst = (plies, preset) => {
      const sec = Math.max(1, Math.ceil((plies * estMsPerPly(preset)) / 1000));
      if (sec < 60) return { sec, text: `~${sec} giây (${plies} thế cờ)` };
      const mins = Math.floor(sec / 60);
      const rem = sec % 60;
      return { sec, text: `~${mins} phút${rem > 0 ? ` ${rem} giây` : ''} (${plies} thế cờ)` };
    };

    const primaryLabel = this.isLiveLocal
      ? 'Phân tích cả ván'
      : this.result
        ? 'Phân tích lại'
        : 'Bắt đầu phân tích';

    const close = () => {
      window.removeEventListener('keydown', onKey, true);
      modalRoot.hidden = true;
      modalRoot.innerHTML = '';
    };
    const onKey = (ev) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        close();
      }
    };
    window.addEventListener('keydown', onKey, true);

    const presetsMeta = [
      { id: 'fast', label: 'Nhanh' },
      { id: 'standard', label: 'Chuẩn' },
      { id: 'deep', label: 'Sâu' },
    ];

    modalRoot.hidden = false;
    modalRoot.innerHTML = `
      <div class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="an-setup-title" data-testid="an-settings-dialog">
        <div class="modal-card setup-modal">
          <h3 id="an-setup-title">Cài đặt phân tích</h3>
          <p class="set-hint">
            Động cơ: <strong>${engInfo.available ? engInfo.name : 'Nội bộ (JS)'}</strong>
            ${engInfo.available ? '(WDL + MultiPV 2)' : '(chạy trực tiếp trên trình duyệt)'}
          </p>
          ${!engInfo.available && isTouch
        ? '<p class="set-hint" data-testid="an-battery-hint" style="color:#facc15">Trên thiết bị cảm ứng, phân tích bằng JS có thể tốn pin — khuyên dùng mức Nhanh.</p>'
        : ''
      }
          <div class="set-field" style="margin-top:10px">
            <label>Mức phân tích</label>
            <div class="set-seg-3 an-preset-row">
              ${presetsMeta
        .map((p) => {
          const sel = p.id === selectedPreset;
          return `<button type="button" class="mini-seg-btn an-preset-btn${sel ? ' is-selected' : ''}" data-preset="${p.id}" aria-pressed="${sel}">${sel ? '✓ ' : ''}${p.label}</button>`;
        })
        .join('')}
            </div>
          </div>
          <p class="set-hint an-preset-desc" style="margin-top:6px"></p>
          <p class="set-hint an-est-line" data-testid="an-est-line"></p>
          <div class="an-long-warn" data-testid="an-long-warn" hidden>
            <p class="set-hint" style="color:#facc15;margin:0 0 6px">Ván dài hoặc ước tính trên 5 phút — bạn có thể chỉ phân tích một đoạn:</p>
            <div style="display:flex;gap:8px;align-items:center">
              <label style="font-size:12px">Từ nước <input type="number" class="set-input an-from-ply" min="0" max="${maxPly}" value="0" style="width:72px"></label>
              <label style="font-size:12px">Đến nước <input type="number" class="set-input an-to-ply" min="0" max="${maxPly}" value="${maxPly}" style="width:72px"></label>
            </div>
          </div>
          <label class="set-toggle" style="margin-top:10px">
            <input type="checkbox" id="an-dlg-arrows" data-testid="an-dlg-arrows" ${curSettings.arrows ? 'checked' : ''}>
            <span>Hiện mũi tên nước tốt nhất trên bàn cờ</span>
          </label>
          <div class="modal-actions" style="margin-top:14px">
            <button type="button" class="pill-btn modal-cancel">Đóng</button>
            <button type="button" class="pill-btn pill-btn-gold modal-an-start">${primaryLabel}</button>
          </div>
        </div>
      </div>
    `;

    const descEl = modalRoot.querySelector('.an-preset-desc');
    const estEl = modalRoot.querySelector('.an-est-line');
    const longWarnEl = modalRoot.querySelector('.an-long-warn');
    const fromInput = modalRoot.querySelector('.an-from-ply');
    const toInput = modalRoot.querySelector('.an-to-ply');
    const descs = engInfo.available
      ? { fast: '150 ms/nước · rất nhanh', standard: '600 ms/nước · cân bằng', deep: '2000 ms/nước · chi tiết nhất' }
      : { fast: 'Độ sâu 4 · nhanh', standard: 'Độ sâu 5 · cân bằng', deep: 'Độ sâu 6 · chậm hơn' };

    const refreshEst = () => {
      const f = Math.max(0, Math.min(maxPly, Number(fromInput.value) || 0));
      const t = Math.max(f, Math.min(maxPly, Number(toInput.value) || maxPly));
      const plies = t - f + 1;
      const est = formatEst(plies, selectedPreset);
      descEl.textContent = descs[selectedPreset];
      estEl.textContent = est.text;
      longWarnEl.hidden = !(maxPly > 150 || est.sec > 300);
    };
    refreshEst();

    fromInput.addEventListener('input', refreshEst);
    toInput.addEventListener('input', refreshEst);

    const presetBtns = [...modalRoot.querySelectorAll('[data-preset]')];
    presetBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedPreset = btn.dataset.preset;
        presetBtns.forEach((b) => {
          const isSel = b === btn;
          b.classList.toggle('is-selected', isSel);
          b.setAttribute('aria-pressed', String(isSel));
          const lbl = presetsMeta.find((x) => x.id === b.dataset.preset)?.label || b.textContent;
          b.textContent = isSel ? `✓ ${lbl}` : lbl;
        });
        if (this.ctx.settingsStore) {
          this.ctx.settingsStore.update((st) => {
            if (!st.analysis) st.analysis = { preset: 'chuan', arrows: true };
            st.analysis.preset = PRESET_TO_SETTING[selectedPreset] || 'chuan';
          });
        }
        refreshEst();
      });
    });

    const arrowsChk = modalRoot.querySelector('#an-dlg-arrows');
    if (arrowsChk) {
      arrowsChk.addEventListener('change', (ev) => {
        if (this.ctx.settingsStore) {
          this.ctx.settingsStore.update((st) => {
            if (!st.analysis) st.analysis = { preset: 'chuan', arrows: true };
            st.analysis.arrows = ev.target.checked;
          });
        }
        this._renderArrows(this.viewPly);
      });
    }

    modalRoot.querySelector('.modal-cancel').addEventListener('click', close);
    modalRoot.querySelector('.modal-backdrop').addEventListener('click', (ev) => {
      if (ev.target === ev.currentTarget) close();
    });
    modalRoot.querySelector('.modal-an-start').addEventListener('click', () => {
      const f = Math.max(0, Math.min(maxPly, Number(fromInput.value) || 0));
      const t = Math.max(f, Math.min(maxPly, Number(toInput.value) || maxPly));
      close();
      this.start({ preset: selectedPreset, fromPly: f, toPly: t });
    });
  }

  start({ preset = 'fast', forceEngine = undefined, fromPly = 0, toPly = undefined } = {}) {
    if (this.variant === 'jieqi' || (this.isUnfinished && !this.isLiveLocal)) return null;
    this._syncFromBoardState();
    this._liveScheduler.cancel();
    this.stop();
    this.lastRunOpts = { preset, forceEngine, fromPly, toPly };
    const endPly = toPly ?? this.moves.length;
    const totalPositions = Math.max(1, endPly - fromPly + 1);
    this._hideError();
    this.emptyCard.hidden = true;
    this.mainGrid.hidden = false;
    this.progressWrap.hidden = false;
    this.progressFill.style.width = '2%';
    this.progressLabel.textContent = `Đang phân tích nước 0/${totalPositions}`;

    const handle = runGameAnalysis({
      startFen: this.startFen,
      moves: this.moves,
      preset,
      forceEngine,
      fromPly,
      toPly: endPly,
      onProgress: (snap) => {
        if (this.disposed || this.running?.id !== handle.id) return;
        const pct = Math.round((snap.analyzed / Math.max(1, snap.total)) * 100);
        this.progressFill.style.width = `${pct}%`;
        this.progressLabel.textContent = `Đang phân tích nước ${snap.analyzed}/${snap.total}`;
        this.applyResult(snap, { persist: false });
      },
      onDone: (finalRes) => {
        if (this.disposed || this.running?.id !== handle.id) return;
        this.running = null;
        this.progressWrap.hidden = true;
        this.applyResult(finalRes, { persist: true });
        if (this._deeperWaiting) {
          this._deeperWaiting = false;
          this._schedulePersistentDeeperArrows(this._currentFenForPly(this.viewPly));
        }
      },
      onError: (err, partialSnap) => {
        if (this.disposed || this.running?.id !== handle.id) return;
        this.running = null;
        this.progressWrap.hidden = true;
        if (partialSnap && partialSnap.analyzed > 0) {
          this.applyResult(partialSnap, { persist: true });
        }
        this._showError(`Không thể phân tích: ${err?.message || err}`, true);
      },
    });
    this.running = handle;
    handle.promise.catch(() => { });
    return handle;
  }

  stop() {
    if (this.running) {
      const h = this.running;
      h.cancel();
      this.running = null;
      this.progressWrap.hidden = true;
      if (this.result) {
        this.result.summary.incomplete = true;
        this.result.cancelled = true;
        this.applyResult(this.result, { persist: true });
      }
    }
  }

  applyResult(res, { persist = false } = {}) {
    this.result = res;
    this._syncEmptyVisibility();
    if (this.evalBar) this.evalBar.setVisible(true);
    this._renderGraph();
    this._renderPentagonAndLegend();
    this._renderMoveBadges();
    this.syncPly(this.viewPly);
    if (persist && this.ctx.gameStore && res.analyzed > 0) {
      this.ctx.gameStore.putAnalysis(res);
    }
    if (this.onResultChange) this.onResultChange(res);
    if (this.ctx.testMode && typeof window !== 'undefined') {
      window.__analysis = res;
    }
  }

  selectMove(ply, opts = {}) {
    this.clearPreview();
    if (this.result && ply > 0) {
      const ann = (this.result.moveAnnotations || []).find((a) => a.ply === ply);
      if (ann && isMistakeClass(ann.cls)) {
        this.focusedMistakePly = ply;
        this.onSelectPly(ply - 1, { ...opts, keepMistakeFocus: true });
        return;
      }
    }
    this.focusedMistakePly = null;
    this.onSelectPly(ply, opts);
  }

  syncPly(ply, opts = {}) {
    this.viewPly = ply;
    this.clearPreview();
    if (!opts.keepMistakeFocus || this.focusedMistakePly !== ply + 1) {
      this.focusedMistakePly = null;
    }
    this._syncStepper();
    const curFen = this._currentFenForPly(ply);
    if (this.deeperView.visible) {
      this.deeperView.setPosition(curFen);
    } else if (this._getAnalysisSettings().deeper.show) {
      // D2/D6: Immediately clear stale arrows if FEN changed, then schedule recompute
      if (this._deeperPersistent && this._deeperPersistent.fen !== curFen) {
        this._deeperPersistent = null;
        if (this.boardView && typeof this.boardView.setAnalysisArrows === 'function') {
          this.boardView.setAnalysisArrows([]);
        }
      }
      this._schedulePersistentDeeperArrows(curFen);
    }
    const pos = this._activePosForPly(ply);
    if (pos && this.evalBar) {
      this.evalBar.setScore(pos.scoreRed, pos.wdlRed);
    }
    this._renderGraphCursor();
    this._renderVerdict(pos);
    this._renderQuality(ply);
    this._renderArrows(ply);
  }

  _currentFenForPly(ply) {
    if (this.getBoardState) {
      const st = this.getBoardState();
      if (st.viewPly === ply && st.currentFen) return st.currentFen;
    }
    if (this.sidePanel?.board && typeof this.sidePanel.board.snapshotAt === 'function') {
      return this.sidePanel.board.snapshotAt(ply).fen;
    }
    return this.startFen;
  }

  _activePosForPly(ply) {
    if (this.result) {
      const hit = this.result.positions.find((p) => p.ply === ply);
      if (hit) return hit;
    }
    if (this.livePosData && this.livePosData.ply === ply) return this.livePosData;
    return this.livePosData || (this.result?.positions?.[this.result.positions.length - 1] ?? null);
  }

  _renderVerdict(pos) {
    const wp = pos ? winPercent(pos.scoreRed, pos.wdlRed) : 50;
    const vv = verdictView(wp, pos?.scoreRed || { cp: 0 });

    this.verdictEl.innerHTML = `
      <div class="an-verdict-top">
        <span class="an-verdict-label is-${vv.band.side}">${vv.band.label}</span>
        <span class="an-verdict-score">${vv.scoreText}</span>
      </div>
      <div class="an-winprob-bar" role="img" aria-label="Đỏ ${vv.redPct}%, Đen ${vv.blackPct}%">
        <div class="an-winprob-red" style="width:${vv.redPct}%"></div>
      </div>
      <div class="an-winprob-labels">
        <span class="an-pct-red">Đỏ ${vv.redPct} %</span>
        <span class="an-pct-black">Đen ${vv.blackPct} %</span>
      </div>
    `;
    if (this.peekVerdictEl) {
      this.peekVerdictEl.textContent = `Đỏ ${vv.redPct} % · Đen ${vv.blackPct} %`;
    }
  }

  _renderQuality(ply) {
    let ann = null;
    if (this.result) {
      if (this.focusedMistakePly && ply === this.focusedMistakePly - 1) {
        ann = (this.result.moveAnnotations || []).find((a) => a.ply === this.focusedMistakePly) || null;
      } else if (ply > 0) {
        ann = (this.result.moveAnnotations || []).find((a) => a.ply === ply) || null;
      }
    } else if (this.livePosData && this.prevLivePosData && ply > 0 && this.moves[ply - 1]) {
      const played = this.moves[ply - 1];
      const moverSide = (ply - 1) % 2 === 0 ? 'red' : 'black';
      const c = classifyMove({
        ply,
        playedMove: played,
        bestMove: this.prevLivePosData.bestmove,
        beforeScoreRed: this.prevLivePosData.scoreRed,
        beforeWdlRed: this.prevLivePosData.wdlRed,
        afterScoreRed: this.livePosData.scoreRed,
        afterWdlRed: this.livePosData.wdlRed,
        moverSide,
      });
      ann = { ply, move: played, side: moverSide, bestMove: this.prevLivePosData.bestmove, ...c };
    }

    if (!ann) {
      this.qualityEl.innerHTML = `<div class="an-quality-idle">Thế cờ ban đầu · Chọn nước đi để xem đánh giá.</div>`;
      return;
    }

    const dropRounded = Math.round(ann.winDrop || 0);
    const beforeFen = this._currentFenForPly(Math.max(0, ann.ply - 1));
    const mvFmt = formatMoveWithParen({
      position: beforeFen,
      move: ann.move,
      variant: this.variant,
      setting: this.notation,
    });
    const isErr = isMistakeClass(ann.cls);
    const bestFmt =
      isErr && ann.bestMove && ann.bestMove !== ann.move
        ? formatMoveWithParen({
          position: beforeFen,
          move: ann.bestMove,
          variant: this.variant,
          setting: this.notation,
        })
        : null;

    const dropHtml = isErr && dropRounded > 0 ? `<span class="an-quality-drop">-${dropRounded} %</span>` : '';
    const betterRowHtml = bestFmt
      ? `<div class="an-quality-better">
          <span class="an-quality-better-txt">Nước tốt hơn: ${bestFmt.html}</span>
          <span class="an-quality-better-btns">
            <button type="button" class="an-inline-btn" data-qact="show-better">Xem</button>
            ${this.onTryMove ? `<button type="button" class="an-inline-btn" data-qact="try-better">Thử nước này</button>` : ''}
          </span>
        </div>`
      : '';

    this.qualityEl.innerHTML = `
      <div class="an-quality-row">
        <span class="an-quality-cls" style="color:${ann.color}">${ann.symbol} ${ann.label}</span>
        <span class="an-quality-mv">${mvFmt.html}</span>
        ${dropHtml}
      </div>
      ${betterRowHtml}
    `;

    const sb = this.qualityEl.querySelector('[data-qact="show-better"]');
    if (sb) sb.addEventListener('click', () => this.selectMove(ann.ply));
    const tb = this.qualityEl.querySelector('[data-qact="try-better"]');
    if (tb && this.onTryMove) tb.addEventListener('click', () => this.onTryMove(ann.ply - 1, ann.bestMove));
  }

  _renderGraph() {
    if (!this.result || !this.result.positions.length) {
      this.graphSvg.innerHTML = `
        <line x1="0" y1="24" x2="300" y2="24" stroke="rgba(255,255,255,0.16)" stroke-dasharray="3 3" stroke-width="1"/>
      `;
      return;
    }
    const W = 300;
    const H = 48;
    const total = Math.max(1, this.moves.length);
    const pts = [];
    for (const p of this.result.positions) {
      const x = (p.ply / total) * W;
      const wp = winPercent(p.scoreRed, p.wdlRed);
      const y = 4 + (1 - wp / 100) * (H - 8);
      pts.push({ ply: p.ply, x, y, wp });
    }
    pts.sort((a, b) => a.ply - b.ply);
    const linePts = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const lastX = pts[pts.length - 1].x.toFixed(1);
    const firstX = pts[0].x.toFixed(1);
    const redArea = `${firstX},${H} ${linePts} ${lastX},${H}`;
    const blackArea = `${firstX},0 ${linePts} ${lastX},0`;

    // P4: Dots ONLY for brilliant (teal) and blunder/missed_mate (red), max 12 clustered; mistakes as 2px baseline ticks
    const dotCandidates = (this.result.moveAnnotations || []).filter(
      (a) => a.cls === 'brilliant' || a.cls === 'blunder' || a.cls === 'missed_mate'
    );
    const selectedDots =
      dotCandidates.length <= 12
        ? dotCandidates
        : [...dotCandidates].sort((a, b) => (b.winDrop || 0) - (a.winDrop || 0)).slice(0, 12);

    const markers = selectedDots
      .map((a) => {
        const pt = pts.find((p) => p.ply === a.ply);
        if (!pt) return '';
        const color = a.cls === 'brilliant' ? 'var(--an-genius, #2DD4BF)' : 'var(--an-blunder, #F87171)';
        return `<circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="3.2" fill="${color}" data-mistake-ply="${a.ply}" style="cursor:pointer"/>`;
      })
      .join('');

    const mistakeTicks = (this.result.moveAnnotations || [])
      .filter((a) => a.cls === 'mistake')
      .map((a) => {
        const pt = pts.find((p) => p.ply === a.ply);
        if (!pt) return '';
        return `<line x1="${pt.x.toFixed(1)}" y1="${H - 4}" x2="${pt.x.toFixed(1)}" y2="${H}" stroke="var(--an-mistake, #FB923C)" stroke-width="2"/>`;
      })
      .join('');

    this.graphSvg.innerHTML = `
      <polygon points="${blackArea}" fill="rgba(40,44,52,0.72)"/>
      <polygon points="${redArea}" fill="rgba(224,90,79,0.48)"/>
      <line x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}" stroke="rgba(255,255,255,0.22)" stroke-dasharray="3 3" stroke-width="1"/>
      <polyline points="${linePts}" fill="none" stroke="#F4E2B8" stroke-width="1.5"/>
      ${mistakeTicks}
      ${markers}
      <line class="an-graph-cursor" x1="0" y1="0" x2="0" y2="${H}" stroke="#D9A441" stroke-width="1.8"/>
      <circle class="an-graph-cursor-dot" cx="0" cy="${H / 2}" r="3.2" fill="#D9A441"/>
    `;
    this._renderGraphCursor();
  }

  _renderGraphCursor() {
    const cur = this.graphSvg?.querySelector('.an-graph-cursor');
    const dot = this.graphSvg?.querySelector('.an-graph-cursor-dot');
    if (!cur) return;
    const total = Math.max(1, this.moves.length);
    const x = ((Math.max(0, Math.min(total, this.viewPly)) / total) * 300).toFixed(1);
    cur.setAttribute('x1', x);
    cur.setAttribute('x2', x);
    if (dot) {
      const pos = this._activePosForPly(this.viewPly);
      const wp = pos ? winPercent(pos.scoreRed, pos.wdlRed) : 50;
      const y = (4 + (1 - wp / 100) * 40).toFixed(1);
      dot.setAttribute('cx', x);
      dot.setAttribute('cy', y);
    }
  }

  _renderPentagonAndLegend() {
    if (!this.result || !this.result.summary) {
      if (this.isLiveLocal) {
        this.radarChart.update(pentagonData([]), {
          emptyMessage: 'Chưa có phân tích cả ván',
          actionLabel: 'Phân tích cả ván',
          onAction: () => this.openSetupModal(),
        });
      } else {
        this.radarChart.update(pentagonData([]), { emptyMessage: 'Chưa đủ dữ liệu' });
      }
      this.legendEl.innerHTML = `<div class="an-legend-cap">Tỉ lệ nước đi theo từng loại</div>`;
      return;
    }

    const s = this.result.summary;
    const pData = s.pentagon || pentagonData(this.result.moveAnnotations || []);
    this.radarChart.update(pData, { emptyMessage: 'Chưa đủ dữ liệu' });

    const rAcc = s.redAccuracy === null || s.redAccuracy === undefined ? '—' : `${Math.round(s.redAccuracy)} %`;
    const bAcc = s.blackAccuracy === null || s.blackAccuracy === undefined ? '—' : `${Math.round(s.blackAccuracy)} %`;
    const incBadge = s.incomplete
      ? `<span class="an-incomplete-badge" data-testid="analysis-incomplete">Chưa đầy đủ (${this.result.analyzed}/${this.result.total})</span>`
      : '';

    this.legendEl.innerHTML = `
      <div class="an-legend-row">
        <span class="an-leg-red">● Đỏ ${rAcc} chính xác</span>
        <span class="an-leg-black">◆ Đen ${bAcc} chính xác</span>
      </div>
      <div class="an-legend-cap">Tỉ lệ nước đi theo từng loại ${incBadge}</div>
    `;
  }

  _renderMoveBadges() {
    if (!this.sidePanel || !this.sidePanel.moveRows || !this.result) return;
    const annByPly = new Map();
    for (const a of this.result.moveAnnotations || []) annByPly.set(a.ply, a);

    for (const chip of this.sidePanel.moveRows.querySelectorAll('button.move-chip[data-ply]')) {
      const ply = Number(chip.dataset.ply);
      const prev = chip.querySelector('.move-an-badge');
      if (prev) prev.remove();
      const ann = annByPly.get(ply);
      if (!ann) continue;
      chip.dataset.anClass = ann.cls;
      const b = document.createElement('span');
      b.className = `move-an-badge is-cls-${ann.cls}`;
      b.style.color = ann.color;
      b.textContent = ann.symbol;
      b.title = `${ann.label} (-${Math.round(ann.winDrop)}%)`;
      chip.appendChild(b);
    }
  }

  _renderArrows(ply) {
    if (!this.boardView || typeof this.boardView.setAnalysisArrows !== 'function') return;
    if (this.deeperView?.visible) return; // DeeperView manages arrows when open
    const { arrows: arrowsOn, deeper } = this._getAnalysisSettings();
    if (!arrowsOn || !this.active) {
      this.boardView.setAnalysisArrows([]);
      return;
    }

    // C1/D1/D9: Persistent deeper arrows (drawn ONLY if positionKey matches displayed FEN)
    const curFen = this._currentFenForPly(ply);
    if (deeper.show && this._deeperPersistent && this._deeperPersistent.fen === curFen && this._deeperPersistent.arrows.length > 0) {
      const combined = [...this._deeperPersistent.arrows];
      if (this.result && this.focusedMistakePly === ply + 1) {
        const data = selectAnalysisPositionData(this.result, ply, this.focusedMistakePly);
        const playedArrow = data?.arrows?.find((a) => a.kind === 'played');
        if (playedArrow) combined.push(playedArrow);
      }
      this.boardView.setAnalysisArrows(combined);
      return;
    }

    if (this.result) {
      const data = selectAnalysisPositionData(this.result, ply, this.focusedMistakePly);
      if (data) {
        this.boardView.setAnalysisArrows(data.arrows || []);
        return;
      }
    }
    const pos = this._activePosForPly(ply);
    if (!pos) {
      this.boardView.setAnalysisArrows([]);
      return;
    }
    const arrows = [];
    const best = parseIccs(pos.bestmove || pos.lines?.[0]?.move);
    if (best) {
      arrows.push({ from: best.from, to: best.to, move: pos.bestmove || pos.lines?.[0]?.move, kind: 'best', color: '#38BDF8', opacity: 0.92 });
    }
    const second = pos.lines?.[1]?.move ? parseIccs(pos.lines[1].move) : null;
    if (second && pos.lines[1].move !== (pos.bestmove || pos.lines?.[0]?.move)) {
      arrows.push({ from: second.from, to: second.to, move: pos.lines[1].move, kind: 'second', color: '#94A3B8', opacity: 0.45 });
    }
    this.boardView.setAnalysisArrows(arrows);
  }

  dispose() {
    this.disposed = true;
    this._cancelPersistentDeeper();
    window.removeEventListener('keydown', this._onDocKeyDown, true);
    if (this._unsubSettings) this._unsubSettings();
    this.deeperView?.dispose();
    this.radarChart?.dispose();
    this.clearPreview();
    this._liveScheduler.dispose();
    this.stop();
    if (this.boardView && typeof this.boardView.setAnalysisArrows === 'function') {
      this.boardView.setAnalysisArrows([]);
    }
  }
}
