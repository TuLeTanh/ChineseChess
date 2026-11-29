/**
 * Phase B3 Pure Unit Tests for Layout Tiers, Board Sizing, Sheet Heights, and Deeper Settings.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  computeLayoutMode,
  computeTier,
  computeBoardRect,
  sheetHeights,
} from '../../js/ui/touchMath.js';
import { createDefaultSettings, normalizeSettings } from '../../js/app/settings.js';
import { isFakeEngineEnabled } from '../../js/analysis/deeperLook.js';

const devicesJson = JSON.parse(
  fs.readFileSync(path.resolve('tests/layout/devices.json'), 'utf8')
);

test('B3.1 computeTier exact boundary checks', () => {
  // stack: xs (<360), sm (360..599), md (>=600)
  assert.equal(computeTier(359, 640, 'stack'), 'xs');
  assert.equal(computeTier(360, 640, 'stack'), 'sm');
  assert.equal(computeTier(599, 800, 'stack'), 'sm');
  assert.equal(computeTier(600, 800, 'stack'), 'md');
  assert.equal(computeTier(744, 1133, 'stack'), 'md');

  // side: short (h < 420), std (h >= 420)
  assert.equal(computeTier(844, 419, 'side'), 'short');
  assert.equal(computeTier(844, 420, 'side'), 'std');
  assert.equal(computeTier(900, 700, 'side'), 'std');

  // desktop: std (w < 1600), wide (w >= 1600)
  assert.equal(computeTier(960, 600, 'desktop'), 'std');
  assert.equal(computeTier(1599, 900, 'desktop'), 'std');
  assert.equal(computeTier(1600, 900, 'desktop'), 'wide');
  assert.equal(computeTier(2560, 1440, 'desktop'), 'wide');
});

test('B3.2 computeLayoutMode expected table across representative and boundary sizes', () => {
  const expected = [
    [900, 700, 'side'],
    [959, 700, 'side'],
    [960, 600, 'desktop'],
    [960, 560, 'side'],
    [700, 700, 'stack'],
    [1280, 500, 'side'],
    [1180, 820, 'desktop'],
    [744, 1133, 'stack'],
    [800, 600, 'side'],
    [600, 800, 'stack'],
    [390, 844, 'stack'],
    [844, 390, 'side'],
    [1024, 1366, 'desktop'],
  ];
  for (const [w, h, mode] of expected) {
    assert.equal(computeLayoutMode(w, h), mode, `${w}x${h} -> ${mode}`);
  }
});

test('B3.3 computeBoardRect invariants over EVERY device in tests/layout/devices.json', () => {
  for (const dev of devicesJson.devices) {
    const mode = computeLayoutMode(dev.w, dev.h);
    const safe = dev.safe || [0, 0, 0, 0];
    const chrome = {
      safeTop: safe[0],
      safeRight: safe[1],
      safeBottom: safe[2],
      safeLeft: safe[3],
    };
    const rect = computeBoardRect(mode, dev.w, dev.h, chrome);
    assert.ok(rect.width > 0 && rect.height > 0, `${dev.id}: positive board dims`);
    assert.ok(rect.width <= dev.w - safe[1] - safe[3] + 1, `${dev.id}: board width within viewport`);
    assert.ok(rect.height <= dev.h - safe[0] - safe[2] + 1, `${dev.id}: board height within viewport`);

    if (mode === 'side') {
      assert.ok(
        rect.width + (rect.panelWidth || 0) <= dev.w - safe[1] - safe[3] + 1,
        `${dev.id} (side): board(${rect.width.toFixed(1)}) + panel(${rect.panelWidth}) <= availW(${dev.w - safe[1] - safe[3]})`
      );
    }
    if (dev.id === 'se1') {
      // Disc diameter at 320 wide with compact viewBox (904x1004)
      const cRect = computeBoardRect('stack', 320, 568, { aspect: 904 / 1004 });
      const discPx = (86 / 904) * cRect.width;
      assert.ok(discPx >= 29.5, `se1 disc diameter ${discPx.toFixed(1)} >= 30px`);
    }
  }
});

test('B3.4 sheetHeights returns content-sized half height and valid peek/full', () => {
  // Normal phone 390x844, boardBottom=560 -> free below board = 284
  const h1 = sheetHeights('stack', 'sm', 240, 844, 560);
  assert.equal(h1.peek, 72);
  assert.equal(h1.half, 240);
  assert.equal(h1.full, Math.round(844 * 0.92 - 44));

  // Content taller than free space -> clamped to viewportH - boardBottom
  const h2 = sheetHeights('stack', 'sm', 360, 844, 560);
  assert.equal(h2.half, 284);

  // Tight phone where viewportH - boardBottom < 160 -> minimum 160 px
  const h3 = sheetHeights('stack', 'xs', 200, 568, 460);
  assert.equal(h3.half, 160);
});

test('B3.5 settings.analysis.deeper defaults, tolerant validation & __fakeEngine ?test guard', () => {
  const def = createDefaultSettings();
  assert.deepEqual(def.analysis.deeper, { n: 1, show: false });

  const bad = normalizeSettings({ analysis: { deeper: { n: 99, show: 'nope' } } });
  assert.deepEqual(bad.analysis.deeper, { n: 5, show: false });

  const badLow = normalizeSettings({ analysis: { deeper: { n: -3, show: true } } });
  assert.deepEqual(badLow.analysis.deeper, { n: 1, show: true });

  // Fake engine must NEVER be active when ?test is absent
  assert.equal(isFakeEngineEnabled({ search: '', fakeFlag: true }), false);
  assert.equal(isFakeEngineEnabled({ search: '?test', fakeFlag: false }), false);
  assert.equal(isFakeEngineEnabled({ search: '?test', fakeFlag: true }), true);
});
