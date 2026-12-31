/**
 * Application entry point: loads local catalog, initializes store, renderer, and UI modules.
 */

import { loadCatalog } from './data/catalog.js?v=ar15';
import { createStore, SPEED_PRESETS } from './state/store.js?v=ar15';
import { createSoundEngine } from './audio/soundEngine.js?v=ar15';
import { createSkyRenderer, resolveTargetHorizontal } from './render/skyCanvas.js?v=ar15';
import { initControls } from './ui/controls.js?v=ar15';
import { initInfoCard } from './ui/infoCard.js?v=ar15';
import { initHighlightModal } from './ui/highlightModal.js?v=ar15';
import { initOrreryModal } from './ui/orreryModal.js?v=ar15';
import { initConstellation3dModal } from './ui/constellation3dModal.js?v=ar15';
import { initSearchNav } from './ui/searchNav.js?v=ar15';
import { initGyroController } from './ui/gyro.js?v=ar15';
import { initARController } from './ui/arController.js?v=ar15';

function createToast() {
  const el = document.getElementById('toast');
  let timer = null;
  return (message, duration = 2600) => {
    if (!el) return;
    el.textContent = message;
    el.classList.remove('hidden');
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      el.classList.add('hidden');
    }, duration);
  };
}

async function bootstrap() {
  const overlay = document.getElementById('loading-overlay');
  const canvas = document.getElementById('sky-canvas');
  const gyroBtn = document.getElementById('btn-gyro');
  const arVideo = document.getElementById('ar-video');
  const controlPanel = document.getElementById('control-panel');
  const togglePanelBtn = document.getElementById('toggle-panel-btn');
  const showToast = createToast();

  try {
    const catalog = await loadCatalog();
    const tokyo = catalog.cityById.get('tokyo') || catalog.cities[0];
    const store = createStore(tokyo);
    const soundEngine = createSoundEngine();
    const gyro = gyroBtn ? initGyroController(store, gyroBtn, showToast) : { disable() {}, toggle() {}, supported: false };
    const arController = initARController(store, gyro, arVideo, showToast, () => {
      if (controlPanel) controlPanel.classList.add('collapsed');
      if (togglePanelBtn) togglePanelBtn.setAttribute('aria-expanded', 'false');
    });
    const renderer = createSkyRenderer(
      canvas,
      catalog,
      store,
      () => gyro.disable(true),
      () => soundEngine.playMeteorSparkle(),
      (note) => soundEngine.playMusicBoxNote(note)
    );
    const highlightModal = initHighlightModal(store, catalog, showToast);
    const orreryModal = initOrreryModal(store, showToast, renderer, catalog);
    const con3dModal = initConstellation3dModal(store, catalog, showToast);
    const searchNav = initSearchNav(store, catalog, renderer, showToast);

    initControls(store, catalog, showToast, highlightModal, arController, gyro, searchNav, renderer, orreryModal, con3dModal);
    initInfoCard(
      store,
      catalog,
      (target) => {
        const cur = store.getState();
        if ((cur.ar && cur.ar.active) || cur.gyroEnabled) {
          store.setSelection(null);
        }
        searchNav.navigateToTarget(target);
      },
      (transitJd, target) => {
        store.setPlayback({ playing: false });
        store.setJD(transitJd, 'time');
        const h = resolveTargetHorizontal(target, store.getState(), catalog);
        if (h) {
          renderer.flyTo(h.az, Math.max(8, Math.min(84, h.alt)), h.targetFov || 54, 700);
        }
        showToast(`「${target.label}」がいちばん高くなる南中時刻へ移動しました`);
      },
      (planetId) => {
        orreryModal.open(planetId);
      },
      (conId) => {
        con3dModal.open(conId);
      }
    );

    // Sync Web Audio engine with environment & selection state changes
    let prevSoundOn = store.getState().environment.soundEnabled;
    let prevMusicBoxOn = Boolean(store.getState().environment.starMusicBox);
    let prevSoundVol = store.getState().environment.soundVolume;
    store.subscribe((state, reason) => {
      if (reason === 'environment') {
        const nextVol = state.environment.soundVolume ?? 45;
        if (nextVol !== prevSoundVol) {
          prevSoundVol = nextVol;
          soundEngine.setVolume(nextVol / 100);
        }
        if (state.environment.soundEnabled !== prevSoundOn) {
          prevSoundOn = state.environment.soundEnabled;
          soundEngine.setVolume(nextVol / 100);
          soundEngine.setEnabled(prevSoundOn);
        }
        const nextMusicBoxOn = Boolean(state.environment.starMusicBox);
        if (nextMusicBoxOn !== prevMusicBoxOn) {
          prevMusicBoxOn = nextMusicBoxOn;
          soundEngine.setVolume(nextVol / 100);
          soundEngine.setMusicBoxEnabled(nextMusicBoxOn);
        }
      } else if (reason === 'selection' && state.selection) {
        soundEngine.playSelectionChime(state.selection, catalog);
      }
    });

    if (overlay) {
      overlay.classList.add('hidden');
    }

    let lastFrameMs = performance.now();
    let lastNavHudMs = 0;
    function frame(nowMs) {
      const dtSec = Math.min((nowMs - lastFrameMs) / 1000, 0.25);
      lastFrameMs = nowMs;

      const state = store.getState();
      if (state.playback.playing && dtSec > 0) {
        const speed = SPEED_PRESETS[state.playback.speedKey] || SPEED_PRESETS.hour;
        const nextJd = state.jd + state.playback.direction * speed.daysPerSec * dtSec;
        store.setJD(nextJd, 'playback-tick');
      }

      renderer.render(nowMs);
      if (state.navTarget && nowMs - lastNavHudMs > 120) {
        lastNavHudMs = nowMs;
        searchNav.updateGuideHUD();
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  } catch (err) {
    console.error(err);
    if (overlay) {
      overlay.innerHTML = '';
      const card = document.createElement('div');
      card.className = 'loading-card';
      const msg = document.createElement('p');
      msg.textContent = '星空データの読み込みに失敗しました。ローカルサーバー経由で開いてください。';
      const detail = document.createElement('p');
      detail.style.fontSize = '11px';
      detail.textContent = String(err.message || err);
      card.appendChild(msg);
      card.appendChild(detail);
      overlay.appendChild(card);
    }
  }
}

bootstrap();
