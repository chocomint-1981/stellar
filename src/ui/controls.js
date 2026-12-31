/**
 * Collapsible control panel, HUD updates, presets, GPS geolocation,
 * environment settings, event jumps, and playback controls.
 */

import {
  dateToJD,
  ymdToJD,
  jdToLST,
  jdToLocalCivil,
  precessEquatorial,
  equatorialToHorizontal,
  daysInMonth,
  dayOfYearToMonthDay,
  isLeapYear,
  clamp,
  azimuthToCompassJa,
  formatTzOffset
} from '../astro/coords.js';
import {
  getSunHorizontal,
  getMoonHorizontal,
  getISSOrbitState,
  findNextLunarPhase,
  METEOR_SHOWERS,
  getNextMeteorShowerJD,
  VIEW_PLANET_META
} from '../astro/solarSystem.js';
import { resolveTargetHorizontal } from '../render/skyCanvas.js?v=ar15';

function pad2(n) {
  return String(Math.floor(n)).padStart(2, '0');
}

function lightPollutionLabel(val) {
  if (val <= 12) return `満天の星 (${val})`;
  if (val <= 38) return `郊外 (${val})`;
  if (val <= 68) return `市街地 (${val})`;
  return `都会の空 (${val})`;
}

export function initControls(store, catalog, showToast, highlightModal, arController, gyro, searchNav, renderer, orreryModal, con3dModal) {
  const el = {
    hudDatetime: document.getElementById('hud-datetime'),
    hudLocation: document.getElementById('hud-location'),
    hudSkyPhase: document.getElementById('hud-sky-phase'),
    hudMoonAge: document.getElementById('hud-moon-age'),
    hudCamera: document.getElementById('hud-camera'),
    hudSoundBtn: document.getElementById('hud-sound-btn'),

    panel: document.getElementById('control-panel'),
    togglePanelBtn: document.getElementById('toggle-panel-btn'),
    closePanelBtn: document.getElementById('close-panel-btn'),

    quickZoomIn: document.getElementById('quick-zoom-in'),
    quickZoomOut: document.getElementById('quick-zoom-out'),
    quickResetView: document.getElementById('quick-reset-view'),
    quickNow: document.getElementById('quick-now'),
    quickTonight: document.getElementById('quick-tonight'),
    quickGyro: document.getElementById('quick-gyro'),
    quickAr: document.getElementById('quick-ar'),
    quickHighlight: document.getElementById('quick-highlight'),

    btnOpenHighlight: document.getElementById('btn-open-highlight'),
    btnOpenOrrery: document.getElementById('btn-open-orrery'),
    btnOpenCon3d: document.getElementById('btn-open-con3d'),
    offEarthBanner: document.getElementById('off-earth-banner'),
    offEarthLabel: document.getElementById('off-earth-label'),
    btnReturnEarth: document.getElementById('btn-return-earth'),
    toggleStarTrails: document.getElementById('toggle-star-trails'),
    trailControlsBox: document.getElementById('trail-controls-box'),
    sliderTrailHours: document.getElementById('slider-trail-hours'),
    sliderTrailHoursVal: document.getElementById('slider-trail-hours-val'),
    btnSaveTrails: document.getElementById('btn-save-trails'),
    btnGyro: document.getElementById('btn-gyro'),
    btnArMode: document.getElementById('btn-ar-mode'),
    arHudBar: document.getElementById('ar-hud-bar'),
    arVideo: document.getElementById('ar-video'),
    arAzOffset: document.getElementById('ar-az-offset'),
    arAzOffsetVal: document.getElementById('ar-az-offset-val'),
    arVideoOpacity: document.getElementById('ar-video-opacity'),
    arVideoOpacityVal: document.getElementById('ar-video-opacity-val'),
    arGyroBtn: document.getElementById('ar-gyro-btn'),
    arAzReset: document.getElementById('ar-az-reset'),
    arGpsBtn: document.getElementById('ar-gps-btn'),
    arExitBtn: document.getElementById('ar-exit-btn'),

    inputYear: document.getElementById('input-year'),
    inputMonth: document.getElementById('input-month'),
    inputDay: document.getElementById('input-day'),
    inputTime: document.getElementById('input-time'),
    btnApplyDatetime: document.getElementById('btn-apply-datetime'),
    btnNow: document.getElementById('btn-now'),
    btnTonight: document.getElementById('btn-tonight'),

    presetLabelInput: document.getElementById('preset-label-input'),
    btnSavePreset: document.getElementById('btn-save-preset'),
    presetList: document.getElementById('preset-list'),

    sliderTime: document.getElementById('slider-time'),
    sliderTimeVal: document.getElementById('slider-time-val'),
    sliderDay: document.getElementById('slider-day'),
    sliderDayVal: document.getElementById('slider-day-val'),
    sliderYear: document.getElementById('slider-year'),
    sliderYearVal: document.getElementById('slider-year-val'),

    btnRev: document.getElementById('btn-rev'),
    btnPlayPause: document.getElementById('btn-play-pause'),
    btnFwd: document.getElementById('btn-fwd'),
    selectSpeed: document.getElementById('select-speed'),

    sliderLightPollution: document.getElementById('slider-light-pollution'),
    sliderLightPollutionVal: document.getElementById('slider-light-pollution-val'),
    selectTheme: document.getElementById('select-theme'),
    toggleAutoHide: document.getElementById('toggle-auto-hide'),
    toggleNightVision: document.getElementById('toggle-night-vision'),
    toggleSound: document.getElementById('toggle-sound'),
    toggleMusicBox: document.getElementById('toggle-music-box'),
    sliderSoundVolume: document.getElementById('slider-sound-volume'),
    sliderSoundVolumeVal: document.getElementById('slider-sound-volume-val'),

    btnJumpFullMoon: document.getElementById('btn-jump-full-moon'),
    btnJumpNewMoon: document.getElementById('btn-jump-new-moon'),
    btnJumpQuad: document.getElementById('btn-jump-quadrantids'),
    btnJumpPers: document.getElementById('btn-jump-perseids'),
    btnJumpOrio: document.getElementById('btn-jump-orionids'),
    btnJumpGemi: document.getElementById('btn-jump-geminids'),
    btnJumpThuban: document.getElementById('btn-jump-thuban'),
    btnJumpVega: document.getElementById('btn-jump-vega'),

    selectCity: document.getElementById('select-city'),
    inputLat: document.getElementById('input-lat'),
    inputLon: document.getElementById('input-lon'),
    btnApplyLatLon: document.getElementById('btn-apply-latlon'),
    btnGps: document.getElementById('btn-gps'),
    locationTzHint: document.getElementById('location-tz-hint'),

    toggleConstellationLines: document.getElementById('toggle-constellation-lines'),
    toggleConstellationNames: document.getElementById('toggle-constellation-names'),
    toggleStarNames: document.getElementById('toggle-star-names'),
    toggleHorizon: document.getElementById('toggle-horizon'),
    toggleEqGrid: document.getElementById('toggle-eq-grid'),
    toggleEclGrid: document.getElementById('toggle-ecl-grid'),
    togglePlanets: document.getElementById('toggle-planets'),
    toggleMilkyWay: document.getElementById('toggle-milky-way'),
    toggleNebulae: document.getElementById('toggle-nebulae'),
    toggleNebulaNames: document.getElementById('toggle-nebula-names'),
    toggleShootingStars: document.getElementById('toggle-shooting-stars'),
    togglePrecession: document.getElementById('toggle-precession')
  };

  // Auto-hide HUD & floating dock after 4 seconds of inactivity (immersive mode)
  const AUTO_HIDE_DELAY_MS = 4000;
  let autoHideTimer = null;
  let lastMouseWakeMs = 0;

  function shouldKeepUIVisible() {
    const state = store.getState();
    if (!state.environment.autoHideUI) return true;
    if (!el.panel.classList.contains('collapsed')) return true;
    if (state.selection) return true;
    if (highlightModal && highlightModal.isOpen()) return true;
    if (orreryModal && orreryModal.isOpen()) return true;
    if (con3dModal && con3dModal.isOpen()) return true;
    if (searchNav && searchNav.isOpen()) return true;
    const ae = document.activeElement;
    if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'SELECT' || ae.tagName === 'TEXTAREA')) return true;
    return false;
  }

  function wakeUI() {
    document.body.classList.remove('ui-auto-hidden');
    if (autoHideTimer) {
      clearTimeout(autoHideTimer);
      autoHideTimer = null;
    }
    if (shouldKeepUIVisible()) return;
    autoHideTimer = setTimeout(() => {
      if (!shouldKeepUIVisible()) {
        document.body.classList.add('ui-auto-hidden');
      }
    }, AUTO_HIDE_DELAY_MS);
  }

  window.addEventListener('pointerdown', wakeUI, { passive: true });
  window.addEventListener('touchstart', wakeUI, { passive: true });
  window.addEventListener('wheel', wakeUI, { passive: true });
  window.addEventListener('keydown', wakeUI, { passive: true });
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const now = performance.now();
    if (now - lastMouseWakeMs > 280) {
      lastMouseWakeMs = now;
      wakeUI();
    }
  }, { passive: true });

  function setPanelCollapsed(collapsed) {
    el.panel.classList.toggle('collapsed', collapsed);
    el.togglePanelBtn.setAttribute('aria-expanded', String(!collapsed));
    el.togglePanelBtn.classList.toggle('active', !collapsed);
    wakeUI();
  }
  if (window.innerWidth <= 768) {
    setPanelCollapsed(true);
  } else {
    el.togglePanelBtn.classList.add('active');
  }

  el.togglePanelBtn.addEventListener('click', () => {
    setPanelCollapsed(!el.panel.classList.contains('collapsed'));
  });
  el.closePanelBtn.addEventListener('click', () => setPanelCollapsed(true));

  // Panel category tabs
  const panelTabs = el.panel.querySelectorAll('.panel-tab');
  const panelPanes = el.panel.querySelectorAll('.panel-tab-pane');
  const panelScroll = el.panel.querySelector('.panel-scroll');
  for (const tab of panelTabs) {
    tab.addEventListener('click', () => {
      const target = tab.dataset.tab;
      for (const t of panelTabs) {
        const isActive = t === tab;
        t.classList.toggle('active', isActive);
        t.setAttribute('aria-selected', String(isActive));
      }
      for (const pane of panelPanes) {
        pane.classList.toggle('hidden', pane.dataset.pane !== target);
      }
      if (panelScroll) panelScroll.scrollTop = 0;
    });
  }

  // Populate city dropdown
  const jpGroup = document.createElement('optgroup');
  jpGroup.label = '日本';
  const worldGroup = document.createElement('optgroup');
  worldGroup.label = '海外';
  for (const city of catalog.cities) {
    const opt = document.createElement('option');
    opt.value = city.id;
    opt.textContent = city.region === 'japan' ? city.nameJa : `${city.nameJa}（${city.countryJa}）`;
    if (city.region === 'japan') jpGroup.appendChild(opt);
    else worldGroup.appendChild(opt);
  }
  const customOpt = document.createElement('option');
  customOpt.value = 'custom';
  customOpt.textContent = 'カスタム地点（手動／GPS）';
  el.selectCity.appendChild(jpGroup);
  el.selectCity.appendChild(worldGroup);
  el.selectCity.appendChild(customOpt);

  // Highlight modal & Orrery triggers
  el.quickHighlight.addEventListener('click', () => highlightModal.open());
  el.btnOpenHighlight.addEventListener('click', () => highlightModal.open());
  if (el.btnOpenOrrery && orreryModal) {
    el.btnOpenOrrery.addEventListener('click', () => orreryModal.open());
  }
  if (el.btnOpenCon3d && con3dModal) {
    el.btnOpenCon3d.addEventListener('click', () => {
      const sel = store.getState().selection;
      const conId = sel && sel.type === 'constellation'
        ? sel.id
        : (sel && sel.type === 'star' ? (catalog.starById.get(sel.id)?.con || 'Ori') : 'Ori');
      con3dModal.open(conId);
    });
  }
  if (el.btnReturnEarth) {
    el.btnReturnEarth.addEventListener('click', () => {
      store.setViewPlanet('earth');
      if (renderer && renderer.flyTo) renderer.flyTo(180, 35, 78, 650);
      showToast('🌍 地球の観測地へ戻りました');
    });
  }

  // Star trails controls
  if (el.toggleStarTrails) {
    el.toggleStarTrails.addEventListener('change', () => {
      const on = el.toggleStarTrails.checked;
      store.setLayer('starTrails', on);
      showToast(on ? '星の軌跡（スタートレイル）ON：時間再生すると回る軌跡が楽しめます' : '星の軌跡 OFF');
    });
  }
  if (el.sliderTrailHours) {
    el.sliderTrailHours.addEventListener('input', () => {
      store.setEnvironment({ trailHours: parseFloat(el.sliderTrailHours.value) || 3.0 });
    });
  }
  if (el.btnSaveTrails) {
    el.btnSaveTrails.addEventListener('click', () => {
      if (renderer && renderer.exportSnapshotPNG) {
        renderer.exportSnapshotPNG(store.getState());
        showToast('現在の星空をPNG画像で保存しました');
      }
    });
  }

  // AR Mode triggers & calibration bar
  function requestGps() {
    if (!navigator.geolocation) {
      showToast('お使いの環境はGPS位置情報に対応していません');
      return;
    }
    el.btnGps.disabled = true;
    el.btnGps.textContent = '取得中…';
    if (el.arGpsBtn) el.arGpsBtn.disabled = true;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        el.btnGps.disabled = false;
        el.btnGps.textContent = '現在地 (GPS)';
        if (el.arGpsBtn) el.arGpsBtn.disabled = false;
        const { latitude, longitude } = pos.coords;
        store.setObserver({
          cityId: 'custom',
          name: `現在地 (${latitude.toFixed(2)}°, ${longitude.toFixed(2)}°)`,
          lat: latitude,
          lon: longitude,
          tzOffset: -new Date().getTimezoneOffset()
        });
        showToast('現在地の座標を取得しました');
      },
      (err) => {
        el.btnGps.disabled = false;
        el.btnGps.textContent = '現在地 (GPS)';
        if (el.arGpsBtn) el.arGpsBtn.disabled = false;
        showToast(err.code === 1 ? '位置情報の利用が許可されませんでした' : '現在地を取得できませんでした');
      },
      { enableHighAccuracy: false, timeout: 10000 }
    );
  }

  // Gyro quick toggles (synced with panel #btn-gyro)
  function toggleGyro() {
    if (gyro && gyro.toggle) {
      gyro.toggle();
    } else {
      showToast('ジャイロ連動はスマホ・タブレットのブラウザで利用できます', 3200);
    }
  }
  if (el.quickGyro) el.quickGyro.addEventListener('click', toggleGyro);
  if (el.arGyroBtn) el.arGyroBtn.addEventListener('click', toggleGyro);

  if (arController) {
    if (el.quickAr) el.quickAr.addEventListener('click', () => arController.toggleAR());
    if (el.btnArMode) el.btnArMode.addEventListener('click', () => arController.toggleAR());
    if (el.arExitBtn) el.arExitBtn.addEventListener('click', () => arController.stopAR(false));
  }
  if (el.arAzOffset) {
    el.arAzOffset.addEventListener('input', () => {
      store.setAR({ azOffsetDeg: parseInt(el.arAzOffset.value, 10) || 0 });
    });
  }
  if (el.arAzReset) {
    el.arAzReset.addEventListener('click', () => store.setAR({ azOffsetDeg: 0 }));
  }
  if (el.arVideoOpacity) {
    el.arVideoOpacity.addEventListener('input', () => {
      store.setAR({ videoOpacity: parseInt(el.arVideoOpacity.value, 10) || 85 });
    });
  }
  if (el.arGpsBtn) el.arGpsBtn.addEventListener('click', requestGps);

  // Quick action helpers
  function jumpToNow() {
    store.setPlayback({ playing: false });
    store.setJD(dateToJD(new Date()));
    showToast('現在時刻に移動しました');
  }

  function jumpToTonight21() {
    const state = store.getState();
    const local = jdToLocalCivil(dateToJD(new Date()), state.tzOffset);
    store.setPlayback({ playing: false });
    store.setLocalDateTime({ year: local.year, month: local.month, day: local.day, hour: 21, minute: 0, second: 0 });
    showToast('今夜 21:00 の空に移動しました');
  }

  el.quickZoomIn.addEventListener('click', () => store.setCamera({ fov: store.getState().camera.fov * 0.82 }));
  el.quickZoomOut.addEventListener('click', () => store.setCamera({ fov: store.getState().camera.fov * 1.22 }));
  el.quickResetView.addEventListener('click', () => store.setCamera({ az: 180, alt: 35, fov: 78 }));
  el.quickNow.addEventListener('click', jumpToNow);
  el.quickTonight.addEventListener('click', jumpToTonight21);
  el.btnNow.addEventListener('click', jumpToNow);
  el.btnTonight.addEventListener('click', jumpToTonight21);

  // Direct datetime apply (supports -5000..15000 for precession)
  el.btnApplyDatetime.addEventListener('click', () => {
    const year = clamp(parseInt(el.inputYear.value, 10) || 2026, -5000, 15000);
    const month = clamp(parseInt(el.inputMonth.value, 10) || 1, 1, 12);
    const day = clamp(parseInt(el.inputDay.value, 10) || 1, 1, daysInMonth(year, month));
    const [hhStr, mmStr] = (el.inputTime.value || '21:00').split(':');
    const hour = clamp(parseInt(hhStr, 10) || 0, 0, 23);
    const minute = clamp(parseInt(mmStr, 10) || 0, 0, 59);

    store.setPlayback({ playing: false });
    store.setLocalDateTime({ year, month, day, hour, minute, second: 0 });
    showToast(`${year}年${month}月${day}日 ${pad2(hour)}:${pad2(minute)} に移動しました`);
  });

  // Sliders
  el.sliderTime.addEventListener('input', () => {
    const state = store.getState();
    const local = jdToLocalCivil(state.jd, state.tzOffset);
    const mins = parseInt(el.sliderTime.value, 10);
    store.setLocalDateTime({ year: local.year, month: local.month, day: local.day, hour: Math.floor(mins / 60), minute: mins % 60, second: 0 });
  });

  el.sliderDay.addEventListener('input', () => {
    const state = store.getState();
    const local = jdToLocalCivil(state.jd, state.tzOffset);
    const { month, day } = dayOfYearToMonthDay(local.year, parseInt(el.sliderDay.value, 10));
    store.setLocalDateTime({ year: local.year, month, day, hour: local.hour, minute: local.minute, second: local.second });
  });

  el.sliderYear.addEventListener('input', () => {
    const state = store.getState();
    const local = jdToLocalCivil(state.jd, state.tzOffset);
    const year = parseInt(el.sliderYear.value, 10);
    store.setLocalDateTime({ year, month: local.month, day: Math.min(local.day, daysInMonth(year, local.month)), hour: local.hour, minute: local.minute, second: local.second });
  });

  // Playback buttons & speed
  el.btnPlayPause.addEventListener('click', () => store.setPlayback({ playing: !store.getState().playback.playing }));
  el.btnRev.addEventListener('click', () => store.setPlayback({ direction: -1, playing: true }));
  el.btnFwd.addEventListener('click', () => store.setPlayback({ direction: 1, playing: true }));
  el.selectSpeed.addEventListener('change', () => store.setPlayback({ speedKey: el.selectSpeed.value }));

  // Environment controls
  const THEME_LABELS = {
    liquidGlass: 'リキッドグラス',
    airglow: 'シネマティック・エアグロー',
    mirrorLake: 'ミラーレイク・フロスト'
  };
  if (el.selectTheme) {
    el.selectTheme.addEventListener('change', () => {
      const nextTheme = el.selectTheme.value;
      store.setTheme(nextTheme);
      showToast(`テーマを「${THEME_LABELS[nextTheme] || nextTheme}」に切り替えました`);
    });
  }
  el.sliderLightPollution.addEventListener('input', () => {
    store.setEnvironment({ lightPollution: parseInt(el.sliderLightPollution.value, 10) });
  });
  if (el.toggleAutoHide) {
    el.toggleAutoHide.addEventListener('change', () => {
      const on = el.toggleAutoHide.checked;
      store.setEnvironment({ autoHideUI: on });
      wakeUI();
      showToast(on ? 'UIの自動非表示 ON（4秒操作しないと隠れます）' : 'UIを常に表示します');
    });
  }
  el.toggleNightVision.addEventListener('change', () => {
    store.setEnvironment({ nightVision: el.toggleNightVision.checked });
    showToast(el.toggleNightVision.checked ? 'ナイトビジョン（赤色）モードON' : 'ナイトビジョンモードOFF');
  });

  function toggleSoundState(nextOn) {
    store.setEnvironment({ soundEnabled: nextOn });
    showToast(nextOn ? 'ガラス音・月の光BGM ON' : 'サウンド OFF');
  }
  if (el.toggleSound) {
    el.toggleSound.addEventListener('change', () => toggleSoundState(el.toggleSound.checked));
  }
  if (el.toggleMusicBox) {
    el.toggleMusicBox.addEventListener('change', () => {
      const on = el.toggleMusicBox.checked;
      store.setEnvironment({ starMusicBox: on });
      showToast(on ? '♪ 星空オルゴール ON（星が中央線を通ると音を奏でます）' : '星空オルゴール OFF');
    });
  }
  if (el.hudSoundBtn) {
    el.hudSoundBtn.addEventListener('click', () => toggleSoundState(!store.getState().environment.soundEnabled));
  }
  if (el.sliderSoundVolume) {
    el.sliderSoundVolume.addEventListener('input', () => {
      store.setEnvironment({ soundVolume: parseInt(el.sliderSoundVolume.value, 10) });
    });
  }

  // Event jump buttons
  function jumpToLunarPhase(targetElong, label) {
    const state = store.getState();
    const targetJd = findNextLunarPhase(state.jd, targetElong);
    const local = jdToLocalCivil(targetJd, state.tzOffset);
    store.setPlayback({ playing: false });
    store.setJD(targetJd);
    store.setSelection({ type: 'moon', id: 'moon' });
    showToast(`${label}: ${local.year}/${pad2(local.month)}/${pad2(local.day)} ${pad2(local.hour)}:${pad2(local.minute)}`);
  }

  el.btnJumpFullMoon.addEventListener('click', () => jumpToLunarPhase(180, '次の満月'));
  el.btnJumpNewMoon.addEventListener('click', () => jumpToLunarPhase(0, '次の新月'));

  const showerBtnMap = [
    [el.btnJumpQuad, 'quadrantids'],
    [el.btnJumpPers, 'perseids'],
    [el.btnJumpOrio, 'orionids'],
    [el.btnJumpGemi, 'geminids']
  ];
  for (const [btn, sid] of showerBtnMap) {
    btn.addEventListener('click', () => {
      const sh = METEOR_SHOWERS.find((x) => x.id === sid);
      if (!sh) return;
      const state = store.getState();
      const targetJd = getNextMeteorShowerJD(state.jd, state.tzOffset, sh.month, sh.day, sh.peakHour || 22);
      const local = jdToLocalCivil(targetJd, state.tzOffset);
      store.setPlayback({ playing: false });
      store.setLayer('shootingStars', true);
      store.setJD(targetJd);

      // Center camera on the shower's radiant point
      const lst = jdToLST(targetJd, state.observer.lon);
      const req = state.layers.precession ? precessEquatorial(sh.ra, sh.dec, targetJd) : { ra: sh.ra, dec: sh.dec };
      const rh = equatorialToHorizontal(req.ra, req.dec, lst, state.observer.lat);
      store.setCamera({ az: rh.az, alt: clamp(rh.alt, 16, 70), fov: 76 });
      showToast(`${sh.nameJa} 放射点へ移動（${local.year}/${sh.month}/${sh.day} ${pad2(sh.peakHour || 22)}:00）`);
    });
  }

  el.btnJumpThuban.addEventListener('click', () => {
    store.setPlayback({ playing: false });
    store.setLayer('precession', true);
    store.setJD(ymdToJD(-2700, 1, 1, 12));
    store.setCamera({ az: 0, alt: Math.max(15, store.getState().observer.lat), fov: 65 });
    showToast('BC2700年（ピラミッド時代・北極星トゥバン）へ移動しました');
  });

  el.btnJumpVega.addEventListener('click', () => {
    store.setPlayback({ playing: false });
    store.setLayer('precession', true);
    store.setJD(ymdToJD(14000, 1, 1, 12));
    store.setCamera({ az: 0, alt: Math.max(15, store.getState().observer.lat), fov: 65 });
    showToast('AD14000年（北極星ベガの時代）へ移動しました');
  });

  // Historical & Future Astronomical Time-Travel Scenes
  const HISTORIC_SCENES = [
    {
      btnId: 'btn-scene-eclipse2035',
      year: 2035, month: 9, day: 2, hour: 10, minute: 5,
      observer: { cityId: 'custom', name: '金沢（皆既帯）', lat: 36.561, lon: 136.656, tzOffset: 540 },
      target: { type: 'moon', id: 'moon', label: '月（皆既日食）' },
      fov: 24,
      toast: '2035/9/2 金沢・北陸〜関東で見られる日本の皆既日食（太陽と月が重なる瞬間）へ移動しました'
    },
    {
      btnId: 'btn-scene-conj2020',
      year: 2020, month: 12, day: 21, hour: 17, minute: 45,
      observer: { cityId: 'tokyo', name: '東京', lat: 35.6762, lon: 139.6503, tzOffset: 540 },
      target: { type: 'planet', id: 'jupiter', label: '木星' },
      fov: 28,
      toast: '2020/12/21 約400年ぶりの「木星・土星 超大接近」の夕空へ移動しました'
    },
    {
      btnId: 'btn-scene-parade2040',
      year: 2040, month: 9, day: 8, hour: 18, minute: 35,
      observer: { cityId: 'tokyo', name: '東京', lat: 35.6762, lon: 139.6503, tzOffset: 540 },
      target: { type: 'planet', id: 'venus', label: '金星' },
      fov: 54,
      toast: '2040/9/8 水・金・火・木・土の5大惑星と三日月が夕空に並ぶ大集合へ移動しました'
    },
    {
      btnId: 'btn-scene-galileo1610',
      year: 1610, month: 1, day: 7, hour: 20, minute: 30,
      observer: { cityId: 'custom', name: 'パドヴァ（イタリア）', lat: 45.4064, lon: 11.8768, tzOffset: 60 },
      target: { type: 'planet', id: 'jupiter', label: '木星' },
      fov: 38,
      toast: '1610/1/7 ガリレオが望遠鏡で木星の衛星を発見したイタリアの夜空へ移動しました'
    },
    {
      btnId: 'btn-scene-sn1054',
      year: 1054, month: 7, day: 4, hour: 4, minute: 0,
      observer: { cityId: 'kyoto', name: '京都', lat: 35.0116, lon: 135.7681, tzOffset: 540 },
      target: { type: 'star', id: 'Tau_zet', label: 'ティエングアン（超新星付近）' },
      fov: 46,
      toast: '1054/7/4 『明月記』にも記されたかに星雲（SN1054超新星）出現の明け方の空へ移動しました'
    },
    {
      btnId: 'btn-scene-apollo1969',
      year: 1969, month: 7, day: 20, hour: 21, minute: 56,
      observer: { cityId: 'custom', name: 'ヒューストン（NASA）', lat: 29.7604, lon: -95.3698, tzOffset: -300 },
      target: { type: 'moon', id: 'moon', label: '月' },
      fov: 46,
      toast: '1969/7/20 アポロ11号が人類初の月面第一歩を記したヒューストンの夜空へ移動しました'
    }
  ];

  for (const sc of HISTORIC_SCENES) {
    const btn = document.getElementById(sc.btnId);
    if (!btn) continue;
    btn.addEventListener('click', () => {
      store.setPlayback({ playing: false });
      store.setLayer('planets', true);
      store.setLayer('precession', true);
      store.setObserver(sc.observer);
      store.setLocalDateTime({ year: sc.year, month: sc.month, day: sc.day, hour: sc.hour, minute: sc.minute, second: 0 });
      const st = store.getState();
      const h = resolveTargetHorizontal(sc.target, st, catalog);
      if (h) {
        if (renderer && renderer.flyTo) {
          renderer.flyTo(h.az, clamp(h.alt, 6, 84), sc.fov, 820);
        } else {
          store.setCamera({ az: h.az, alt: clamp(h.alt, 6, 84), fov: sc.fov });
        }
      }
      store.setSelection({ type: sc.target.type, id: sc.target.id });
      if (window.innerWidth <= 768) setPanelCollapsed(true);
      showToast(sc.toast, 4200);
    });
  }

  // Location selection
  el.selectCity.addEventListener('change', () => {
    const cityId = el.selectCity.value;
    if (cityId === 'custom') return;
    const city = catalog.cityById.get(cityId);
    if (!city) return;
    store.setObserver({ cityId: city.id, name: city.nameJa, lat: city.lat, lon: city.lon, tzOffset: city.tzOffset });
    showToast(`観測地を「${city.nameJa}」に変更しました`);
  });

  el.btnApplyLatLon.addEventListener('click', () => {
    const lat = parseFloat(el.inputLat.value);
    const lon = parseFloat(el.inputLon.value);
    if (Number.isNaN(lat) || Number.isNaN(lon)) {
      showToast('有効な緯度・経度を入力してください');
      return;
    }
    store.setObserver({ cityId: 'custom', name: `カスタム (${lat.toFixed(1)}°, ${lon.toFixed(1)}°)`, lat: clamp(lat, -90, 90), lon: clamp(lon, -180, 180) });
    showToast('観測地の座標を更新しました');
  });

  el.btnGps.addEventListener('click', requestGps);

  // Display layer toggles
  const toggleMap = [
    [el.toggleConstellationLines, 'constellationLines'],
    [el.toggleConstellationNames, 'constellationNames'],
    [el.toggleStarNames, 'starNames'],
    [el.toggleHorizon, 'horizon'],
    [el.toggleEqGrid, 'eqGrid'],
    [el.toggleEclGrid, 'eclGrid'],
    [el.togglePlanets, 'planets'],
    [el.toggleMilkyWay, 'milkyWay'],
    [el.toggleNebulae, 'nebulae'],
    [el.toggleNebulaNames, 'nebulaNames'],
    [el.toggleShootingStars, 'shootingStars'],
    [el.togglePrecession, 'precession']
  ];
  for (const [checkbox, key] of toggleMap) {
    checkbox.addEventListener('change', () => store.setLayer(key, checkbox.checked));
  }

  // Presets
  function renderPresets(presets) {
    el.presetList.innerHTML = '';
    if (!presets.length) {
      const empty = document.createElement('li');
      empty.className = 'preset-empty';
      empty.textContent = '保存されたプリセットはありません';
      el.presetList.appendChild(empty);
      return;
    }
    for (const p of presets) {
      const li = document.createElement('li');
      li.className = 'preset-item';
      const loadBtn = document.createElement('button');
      loadBtn.type = 'button';
      loadBtn.className = 'preset-load-btn';
      const nameSpan = document.createElement('span');
      nameSpan.className = 'preset-name';
      nameSpan.textContent = p.label;
      const subSpan = document.createElement('span');
      subSpan.className = 'preset-sub';
      subSpan.textContent = `${p.year}/${pad2(p.month)}/${pad2(p.day)} ${pad2(p.hour)}:${pad2(p.minute)} · ${p.cityName || '地点'}`;
      loadBtn.appendChild(nameSpan);
      loadBtn.appendChild(subSpan);
      loadBtn.addEventListener('click', () => {
        store.applyPreset(p);
        showToast(`「${p.label}」を読み込みました`);
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'preset-del-btn';
      delBtn.title = '削除';
      delBtn.setAttribute('aria-label', `${p.label}を削除`);
      delBtn.textContent = '×';
      delBtn.addEventListener('click', () => {
        store.removePreset(p.id);
        showToast(`「${p.label}」を削除しました`);
      });

      li.appendChild(loadBtn);
      li.appendChild(delBtn);
      el.presetList.appendChild(li);
    }
  }

  el.btnSavePreset.addEventListener('click', () => {
    const state = store.getState();
    const local = jdToLocalCivil(state.jd, state.tzOffset);
    const label = el.presetLabelInput.value.trim() || `${local.year}/${pad2(local.month)}/${pad2(local.day)} の夜空`;
    store.addPreset({
      label,
      year: local.year,
      month: local.month,
      day: local.day,
      hour: local.hour,
      minute: local.minute,
      tzOffset: state.tzOffset,
      cityId: state.observer.cityId,
      cityName: state.observer.name,
      lat: state.observer.lat,
      lon: state.observer.lon
    });
    el.presetLabelInput.value = '';
    showToast(`「${label}」を保存しました`);
  });

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    const tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : '';
    const isEditing = tag === 'input' || tag === 'select' || tag === 'textarea';
    if (e.key === 'Escape') {
      if (searchNav && searchNav.isOpen()) searchNav.close();
      else if (con3dModal && con3dModal.isOpen()) con3dModal.close();
      else if (orreryModal && orreryModal.isOpen()) orreryModal.close();
      else if (highlightModal.isOpen()) highlightModal.close();
      else store.setSelection(null);
      return;
    }
    if (isEditing) return;
    if (e.code === 'Space') {
      e.preventDefault();
      store.setPlayback({ playing: !store.getState().playback.playing });
    }
  });

  // Sync UI
  let lastPresetsRef = null;
  function syncUI(state, reason) {
    const local = jdToLocalCivil(state.jd, state.tzOffset);
    const sun = getSunHorizontal(state.jd, state.observer.lat, state.observer.lon);
    const moon = getMoonHorizontal(state.jd, state.observer.lat, state.observer.lon);

    const showHudSec = state.playback.speedKey === 'realtime' || state.playback.speedKey === 'sec10';
    const hudSecPart = showHudSec ? `:${pad2(local.second)}` : '';
    el.hudDatetime.textContent = `${local.year}/${pad2(local.month)}/${pad2(local.day)} ${pad2(local.hour)}:${pad2(local.minute)}${hudSecPart}`;
    const vp = state.viewPlanet || 'earth';
    const vpMeta = VIEW_PLANET_META[vp];
    if (vp === 'iss' && vpMeta) {
      const iss = getISSOrbitState(state.jd);
      const latStr = `${Math.abs(iss.lat).toFixed(1)}°${iss.lat >= 0 ? 'N' : 'S'}`;
      const lonStr = `${Math.abs(iss.lon).toFixed(1)}°${iss.lon >= 0 ? 'E' : 'W'}`;
      el.hudLocation.textContent = `🛰 ISS (408km)`;
      el.hudSkyPhase.textContent = 'ISS 軌道上';
      if (el.offEarthBanner) el.offEarthBanner.classList.remove('hidden');
      if (el.offEarthLabel) el.offEarthLabel.textContent = `🛰 ISS 高度408km · ${latStr} ${lonStr}`;
    } else if (vp !== 'earth' && vpMeta) {
      el.hudLocation.textContent = `${vpMeta.symbol} ${vpMeta.nameJa}`;
      el.hudSkyPhase.textContent = `${vpMeta.nameJa}の空`;
      if (el.offEarthBanner) el.offEarthBanner.classList.remove('hidden');
      if (el.offEarthLabel) el.offEarthLabel.textContent = `🚀 ${vpMeta.nameJa}から観測中`;
    } else {
      el.hudLocation.textContent = state.observer.name;
      el.hudSkyPhase.textContent = sun.phaseLabel;
      if (el.offEarthBanner) el.offEarthBanner.classList.add('hidden');
    }
    el.hudMoonAge.textContent = `月齢 ${moon.moonAge.toFixed(1)}`;
    el.hudCamera.textContent = `${azimuthToCompassJa(state.camera.az)} ${Math.round(state.camera.az)}° / 高度 ${Math.round(state.camera.alt)}° / 視野 ${Math.round(state.camera.fov)}°`;

    el.sliderTime.value = String(local.hour * 60 + local.minute);
    el.sliderTimeVal.textContent = `${pad2(local.hour)}:${pad2(local.minute)}`;

    const maxDoy = isLeapYear(local.year) ? 366 : 365;
    el.sliderDay.max = String(maxDoy);
    el.sliderDay.value = String(clamp(local.dayOfYear, 1, maxDoy));
    el.sliderDayVal.textContent = `${local.month}月${local.day}日`;

    const curMin = parseInt(el.sliderYear.min, 10);
    const curMax = parseInt(el.sliderYear.max, 10);
    if (local.year < curMin) el.sliderYear.min = String(local.year);
    if (local.year > curMax) el.sliderYear.max = String(local.year);
    el.sliderYear.value = String(local.year);
    el.sliderYearVal.textContent = `${local.year}年`;

    const active = document.activeElement;
    if (active !== el.inputYear) el.inputYear.value = String(local.year);
    if (active !== el.inputMonth) el.inputMonth.value = String(local.month);
    if (active !== el.inputDay) el.inputDay.value = String(local.day);
    if (active !== el.inputTime) el.inputTime.value = `${pad2(local.hour)}:${pad2(local.minute)}`;

    if (reason === 'init' || reason === 'observer' || reason === 'preset-apply') {
      el.selectCity.value = catalog.cityById.has(state.observer.cityId) ? state.observer.cityId : 'custom';
      el.inputLat.value = state.observer.lat.toFixed(4);
      el.inputLon.value = state.observer.lon.toFixed(4);
      el.locationTzHint.textContent = `タイムゾーン: ${formatTzOffset(state.tzOffset)}`;
    }

    const { playing, direction, speedKey } = state.playback;
    el.btnPlayPause.textContent = playing ? '⏸ 一時停止' : '▶ 再生';
    el.btnPlayPause.classList.toggle('active', playing);
    el.btnRev.classList.toggle('active', playing && direction < 0);
    el.btnFwd.classList.toggle('active', playing && direction > 0);
    if (el.selectSpeed.value !== speedKey) el.selectSpeed.value = speedKey;

    el.sliderLightPollution.value = String(state.environment.lightPollution);
    el.sliderLightPollutionVal.textContent = lightPollutionLabel(state.environment.lightPollution);
    if (el.selectTheme && el.selectTheme.value !== state.theme) {
      el.selectTheme.value = state.theme;
    }
    document.body.classList.remove('theme-liquidGlass', 'theme-airglow', 'theme-mirrorLake');
    document.body.classList.add(`theme-${state.theme || 'liquidGlass'}`);
    if (el.toggleAutoHide) {
      el.toggleAutoHide.checked = Boolean(state.environment.autoHideUI);
    }
    el.toggleNightVision.checked = Boolean(state.environment.nightVision);
    document.body.classList.toggle('night-vision', Boolean(state.environment.nightVision));
    const soundOn = Boolean(state.environment.soundEnabled);
    if (el.toggleSound) el.toggleSound.checked = soundOn;
    if (el.toggleMusicBox) el.toggleMusicBox.checked = Boolean(state.environment.starMusicBox);
    if (el.hudSoundBtn) {
      el.hudSoundBtn.textContent = soundOn ? '🔊' : '🔇';
      el.hudSoundBtn.classList.toggle('active', soundOn);
      el.hudSoundBtn.setAttribute('aria-pressed', String(soundOn));
    }
    if (el.sliderSoundVolume) {
      el.sliderSoundVolume.value = String(state.environment.soundVolume ?? 45);
    }
    if (el.sliderSoundVolumeVal) {
      el.sliderSoundVolumeVal.textContent = `${state.environment.soundVolume ?? 45}%`;
    }

    // Gyro & AR Mode HUD sync
    const gyroOn = Boolean(state.gyroEnabled);
    if (el.quickGyro) {
      el.quickGyro.classList.toggle('active', gyroOn);
      el.quickGyro.setAttribute('aria-pressed', String(gyroOn));
      el.quickGyro.textContent = gyroOn ? '🧭 ジャイロON' : '🧭 ジャイロ';
    }
    if (el.btnGyro) {
      el.btnGyro.classList.toggle('active', gyroOn);
      el.btnGyro.setAttribute('aria-pressed', String(gyroOn));
      el.btnGyro.textContent = gyroOn ? '🧭 ジャイロ連動: ON' : '🧭 ジャイロ連動: OFF';
    }
    if (el.arGyroBtn) {
      el.arGyroBtn.classList.toggle('active', gyroOn);
      el.arGyroBtn.setAttribute('aria-pressed', String(gyroOn));
      el.arGyroBtn.textContent = gyroOn ? '🧭 ジャイロON' : '🧭 ジャイロ';
    }

    const arState = state.ar || { active: false, azOffsetDeg: 0, videoOpacity: 85 };
    document.body.classList.toggle('ar-active', Boolean(arState.active));
    if (el.arHudBar) el.arHudBar.classList.toggle('hidden', !arState.active);
    if (el.quickAr) {
      el.quickAr.classList.toggle('active', Boolean(arState.active));
      el.quickAr.setAttribute('aria-pressed', String(Boolean(arState.active)));
      el.quickAr.textContent = arState.active ? '📷 AR中' : '📷 AR';
    }
    if (el.btnArMode) {
      el.btnArMode.classList.toggle('active', Boolean(arState.active));
      el.btnArMode.setAttribute('aria-pressed', String(Boolean(arState.active)));
    }
    if (el.arVideo) el.arVideo.style.opacity = String((arState.videoOpacity ?? 85) / 100);
    if (el.arAzOffset) el.arAzOffset.value = String(Math.round(arState.azOffsetDeg || 0));
    if (el.arAzOffsetVal) {
      const rounded = Math.round(arState.azOffsetDeg || 0);
      el.arAzOffsetVal.textContent = `${rounded > 0 ? '+' : ''}${rounded}°`;
    }
    if (el.arVideoOpacity) el.arVideoOpacity.value = String(Math.round(arState.videoOpacity ?? 85));
    if (el.arVideoOpacityVal) el.arVideoOpacityVal.textContent = `${Math.round(arState.videoOpacity ?? 85)}%`;

    for (const [checkbox, key] of toggleMap) {
      checkbox.checked = Boolean(state.layers[key]);
    }
    if (el.toggleStarTrails) {
      el.toggleStarTrails.checked = Boolean(state.layers.starTrails);
    }
    if (el.trailControlsBox) {
      el.trailControlsBox.classList.toggle('hidden', !state.layers.starTrails);
    }
    if (el.sliderTrailHours) {
      el.sliderTrailHours.value = String(state.environment.trailHours ?? 3.0);
    }
    if (el.sliderTrailHoursVal) {
      el.sliderTrailHoursVal.textContent = `${Number(state.environment.trailHours ?? 3.0).toFixed(1)}時間`;
    }

    if (state.presets !== lastPresetsRef) {
      lastPresetsRef = state.presets;
      renderPresets(state.presets);
    }

    if (reason === 'environment' || reason === 'selection' || reason === 'ar' || reason === 'init') {
      wakeUI();
    }
  }

  store.subscribe(syncUI);
  syncUI(store.getState(), 'init');
}
