/**
 * Pure SVG 5-axis Pentagon Radar Chart for Analysis Panel v2 (C4).
 * Zero external libraries, fully themed via CSS variables, accessible (role="img",
 * sr-only data table, aria-live tooltip, keyboard arrow navigation, 44px hit circles).
 */
import { PENTAGON_AXES } from '../analysis/math.js';

const ANGLES_DEG = [-90, -18, 54, 126, 198]; // clockwise from top
const RING_STEPS = [0.25, 0.5, 0.75, 1.0];

function polar(cx, cy, r, deg) {
  const rad = (deg * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function pointsAttr(pts) {
  return pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
}

function diamondPath(cx, cy, r) {
  return `M ${cx.toFixed(1)} ${(cy - r).toFixed(1)} L ${(cx + r).toFixed(1)} ${cy.toFixed(1)} L ${cx.toFixed(1)} ${(cy + r).toFixed(1)} L ${(cx - r).toFixed(1)} ${cy.toFixed(1)} Z`;
}

export class RadarChart {
  /**
   * @param {{ container: HTMLElement }} opts
   */
  constructor({ container }) {
    this.container = container;
    this.data = null;
    this._lastSig = '';
    this._animated = false;
    this._activeAxis = null;
    this._focusedIdx = 0;

    this.root = document.createElement('div');
    this.root.className = 'an-radar-wrap';
    this.root.dataset.testid = 'an-pentagon';
    this.container.appendChild(this.root);
  }

  /**
   * Render or update the pentagon radar chart from `pentagonData()`.
   * Redraws only when data signature changes.
   */
  update(data, { emptyMessage = 'Chưa đủ dữ liệu', actionLabel = null, onAction = null } = {}) {
    const sig = JSON.stringify({ data, emptyMessage, actionLabel });
    if (sig === this._lastSig) return;
    this._lastSig = sig;
    this.data = data;

    if (!data || data.empty) {
      this.root.dataset.empty = '1';
      this.root.removeAttribute('data-axis-max');
      this.root.innerHTML = `
        <div class="an-radar-empty">
          <span class="an-radar-empty-msg">${emptyMessage}</span>
          ${actionLabel ? `<button type="button" class="mini-seg-btn an-radar-empty-btn" data-testid="an-pentagon-action">${actionLabel}</button>` : ''}
        </div>
      `;
      if (actionLabel && onAction) {
        const b = this.root.querySelector('[data-testid="an-pentagon-action"]');
        if (b) b.addEventListener('click', onAction);
      }
      return;
    }

    this.root.dataset.empty = '0';
    this.root.dataset.axisMax = String(data.axisMax);
    for (const ax of PENTAGON_AXES) {
      this.root.dataset[`red${ax.id[0].toUpperCase()}${ax.id.slice(1)}Count`] = String(data.red.counts[ax.id] || 0);
      this.root.dataset[`black${ax.id[0].toUpperCase()}${ax.id.slice(1)}Count`] = String(data.black.counts[ax.id] || 0);
      this.root.dataset[`red${ax.id[0].toUpperCase()}${ax.id.slice(1)}Share`] = String(data.red.shares[ax.id] || 0);
      this.root.dataset[`black${ax.id[0].toUpperCase()}${ax.id.slice(1)}Share`] = String(data.black.shares[ax.id] || 0);
    }

    const W = 280;
    const H = 200;
    const cx = 140;
    const cy = 104;
    const R = 64;
    const maxVal = Math.max(20, data.axisMax || 20);

    // 4 concentric pentagon rings
    const ringsHtml = RING_STEPS.map((frac) => {
      const pts = ANGLES_DEG.map((deg) => polar(cx, cy, R * frac, deg));
      return `<polygon points="${pointsAttr(pts)}" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="1"/>`;
    }).join('');

    // Axis spokes
    const spokesHtml = ANGLES_DEG.map((deg) => {
      const end = polar(cx, cy, R, deg);
      return `<line x1="${cx}" y1="${cy}" x2="${end.x.toFixed(1)}" y2="${end.y.toFixed(1)}" stroke="rgba(255,255,255,0.12)" stroke-width="1"/>`;
    }).join('');

    // Tiny outer ring max label at top-right
    const maxLblPt = polar(cx, cy, R + 5, -54);
    const maxLabelHtml = `<text x="${maxLblPt.x.toFixed(1)}" y="${maxLblPt.y.toFixed(1)}" fill="var(--text-muted, #9C8A74)" font-size="9.5" text-anchor="start" class="an-radar-ring-lbl">${maxVal}%</text>`;

    // Series helper
    const buildSeriesPts = (shares) =>
      PENTAGON_AXES.map((ax, i) => {
        const ratio = Math.max(0, Math.min(1, (shares[ax.id] || 0) / maxVal));
        return polar(cx, cy, R * ratio, ANGLES_DEG[i]);
      });

    const redPts = data.hasRed ? buildSeriesPts(data.red.shares) : null;
    const blkPts = data.hasBlack ? buildSeriesPts(data.black.shares) : null;

    const animCls = !this._animated ? ' is-entering' : '';
    this._animated = true;

    const redPolyHtml = redPts
      ? `<g class="an-radar-series${animCls}" style="transform-origin:${cx}px ${cy}px">
          <polygon data-series="red" points="${pointsAttr(redPts)}" fill="var(--an-red-bar, #E05A4F)" fill-opacity="0.18" stroke="var(--an-red-bar, #E05A4F)" stroke-width="2" stroke-linejoin="round"/>
          ${redPts.map((p, i) => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.5" fill="var(--an-red-bar, #E05A4F)" stroke="var(--panel-bg, #231C17)" stroke-width="1" data-dot-series="red" data-dot-axis="${PENTAGON_AXES[i].id}"/>`).join('')}
        </g>`
      : '';

    const blkPolyHtml = blkPts
      ? `<g class="an-radar-series${animCls}" style="transform-origin:${cx}px ${cy}px">
          <polygon data-series="black" points="${pointsAttr(blkPts)}" fill="var(--an-black-bar, #CBD5E1)" fill-opacity="0.12" stroke="var(--an-black-bar, #CBD5E1)" stroke-width="2" stroke-dasharray="5 3" stroke-linejoin="round"/>
          ${blkPts.map((p, i) => `<path d="${diamondPath(p.x, p.y, 4.2)}" fill="var(--an-black-bar, #CBD5E1)" stroke="var(--panel-bg, #231C17)" stroke-width="1" data-dot-series="black" data-dot-axis="${PENTAGON_AXES[i].id}"/>`).join('')}
        </g>`
      : '';

    // Axis labels + colored dots + 44px touch hit targets (r=22)
    const labelConfigs = [
      { dx: 0, dy: -16, anchor: 'middle' },   // top: Thiên tài
      { dx: 12, dy: 2, anchor: 'start' },     // top-right: Tốt nhất
      { dx: 10, dy: 14, anchor: 'start' },    // bottom-right: Tốt
      { dx: -10, dy: 14, anchor: 'end' },     // bottom-left: Sai lầm
      { dx: -12, dy: 0, anchor: 'end' },      // top-left: Sai lầm / nặng
    ];

    const axesInteractiveHtml = PENTAGON_AXES.map((ax, i) => {
      const tip = polar(cx, cy, R, ANGLES_DEG[i]);
      const cfg = labelConfigs[i];
      const lx = tip.x + cfg.dx;
      const ly = tip.y + cfg.dy;
      const dotR = 3.2;
      const dotX =
        cfg.anchor === 'start'
          ? lx - 7
          : cfg.anchor === 'end'
            ? lx - (ax.lines[0].length * 5.8 + 7)
            : lx - (ax.lines[0].length * 3.1 + 6);
      const textLines = ax.lines
        .map((ln, li) => `<tspan x="${lx.toFixed(1)}" dy="${li === 0 ? 0 : 12.5}">${ln}</tspan>`)
        .join('');
      const colorVar = `var(--an-${ax.id}, ${ax.color})`;
      return `
        <g class="an-radar-axis-hit" data-radar-axis="${ax.id}" data-axis-idx="${i}" tabindex="0" role="button" aria-label="${ax.label}: Đỏ ${data.red.counts[ax.id]} nước (${data.red.shares[ax.id]} %), Đen ${data.black.counts[ax.id]} nước (${data.black.shares[ax.id]} %)">
          <circle cx="${tip.x.toFixed(1)}" cy="${tip.y.toFixed(1)}" r="22" fill="transparent"/>
          <circle cx="${dotX.toFixed(1)}" cy="${(ly - 3.5).toFixed(1)}" r="${dotR}" fill="${colorVar}"/>
          <text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${cfg.anchor}" fill="var(--text-primary, #EADBC4)" font-size="11" font-weight="600" class="an-radar-lbl">${textLines}</text>
        </g>
      `;
    }).join('');

    const ariaSummary = PENTAGON_AXES.map(
      (ax) =>
        `${ax.label}: Đỏ ${data.red.counts[ax.id]} (${data.red.shares[ax.id]}%), Đen ${data.black.counts[ax.id]} (${data.black.shares[ax.id]}%)`
    ).join('; ');

    const srTableRows = PENTAGON_AXES.map(
      (ax) =>
        `<tr><th>${ax.label}</th><td>${data.red.counts[ax.id]} (${data.red.shares[ax.id]}%)</td><td>${data.black.counts[ax.id]} (${data.black.shares[ax.id]}%)</td></tr>`
    ).join('');

    this.root.innerHTML = `
      <svg class="an-radar-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Biểu đồ ngũ giác tỉ lệ nước đi: ${ariaSummary}">
        ${ringsHtml}
        ${spokesHtml}
        ${maxLabelHtml}
        ${blkPolyHtml}
        ${redPolyHtml}
        ${axesInteractiveHtml}
      </svg>
      <div class="an-radar-tip" data-testid="an-radar-tip" aria-live="polite" hidden></div>
      <table class="sr-only">
        <caption>Tỉ lệ nước đi theo từng loại</caption>
        <thead><tr><th>Loại</th><th>Đỏ</th><th>Đen</th></tr></thead>
        <tbody>${srTableRows}</tbody>
      </table>
    `;

    const tipEl = this.root.querySelector('[data-testid="an-radar-tip"]');
    const showAxisTip = (axisId) => {
      const ax = PENTAGON_AXES.find((a) => a.id === axisId);
      if (!ax || !tipEl) return;
      this._activeAxis = axisId;
      const parts = [];
      if (data.hasRed) parts.push(`Đỏ: ${data.red.counts[axisId]} nước (${data.red.shares[axisId]} %)`);
      if (data.hasBlack) parts.push(`Đen: ${data.black.counts[axisId]} nước (${data.black.shares[axisId]} %)`);
      tipEl.textContent = `${ax.label} · ${parts.join(' · ')}`;
      tipEl.hidden = false;
    };

    const hitGroups = [...this.root.querySelectorAll('.an-radar-axis-hit')];
    hitGroups.forEach((g, idx) => {
      g.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this._focusedIdx = idx;
        showAxisTip(g.dataset.radarAxis);
      });
      g.addEventListener('focus', () => {
        this._focusedIdx = idx;
        showAxisTip(g.dataset.radarAxis);
      });
      g.addEventListener('keydown', (ev) => {
        if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') {
          ev.preventDefault();
          const next = (idx + 1) % hitGroups.length;
          hitGroups[next].focus();
        } else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') {
          ev.preventDefault();
          const prev = (idx - 1 + hitGroups.length) % hitGroups.length;
          hitGroups[prev].focus();
        }
      });
    });
  }

  dispose() {
    if (this.root && this.root.parentNode) {
      this.root.parentNode.removeChild(this.root);
    }
  }
}
