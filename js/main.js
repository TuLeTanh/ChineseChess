/**
 * Application bootstrap (< 140 lines):
 * - Loads versioned settings (including persisted theme)
 * - Routes standalone utility pages (?effects ?voices ?sounds ?gallery ?preview)
 * - Mounts the hash router for Lobby, Mode Select, Room/Online, and Game screens
 */
import { getTheme, nextTheme } from './theme.js';
import { SfxManager } from './audio/sfx.js';
import { settingsStore } from './app/settings.js';
import { Router, buildHash } from './app/router.js';
import { createGameScreen } from './screens/gameScreen.js';
import { createLobbyScreen } from './screens/lobbyScreen.js';
import { createModeScreen } from './screens/modeScreen.js';
import { createLibraryScreen } from './screens/libraryScreen.js';
import { createReplayScreen } from './screens/replayScreen.js';
import { openQuickMatchModal, openRoomModal } from './online/onlineModals.js';
import { gameStore } from './storage/gameStore.js';
import {
  mountEffectsPage,
  mountVoicesPage,
  mountSoundsPage,
  mountGalleryOrPreview,
} from './pages/utilityPages.js';

export function applyUiThemeVars(theme) {
  const root = document.documentElement.style;
  const u = theme.ui;
  root.setProperty('--bg-center', u.bgCenter);
  root.setProperty('--bg-edge', u.bgEdge);
  root.setProperty('--panel-bg', u.panelBg);
  root.setProperty('--panel-border', u.panelBorder);
  root.setProperty('--text-primary', u.textPrimary);
  root.setProperty('--text-muted', u.textMuted);
  root.setProperty('--accent-gold', u.accentGold);
  root.setProperty('--danger', u.danger);
  root.setProperty('--btn-bg', u.btnBg);
  root.setProperty('--btn-hover', u.btnHover);
  root.setProperty('--fx-accent', u.fxAccent || u.accentGold);
  root.setProperty('--fx-accent-2', u.fxAccent2 || '#E07A3F');
  root.setProperty('--an-genius', u.anGenius || '#2DD4BF');
  root.setProperty('--an-best', u.anBest || '#4ADE80');
  root.setProperty('--an-good', u.anGood || '#86EFAC');
  root.setProperty('--an-mistake', u.anMistake || '#FB923C');
  root.setProperty('--an-blunder', u.anBlunder || '#F87171');
  root.setProperty('--an-red-bar', u.anRedBar || '#E05A4F');
  root.setProperty('--an-black-bar', u.anBlackBar || '#CBD5E1');
}

async function init() {
  await document.fonts.ready;

  const params = new URLSearchParams(window.location.search);
  const isTestMode = params.has('test');

  // Keep --app-h and --vvh synced globally so modals on every screen react to soft keyboard shrinks
  const syncViewportVars = () => {
    const h = Math.max(1, Math.round(window.innerHeight));
    const vvh = window.visualViewport ? Math.round(window.visualViewport.height) : h;
    document.documentElement.style.setProperty('--app-h', `${h}px`);
    document.documentElement.style.setProperty('--vvh', `${vvh}px`);
  };
  syncViewportVars();
  window.addEventListener('resize', syncViewportVars);
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', syncViewportVars);
    window.visualViewport.addEventListener('scroll', syncViewportVars);
  }

  const initialSettings = settingsStore.get();
  let theme = getTheme(params.get('theme') || initialSettings.theme);
  applyUiThemeVars(theme);

  const appRoot = document.getElementById('app');
  const stage = document.getElementById('board-stage');
  const modalRoot = document.getElementById('modal-root');
  if (!appRoot || !stage) return;

  const sfx = new SfxManager({ testMode: isTestMode });
  sfx.setVolume(initialSettings.audio.volume);
  sfx.setMuted(initialSettings.audio.muted);
  sfx.setVoiceEnabled(initialSettings.audio.voice);
  if (isTestMode) window.__sfx = sfx;

  // Bypass router for standalone utility/preview pages
  if (params.has('effects')) {
    mountEffectsPage(stage, sfx, theme, params, applyUiThemeVars);
    return;
  }
  if (params.has('voices')) {
    await mountVoicesPage(stage, sfx);
    return;
  }
  if (params.has('sounds')) {
    mountSoundsPage(stage, sfx);
    return;
  }
  if (mountGalleryOrPreview(stage, theme, params)) {
    return;
  }

  // Non-blocking storage status banner (shown on IndexedDB fallback or QuotaExceededError)
  const storageBanner = document.createElement('div');
  storageBanner.className = 'storage-status-banner';
  storageBanner.setAttribute('role', 'status');
  storageBanner.hidden = true;
  document.body.appendChild(storageBanner);
  let bannerTimer = null;
  const showStorageBanner = (msg) => {
    storageBanner.textContent = msg;
    storageBanner.hidden = false;
    if (bannerTimer) window.clearTimeout(bannerTimer);
    bannerTimer = window.setTimeout(() => {
      storageBanner.hidden = true;
    }, 6000);
  };
  gameStore.onError = ({ message }) => {
    if (message) showStorageBanner(message);
  };
  if (isTestMode) {
    window.__gameStore = gameStore;
    window.__settingsStore = settingsStore;
  }

  const ctx = {
    testMode: isTestMode,
    modalRoot,
    sfx,
    settingsStore,
    gameStore,
    showStorageBanner,
    getTheme: () => theme,
    setThemeById(id) {
      theme = getTheme(id);
      applyUiThemeVars(theme);
      settingsStore.update((s) => {
        s.theme = theme.id;
      });
      return theme;
    },
    cycleTheme() {
      return this.setThemeById(nextTheme(theme.id).id);
    },
    toggleMute() {
      const muted = sfx.toggleMute();
      settingsStore.update((s) => {
        s.audio.muted = muted;
      });
      return muted;
    },
    toggleVoice() {
      const enabled = sfx.toggleVoice();
      settingsStore.update((s) => {
        s.audio.voice = enabled;
      });
      return enabled;
    },
    setVolume(vol) {
      sfx.setVolume(vol);
      settingsStore.update((s) => {
        s.audio.volume = sfx.getVolume();
      });
    },
    resolveOnlineHttpBase() {
      const custom = (settingsStore.get().online.serverUrl || '').trim();
      if (custom) {
        return custom.replace(/^ws:/i, 'http:').replace(/^wss:/i, 'https:').replace(/\/+$/, '');
      }
      const loc = window.location;
      const host = loc.hostname;
      if (host === 'localhost' || host === '127.0.0.1' || /^192\.168\.|^10\.|^172\.(1[6-9]|2\d|3[01])\./.test(host)) {
        return loc.port === '8787' ? loc.origin : `${loc.protocol}//${host}:8787`;
      }
      return loc.origin;
    },
    async probeOnline() {
      const candidates = [];
      const custom = (settingsStore.get().online.serverUrl || '').trim();
      if (custom) {
        candidates.push(custom.replace(/^ws:/i, 'http:').replace(/^wss:/i, 'https:').replace(/\/+$/, ''));
      } else {
        candidates.push(window.location.origin);
        const host = window.location.hostname;
        if (window.location.port !== '8787' && (host === 'localhost' || host === '127.0.0.1')) {
          candidates.push(`${window.location.protocol}//${host}:8787`);
        }
      }
      for (const base of candidates) {
        const ctrl = new AbortController();
        const tid = window.setTimeout(() => ctrl.abort(), 2000);
        const t0 = performance.now();
        try {
          const resp = await fetch(`${base}/api/online/info`, { signal: ctrl.signal });
          window.clearTimeout(tid);
          if (resp.ok) {
            const data = await resp.json();
            if (data && data.ok) {
              return { ...data, base, latencyMs: Math.round(performance.now() - t0) };
            }
          }
        } catch {
          window.clearTimeout(tid);
        }
      }
      return { ok: false, latencyMs: null, players: 0, onlineCount: 0 };
    },
    openQuickMatchModal(game, onlineInfo) {
      openQuickMatchModal(ctx, game, onlineInfo);
    },
    openRoomModal(game, prefillCode, onlineInfo) {
      openRoomModal(ctx, game, prefillCode, onlineInfo);
    },
  };

  // Legacy query-param compatibility (?mode=pvp|ai or ?fen=... without a hash)
  if (!window.location.hash && (params.has('mode') || params.has('fen'))) {
    const legacyMode = params.get('mode') === 'ai' ? 'ai' : 'local';
    const q = {};
    for (const k of ['side', 'level', 'engine', 'fen']) {
      if (params.has(k)) q[k] = params.get(k);
    }
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${buildHash(`/play/cotuong/${legacyMode}`, q)}`);
  }

  const router = new Router({
    container: appRoot,
    testMode: isTestMode,
    screens: {
      lobby: () => createLobbyScreen(ctx),
      mode: () => createModeScreen(ctx),
      online: () => createModeScreen(ctx),
      room: () => createModeScreen(ctx),
      join: () => createModeScreen(ctx),
      library: () => createLibraryScreen(ctx),
      replay: () => createReplayScreen(ctx),
      play: (route) => (route.mode === 'review' ? createReplayScreen(ctx) : createGameScreen(ctx)),
    },
  });
  ctx.router = router;
  router.start();
}

init();
