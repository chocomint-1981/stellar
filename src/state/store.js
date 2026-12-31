/**
 * Central reactive state store with localStorage preset persistence.
 */

import { dateToJD, localCivilToJD, clamp, normalizeDeg } from '../astro/coords.js';

const PRESETS_STORAGE_KEY = 'stellar_presets_v1';
const THEME_STORAGE_KEY = 'stellar_theme_v1';
const AUTO_HIDE_STORAGE_KEY = 'stellar_autohide_v1';

function loadAutoHideFromStorage() {
  try {
    const saved = localStorage.getItem(AUTO_HIDE_STORAGE_KEY);
    if (saved === 'false') return false;
    if (saved === 'true') return true;
  } catch {
    // ignore storage errors
  }
  return true;
}

function saveAutoHideToStorage(val) {
  try {
    localStorage.setItem(AUTO_HIDE_STORAGE_KEY, val ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}

export const VISUAL_THEMES = {
  liquidGlass: { id: 'liquidGlass', labelJa: 'リキッドグラス（標準）' },
  airglow:     { id: 'airglow',     labelJa: 'シネマティック・エアグロー' },
  mirrorLake:  { id: 'mirrorLake',  labelJa: 'ミラーレイク・フロスト' }
};

function loadThemeFromStorage() {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved && VISUAL_THEMES[saved]) return saved;
  } catch {
    // ignore storage errors
  }
  return 'liquidGlass';
}

function saveThemeToStorage(themeId) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, themeId);
  } catch {
    // ignore storage errors
  }
}

/**
 * Playback speed definitions in simulated days per real second.
 */
export const SPEED_PRESETS = {
  realtime: { label: 'リアルタイム', daysPerSec: 1 / 86400 },
  sec10:    { label: '1秒＝10秒',    daysPerSec: 10 / 86400 },
  min1:     { label: '1秒＝1分',     daysPerSec: 60 / 86400 },
  min10:    { label: '1秒＝10分',    daysPerSec: 600 / 86400 },
  hour:     { label: '1秒＝1時間',   daysPerSec: 3600 / 86400 },
  day:      { label: '1秒＝1日',     daysPerSec: 1 },
  month:    { label: '1秒＝30日',    daysPerSec: 30 },
  year:     { label: '1秒＝1年',     daysPerSec: 365.25 },
  century1: { label: '1秒＝100年（歳差）', daysPerSec: 36525 },
  century5: { label: '1秒＝500年（歳差）', daysPerSec: 182625 }
};

const DEFAULT_PRESETS = [
  {
    id: 'sample_winter_tokyo',
    label: '冬の夜空サンプル（東京）',
    year: 2026,
    month: 1,
    day: 15,
    hour: 21,
    minute: 0,
    tzOffset: 540,
    cityId: 'tokyo',
    cityName: '東京',
    lat: 35.6762,
    lon: 139.6503
  },
  {
    id: 'sample_summer_tokyo',
    label: '七夕の夜空（2026年）',
    year: 2026,
    month: 7,
    day: 7,
    hour: 21,
    minute: 0,
    tzOffset: 540,
    cityId: 'tokyo',
    cityName: '東京',
    lat: 35.6762,
    lon: 139.6503
  },
  {
    id: 'sample_millennium',
    label: '2000年 ミレニアム',
    year: 2000,
    month: 1,
    day: 1,
    hour: 0,
    minute: 0,
    tzOffset: 540,
    cityId: 'tokyo',
    cityName: '東京',
    lat: 35.6762,
    lon: 139.6503
  }
];

function loadPresetsFromStorage() {
  try {
    const raw = localStorage.getItem(PRESETS_STORAGE_KEY);
    if (!raw) return DEFAULT_PRESETS.slice();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
  } catch {
    // localStorage unavailable or corrupted
  }
  return DEFAULT_PRESETS.slice();
}

function savePresetsToStorage(presets) {
  try {
    localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(presets));
  } catch {
    // Ignore storage quota/privacy mode errors
  }
}

export function createStore(initialCity) {
  const defaultCity = initialCity || {
    id: 'tokyo',
    nameJa: '東京',
    lat: 35.6762,
    lon: 139.6503,
    tzOffset: 540
  };

  let state = {
    jd: dateToJD(new Date()),
    tzOffset: defaultCity.tzOffset,
    observer: {
      cityId: defaultCity.id,
      name: defaultCity.nameJa,
      lat: defaultCity.lat,
      lon: defaultCity.lon
    },
    camera: {
      az: 180,
      alt: 35,
      fov: 78
    },
    playback: {
      playing: false,
      direction: 1,
      speedKey: 'hour'
    },
    layers: {
      constellationLines: true,
      constellationNames: true,
      starNames: true,
      horizon: true,
      eqGrid: false,
      eclGrid: false,
      planets: true,
      milkyWay: true,
      nebulae: true,
      nebulaNames: true,
      shootingStars: true,
      starTrails: false,
      precession: true
    },
    theme: loadThemeFromStorage(),
    environment: {
      lightPollution: 25,
      nightVision: false,
      soundEnabled: false,
      starMusicBox: false,
      soundVolume: 45,
      trailHours: 3.0,
      autoHideUI: loadAutoHideFromStorage()
    },
    gyroEnabled: false,
    viewPlanet: 'earth',
    navTarget: null,
    ar: {
      active: false,
      azOffsetDeg: 0,
      videoOpacity: 85
    },
    selection: null,
    presets: loadPresetsFromStorage()
  };

  const listeners = new Set();

  function notify(reason = 'update') {
    for (const fn of listeners) {
      fn(state, reason);
    }
  }

  return {
    getState() {
      return state;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    setJD(jd, reason = 'time') {
      state = { ...state, jd };
      notify(reason);
    },

    setLocalDateTime({ year, month, day, hour, minute, second = 0 }) {
      const jd = localCivilToJD({ year, month, day, hour, minute, second }, state.tzOffset);
      state = { ...state, jd };
      notify('time');
    },

    setObserver({ cityId = 'custom', name = 'カスタム地点', lat, lon, tzOffset }) {
      state = {
        ...state,
        observer: {
          cityId,
          name,
          lat: clamp(lat, -90, 90),
          lon: clamp(lon, -180, 180)
        },
        viewPlanet: 'earth',
        tzOffset: typeof tzOffset === 'number' ? tzOffset : state.tzOffset
      };
      notify('observer');
    },

    setCamera(patch) {
      const nextAlt = patch.alt !== undefined ? clamp(patch.alt, -88, 89.5) : state.camera.alt;
      const nextAz = patch.az !== undefined ? normalizeDeg(patch.az) : state.camera.az;
      const nextFov = patch.fov !== undefined ? clamp(patch.fov, 12, 130) : state.camera.fov;
      state = {
        ...state,
        camera: { az: nextAz, alt: nextAlt, fov: nextFov }
      };
      notify('camera');
    },

    setPlayback(patch) {
      state = {
        ...state,
        playback: { ...state.playback, ...patch }
      };
      notify('playback');
    },

    setLayer(key, value) {
      state = {
        ...state,
        layers: { ...state.layers, [key]: Boolean(value) }
      };
      notify('layers');
    },

    setEnvironment(patch) {
      const next = { ...state.environment, ...patch };
      if (next.lightPollution !== undefined) {
        next.lightPollution = clamp(next.lightPollution, 0, 100);
      }
      if (next.soundVolume !== undefined) {
        next.soundVolume = clamp(next.soundVolume, 0, 100);
      }
      if (next.trailHours !== undefined) {
        next.trailHours = clamp(Number(next.trailHours) || 3.0, 0.5, 8.0);
      }
      next.nightVision = Boolean(next.nightVision);
      next.soundEnabled = Boolean(next.soundEnabled);
      next.starMusicBox = Boolean(next.starMusicBox);
      if (patch.autoHideUI !== undefined) {
        next.autoHideUI = Boolean(next.autoHideUI);
        saveAutoHideToStorage(next.autoHideUI);
      } else {
        next.autoHideUI = Boolean(next.autoHideUI);
      }
      state = { ...state, environment: next };
      notify('environment');
    },

    setTheme(themeId) {
      if (!VISUAL_THEMES[themeId]) return;
      state = { ...state, theme: themeId };
      saveThemeToStorage(themeId);
      notify('theme');
    },

    setGyroEnabled(enabled) {
      state = { ...state, gyroEnabled: Boolean(enabled) };
      notify('gyro');
    },

    setViewPlanet(planetId) {
      state = { ...state, viewPlanet: planetId || 'earth' };
      notify('observer');
    },

    setNavTarget(target) {
      state = { ...state, navTarget: target ? { ...target } : null };
      notify('nav');
    },

    setAR(patch) {
      const next = { ...state.ar, ...patch };
      next.active = Boolean(next.active);
      next.azOffsetDeg = clamp(Number(next.azOffsetDeg) || 0, -45, 45);
      next.videoOpacity = clamp(Number(next.videoOpacity) || 85, 20, 100);
      state = { ...state, ar: next };
      notify('ar');
    },

    setSelection(selection) {
      state = { ...state, selection };
      notify('selection');
    },

    addPreset(preset) {
      const newPreset = {
        ...preset,
        id: `preset_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
      };
      const presets = [newPreset, ...state.presets];
      state = { ...state, presets };
      savePresetsToStorage(presets);
      notify('presets');
      return newPreset;
    },

    removePreset(id) {
      const presets = state.presets.filter((p) => p.id !== id);
      state = { ...state, presets };
      savePresetsToStorage(presets);
      notify('presets');
    },

    applyPreset(preset) {
      const tz = typeof preset.tzOffset === 'number' ? preset.tzOffset : state.tzOffset;
      const jd = localCivilToJD(
        {
          year: preset.year,
          month: preset.month,
          day: preset.day,
          hour: preset.hour ?? 21,
          minute: preset.minute ?? 0,
          second: 0
        },
        tz
      );
      state = {
        ...state,
        jd,
        tzOffset: tz,
        observer: {
          cityId: preset.cityId || 'custom',
          name: preset.cityName || 'カスタム地点',
          lat: clamp(preset.lat, -90, 90),
          lon: clamp(preset.lon, -180, 180)
        },
        viewPlanet: 'earth',
        playback: { ...state.playback, playing: false }
      };
      notify('preset-apply');
    }
  };
}
