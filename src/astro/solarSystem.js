/**
 * Pure solar system calculations:
 *  - Sun equatorial & horizontal position and twilight classification
 *  - Moon orbital position, distance, age, illumination, phase label, and bright-limb PA
 *  - Major planets (Mercury, Venus, Mars, Jupiter, Saturn) via JPL Standish J2000 Keplerian elements
 *  - Upcoming lunar phase finder & annual meteor shower event dates
 */

import {
  DEG2RAD,
  RAD2DEG,
  J2000_JD,
  normalizeDeg,
  clamp,
  getMeanObliquity,
  eclipticToEquatorial,
  precessEquatorial,
  localCivilToJD,
  jdToLocalCivil,
  jdToLST,
  equatorialToHorizontal
} from './coords.js';

export const SYNODIC_MONTH = 29.530588853;

/**
 * Compute apparent geocentric solar equatorial coordinates (Meeus/USNO formula, ~0.01° accuracy).
 * Returns { ra, dec, eclLon, distanceAU }.
 */
export function getSunEquatorial(jd) {
  const d = jd - J2000_JD;
  const T = d / 36525.0;

  const g = normalizeDeg(357.5291 + 0.98560028 * d);
  const q = normalizeDeg(280.459 + 0.98564736 * d);
  const gRad = g * DEG2RAD;

  const eclLon = normalizeDeg(
    q + 1.915 * Math.sin(gRad) + 0.020 * Math.sin(2 * gRad)
  );
  const distanceAU = 1.00014 - 0.01671 * Math.cos(gRad) - 0.00014 * Math.cos(2 * gRad);
  const eps = getMeanObliquity(jd) + 0.00256 * Math.cos((125.04 - 1934.136 * T) * DEG2RAD);
  const { ra, dec } = eclipticToEquatorial(eclLon, 0, eps);

  return { ra, dec, eclLon, distanceAU };
}

/**
 * Classify sky twilight phase from Sun altitude in degrees.
 */
export function classifySkyPhase(sunAltDeg) {
  if (sunAltDeg >= 6) return '昼';
  if (sunAltDeg >= 0) return 'ゴールデンアワー';
  if (sunAltDeg >= -6) return '市民薄明';
  if (sunAltDeg >= -12) return '航海薄明';
  if (sunAltDeg >= -18) return '天文薄明';
  return '夜';
}

/**
 * Compute Sun horizontal coordinates and sky phase for a given JD and observer location.
 */
export function getSunHorizontal(jd, latDeg, lonDeg) {
  const sunEq = getSunEquatorial(jd);
  const lst = jdToLST(jd, lonDeg);
  const { alt, az } = equatorialToHorizontal(sunEq.ra, sunEq.dec, lst, latDeg);
  return {
    alt,
    az,
    ra: sunEq.ra,
    dec: sunEq.dec,
    eclLon: sunEq.eclLon,
    distanceAU: sunEq.distanceAU,
    phaseLabel: classifySkyPhase(alt)
  };
}

/**
 * Classify Japanese lunar phase name from Moon-Sun ecliptic elongation [0, 360).
 */
export function classifyMoonPhaseJa(elongDeg) {
  const e = normalizeDeg(elongDeg);
  if (e < 11.25 || e >= 348.75) return '新月';
  if (e < 78.75) return '三日月・満ちゆく月';
  if (e < 101.25) return '上弦の月';
  if (e < 168.75) return '十三夜・満ちゆく月';
  if (e < 191.25) return '満月';
  if (e < 258.75) return '欠けゆく月';
  if (e < 281.25) return '下弦の月';
  return '有明の月';
}

/**
 * Compute geocentric lunar equatorial coordinates and phase metrics (Meeus Ch.47/48 principal terms).
 */
export function getMoonEquatorial(jd) {
  const T = (jd - J2000_JD) / 36525.0;

  // Fundamental arguments (deg)
  const Lp = normalizeDeg(218.3164477 + 481267.88123421 * T);
  const D = normalizeDeg(297.8501921 + 445267.1114034 * T);
  const M = normalizeDeg(357.5291092 + 35999.0502909 * T);
  const Mp = normalizeDeg(134.9633964 + 477198.8675055 * T);
  const F = normalizeDeg(93.2720950 + 483202.0175233 * T);

  const Dr = D * DEG2RAD;
  const Mr = M * DEG2RAD;
  const Mpr = Mp * DEG2RAD;
  const Fr = F * DEG2RAD;

  // Principal longitude terms (deg)
  const dLon =
    6.288774 * Math.sin(Mpr) +
    1.274027 * Math.sin(2 * Dr - Mpr) +
    0.658314 * Math.sin(2 * Dr) +
    0.213618 * Math.sin(2 * Mpr) -
    0.185116 * Math.sin(Mr) -
    0.114332 * Math.sin(2 * Fr) +
    0.058793 * Math.sin(2 * Dr - 2 * Mpr) +
    0.057066 * Math.sin(2 * Dr - Mr - Mpr) +
    0.053322 * Math.sin(2 * Dr + Mpr);

  // Principal latitude terms (deg)
  const eclLat =
    5.128122 * Math.sin(Fr) +
    0.280602 * Math.sin(Mpr + Fr) +
    0.277693 * Math.sin(Mpr - Fr) +
    0.173237 * Math.sin(2 * Dr - Fr);

  // Distance from Earth center (km)
  const distanceKm =
    385000.56 -
    20905.355 * Math.cos(Mpr) -
    3699.111 * Math.cos(2 * Dr - Mpr) -
    2955.968 * Math.cos(2 * Dr) -
    569.925 * Math.cos(2 * Mpr);

  const eclLon = normalizeDeg(Lp + dLon);
  const eps = getMeanObliquity(jd);
  const { ra, dec } = eclipticToEquatorial(eclLon, eclLat, eps);

  // Phase metrics against Sun
  const sun = getSunEquatorial(jd);
  const elongDeg = normalizeDeg(eclLon - sun.eclLon);
  const phaseFraction = elongDeg / 360.0;
  const moonAge = phaseFraction * SYNODIC_MONTH;
  const illumination = (1 - Math.cos(elongDeg * DEG2RAD)) * 0.5;
  const waxing = elongDeg < 180;
  const phaseNameJa = classifyMoonPhaseJa(elongDeg);

  // Position angle of the bright limb (Meeus Ch.48) in radians
  const raS = sun.ra * DEG2RAD;
  const decS = sun.dec * DEG2RAD;
  const raM = ra * DEG2RAD;
  const decM = dec * DEG2RAD;
  const brightLimbPA = Math.atan2(
    Math.cos(decS) * Math.sin(raS - raM),
    Math.sin(decS) * Math.cos(decM) - Math.cos(decS) * Math.sin(decM) * Math.cos(raS - raM)
  );

  return {
    ra,
    dec,
    eclLon,
    eclLat,
    distanceKm,
    elongDeg,
    phaseFraction,
    moonAge,
    illumination,
    waxing,
    phaseNameJa,
    brightLimbPA
  };
}

/**
 * Compute Moon horizontal coordinates and phase info for a given JD and observer location.
 */
export function getMoonHorizontal(jd, latDeg, lonDeg) {
  const moon = getMoonEquatorial(jd);
  const lst = jdToLST(jd, lonDeg);
  const { alt, az } = equatorialToHorizontal(moon.ra, moon.dec, lst, latDeg);
  return { ...moon, alt, az };
}

/**
 * JPL Standish (1992) J2000 Keplerian elements + rates per Julian century.
 * Angles in degrees, semi-major axis in AU.
 */
const EARTH_ELEMENTS = {
  a: [1.00000261, 0.00000562],
  e: [0.01671123, -0.00004392],
  I: [-0.00001531, -0.01294668],
  L: [100.46457166, 35999.37244981],
  wBar: [102.93768193, 0.32327364],
  O: [0.0, 0.0]
};

export const PLANET_CATALOG = [
  {
    id: 'mercury',
    nameJa: '水星',
    nameEn: 'Mercury',
    symbol: '☿',
    colorHex: '#d2c7bc',
    colorRgb: [210, 199, 188],
    hasRings: false,
    note: '太陽に最も近い内惑星。明け方や夕方の低い空に短い期間だけ姿を見せます。',
    el: {
      a: [0.38709927, 0.00000037],
      e: [0.20563593, 0.00001906],
      I: [7.00497902, -0.00594749],
      L: [252.25032350, 149472.67411175],
      wBar: [77.45779628, 0.16047689],
      O: [48.33076593, -0.12534081]
    }
  },
  {
    id: 'venus',
    nameJa: '金星',
    nameEn: 'Venus',
    symbol: '♀',
    colorHex: '#fff3cf',
    colorRgb: [255, 243, 207],
    hasRings: false,
    note: '宵の明星・明けの明星として知られる全天屈指の明るい惑星です。',
    el: {
      a: [0.72333566, 0.00000390],
      e: [0.00677672, -0.00004107],
      I: [3.39467605, -0.00078890],
      L: [181.97909950, 58517.81538729],
      wBar: [131.60246718, 0.00268329],
      O: [76.67984255, -0.27769418]
    }
  },
  {
    id: 'mars',
    nameJa: '火星',
    nameEn: 'Mars',
    symbol: '♂',
    colorHex: '#ff9666',
    colorRgb: [255, 150, 102],
    hasRings: false,
    note: '赤錆びた大地から赤橙色に輝く外惑星。約2年2か月ごとに地球へ接近します。',
    el: {
      a: [1.52371034, 0.00001847],
      e: [0.09339410, 0.00007882],
      I: [1.84969142, -0.00813131],
      L: [-4.55343205, 19140.30268499],
      wBar: [-23.94362959, 0.44441088],
      O: [49.55953891, -0.29257343]
    }
  },
  {
    id: 'jupiter',
    nameJa: '木星',
    nameEn: 'Jupiter',
    symbol: '♃',
    colorHex: '#ffdca8',
    colorRgb: [255, 220, 168],
    hasRings: false,
    note: '太陽系最大の巨大ガス惑星。双眼鏡でも4つのガリレオ衛星を観察できます。',
    el: {
      a: [5.20288700, -0.00011607],
      e: [0.04838624, -0.00013253],
      I: [1.30439695, -0.00183714],
      L: [34.39644051, 3034.74612775],
      wBar: [14.72847983, 0.21252668],
      O: [100.47390909, 0.20469106]
    }
  },
  {
    id: 'saturn',
    nameJa: '土星',
    nameEn: 'Saturn',
    symbol: '♄',
    colorHex: '#f5d9a2',
    colorRgb: [245, 217, 162],
    hasRings: true,
    note: '美しい氷の環を持つ惑星。落ち着いた黄金色に輝き、望遠鏡観察で大人気です。',
    el: {
      a: [9.53667594, -0.00125060],
      e: [0.05386179, -0.00050991],
      I: [2.48599187, 0.00193609],
      L: [49.95424423, 1222.49362201],
      wBar: [92.59887831, -0.41897216],
      O: [113.66242448, -0.28867794]
    }
  }
];

function solveKepler(Mdeg, e) {
  let M = normalizeDeg(Mdeg);
  if (M > 180) M -= 360;
  const Mr = M * DEG2RAD;
  let E = e > 0.8 ? (Mr >= 0 ? Math.PI : -Math.PI) * 0.7 : Mr + e * Math.sin(Mr);
  const iters = e > 0.8 ? 16 : 6;
  for (let i = 0; i < iters; i++) {
    const f = E - e * Math.sin(E) - Mr;
    const fp = 1 - e * Math.cos(E);
    const step = f / Math.max(1e-6, fp);
    E -= clamp(step, -1.2, 1.2);
    if (Math.abs(step) < 1e-7) break;
  }
  return E;
}

function heliocentricEclipticJ2000(el, T, jd = J2000_JD) {
  const a = el.a[0] + el.a[1] * T;
  const e = el.e[0] + el.e[1] * T;
  const I = (el.I[0] + el.I[1] * T) * DEG2RAD;
  const wBar = el.wBar[0] + el.wBar[1] * T;
  const O = (el.O[0] + el.O[1] * T) * DEG2RAD;
  const w = (wBar - (el.O[0] + el.O[1] * T)) * DEG2RAD;

  const meanAnom = el.isComet
    ? ((jd - el.periJd) / el.periodDays) * 360
    : (el.L[0] + el.L[1] * T) - wBar;
  const E = solveKepler(meanAnom, e);
  const xOrb = a * (Math.cos(E) - e);
  const yOrb = a * Math.sqrt(1 - e * e) * Math.sin(E);

  const cw = Math.cos(w);
  const sw = Math.sin(w);
  const cO = Math.cos(O);
  const sO = Math.sin(O);
  const cI = Math.cos(I);
  const sI = Math.sin(I);

  const x = (cw * cO - sw * sO * cI) * xOrb + (-sw * cO - cw * sO * cI) * yOrb;
  const y = (cw * sO + sw * cO * cI) * xOrb + (-sw * sO + cw * cO * cI) * yOrb;
  const z = (sw * sI) * xOrb + (cw * sI) * yOrb;
  const r = Math.hypot(x, y, z);

  return { x, y, z, r };
}

function approxPlanetMag(id, r, delta, alphaDeg) {
  const logTerm = 5 * Math.log10(Math.max(0.01, r * delta));
  const a = alphaDeg;
  if (id === 'mercury') return -0.60 + logTerm + 0.0498 * a - 0.000488 * a * a + 0.00000302 * a * a * a;
  if (id === 'venus')   return -4.40 + logTerm + 0.0009 * a + 0.000239 * a * a - 0.00000065 * a * a * a;
  if (id === 'mars')    return -1.52 + logTerm + 0.016 * a;
  if (id === 'jupiter') return -9.40 + logTerm + 0.005 * a;
  if (id === 'saturn')  return -8.88 + logTerm + 0.044 * a;
  return 0;
}

/**
 * Compute horizontal coordinates and metadata for Mercury, Venus, Mars, Jupiter, Saturn.
 */
export function getPlanetsHorizontal(jd, latDeg, lonDeg, usePrecession = true) {
  const T = (jd - J2000_JD) / 36525.0;
  const earth = heliocentricEclipticJ2000(EARTH_ELEMENTS, T);
  const lst = jdToLST(jd, lonDeg);
  const epsJ2000 = 23.4392911;

  return PLANET_CATALOG.map((p) => {
    const hel = heliocentricEclipticJ2000(p.el, T);
    const dx = hel.x - earth.x;
    const dy = hel.y - earth.y;
    const dz = hel.z - earth.z;
    const delta = Math.hypot(dx, dy, dz);

    const eclLon = normalizeDeg(Math.atan2(dy, dx) * RAD2DEG);
    const eclLat = Math.asin(clamp(dz / delta, -1, 1)) * RAD2DEG;
    const eqJ2000 = eclipticToEquatorial(eclLon, eclLat, epsJ2000);
    const eq = usePrecession ? precessEquatorial(eqJ2000.ra, eqJ2000.dec, jd) : eqJ2000;
    const { alt, az } = equatorialToHorizontal(eq.ra, eq.dec, lst, latDeg);

    // Phase angle (Sun-Planet-Earth)
    const cosAlpha = clamp((hel.r * hel.r + delta * delta - earth.r * earth.r) / (2 * hel.r * delta), -1, 1);
    const alphaDeg = Math.acos(cosAlpha) * RAD2DEG;
    const mag = approxPlanetMag(p.id, hel.r, delta, alphaDeg);

    return {
      id: p.id,
      nameJa: p.nameJa,
      nameEn: p.nameEn,
      symbol: p.symbol,
      colorHex: p.colorHex,
      colorRgb: p.colorRgb,
      hasRings: p.hasRings,
      note: p.note,
      ra: eq.ra,
      dec: eq.dec,
      alt,
      az,
      mag,
      distEarthAU: delta,
      distSunAU: hel.r
    };
  });
}

/**
 * Find the next JD (> startJd + 0.05) when Moon-Sun elongation equals targetElongDeg
 * (180 = Full Moon, 0 = New Moon). Accurate to ~1 minute.
 */
export function findNextLunarPhase(startJd, targetElongDeg = 180) {
  const curElong = getMoonEquatorial(startJd).elongDeg;
  let diffDeg = normalizeDeg(targetElongDeg - curElong);
  if (diffDeg < 1.0) diffDeg += 360;

  let jd = startJd + (diffDeg / 360.0) * SYNODIC_MONTH;
  for (let i = 0; i < 6; i++) {
    const e = getMoonEquatorial(jd).elongDeg;
    let err = normalizeDeg(targetElongDeg - e);
    if (err > 180) err -= 360;
    if (Math.abs(err) < 0.002) break;
    jd += (err / 360.0) * SYNODIC_MONTH;
  }
  return jd;
}

/**
 * Annual major meteor showers (peak dates, optimal local viewing hours & radiants).
 */
export const METEOR_SHOWERS = [
  { id: 'quadrantids', nameJa: 'しぶんぎ座流星群', month: 1,  day: 4,  peakHour: 2,  ra: 230, dec: 49, note: '三大流星群のひとつ。極大期間が短いのが特徴です。' },
  { id: 'perseids',    nameJa: 'ペルセウス座流星群', month: 8,  day: 12, peakHour: 23, ra: 48,  dec: 58, note: '夏休み時期に見やすく、明るい流星が多い三大流星群。' },
  { id: 'orionids',    nameJa: 'オリオン座流星群', month: 10, day: 21, peakHour: 23, ra: 95,  dec: 16, note: 'ハレー彗星を母天体とする秋の人気流星群です。' },
  { id: 'geminids',    nameJa: 'ふたご座流星群', month: 12, day: 14, peakHour: 22, ra: 112, dec: 33, note: '年間で最も安定して多くの流星が見られる三大流星群。' }
];

/**
 * Get JD for the next upcoming peak of a meteor shower (month, day, peakHour local time).
 */
export function getNextMeteorShowerJD(currentJd, tzOffsetMinutes, month, day, peakHour = 22) {
  const local = jdToLocalCivil(currentJd, tzOffsetMinutes);
  let targetJd = localCivilToJD({ year: local.year, month, day, hour: peakHour, minute: 0, second: 0 }, tzOffsetMinutes);
  if (targetJd <= currentJd + 0.05) {
    targetJd = localCivilToJD({ year: local.year + 1, month, day, hour: peakHour, minute: 0, second: 0 }, tzOffsetMinutes);
  }
  return targetJd;
}

/**
 * Sample heliocentric ecliptic (x, y) orbit points in AU for a planet's orbital elements.
 */
export function samplePlanetOrbitPoints(el, steps = 96, T = 0) {
  const a = el.a[0] + el.a[1] * T;
  const e = el.e[0] + el.e[1] * T;
  const I = (el.I[0] + el.I[1] * T) * DEG2RAD;
  const wBar = el.wBar[0] + el.wBar[1] * T;
  const O = (el.O[0] + el.O[1] * T) * DEG2RAD;
  const w = (wBar - (el.O[0] + el.O[1] * T)) * DEG2RAD;

  const cw = Math.cos(w), sw = Math.sin(w);
  const cO = Math.cos(O), sO = Math.sin(O);
  const cI = Math.cos(I), sI = Math.sin(I);
  const pts = [];

  for (let i = 0; i <= steps; i++) {
    const E = (i / steps) * Math.PI * 2;
    const xOrb = a * (Math.cos(E) - e);
    const yOrb = a * Math.sqrt(1 - e * e) * Math.sin(E);
    const x = (cw * cO - sw * sO * cI) * xOrb + (-sw * cO - cw * sO * cI) * yOrb;
    const y = (cw * sO + sw * cO * cI) * xOrb + (-sw * sO + cw * cO * cI) * yOrb;
    const z = (sw * sI) * xOrb + (cw * sI) * yOrb;
    pts.push({ x, y, z });
  }
  return pts;
}

/**
 * Outer solar system planets (Uranus, Neptune, Pluto) + 1P/Halley's Comet (J2000 elements).
 */
export const OUTER_SOLAR_CATALOG = [
  {
    id: 'uranus',
    nameJa: '天王星',
    nameEn: 'Uranus',
    symbol: '⛢',
    colorHex: '#9be8f2',
    colorRgb: [155, 232, 242],
    hasRings: false,
    note: '青緑色の氷巨大惑星。自転軸が約98°横倒しになって公転しています。',
    el: {
      a: [19.18916464, -0.00196176],
      e: [0.04725744, -0.00004397],
      I: [0.77263783, -0.00242939],
      L: [313.23810451, 428.48202785],
      wBar: [170.95427630, 0.40805281],
      O: [74.01692503, 0.04240589]
    }
  },
  {
    id: 'neptune',
    nameJa: '海王星',
    nameEn: 'Neptune',
    symbol: '♆',
    colorHex: '#6b9aff',
    colorRgb: [107, 154, 255],
    hasRings: false,
    note: '太陽系で最も外側を回る深いコバルトブルーの氷巨大惑星。猛烈な風が吹いています。',
    el: {
      a: [30.06992276, 0.00026291],
      e: [0.00859048, 0.00005105],
      I: [1.77004347, 0.00035372],
      L: [-55.12002969, 218.45945325],
      wBar: [44.96476227, -0.32241464],
      O: [131.78422574, -0.00508664]
    }
  },
  {
    id: 'pluto',
    nameJa: '冥王星',
    nameEn: 'Pluto',
    symbol: '♇',
    colorHex: '#d9c5b2',
    colorRgb: [217, 197, 178],
    hasRings: false,
    isDwarf: true,
    note: '軌道が約17°も傾いた準惑星。ニューホライズンズ探査でハート模様の氷原が発見されました。',
    el: {
      a: [39.48211675, 0],
      e: [0.24882730, 0],
      I: [17.14001206, 0],
      L: [238.92903833, 145.20780515],
      wBar: [224.06891629, 0],
      O: [110.30393684, 0]
    }
  },
  {
    id: 'halley',
    nameJa: 'ハレー彗星',
    nameEn: '1P/Halley',
    symbol: '☄',
    colorHex: '#a8ecff',
    colorRgb: [168, 236, 255],
    hasRings: false,
    isComet: true,
    note: '約75〜76年周期で太陽に近づく逆行軌道の有名な大彗星。次の近日点通過は2061年7月です。',
    el: {
      isComet: true,
      a: [17.834144, 0],
      e: [0.9671429, 0],
      I: [162.26269, 0],
      wBar: [169.75257, 0],
      O: [58.42008, 0],
      periJd: 2446470.95,
      periodDays: 27510.0
    }
  }
];

export const VIEW_PLANET_META = {
  earth:   { id: 'earth',   nameJa: '地球',   nameEn: 'Earth',   symbol: '🌍', colorHex: '#6cbcff', colorRgb: [108, 188, 255], skyType: 'earth' },
  mercury: { id: 'mercury', nameJa: '水星',   nameEn: 'Mercury', symbol: '☿',  colorHex: '#d2c7bc', colorRgb: [210, 199, 188], skyType: 'airless' },
  venus:   { id: 'venus',   nameJa: '金星',   nameEn: 'Venus',   symbol: '♀',  colorHex: '#fff3cf', colorRgb: [255, 243, 207], skyType: 'venus' },
  mars:    { id: 'mars',    nameJa: '火星',   nameEn: 'Mars',    symbol: '♂',  colorHex: '#ff9666', colorRgb: [255, 150, 102], skyType: 'mars' },
  jupiter: { id: 'jupiter', nameJa: '木星',   nameEn: 'Jupiter', symbol: '♃',  colorHex: '#ffdca8', colorRgb: [255, 220, 168], skyType: 'gas' },
  saturn:  { id: 'saturn',  nameJa: '土星',   nameEn: 'Saturn',  symbol: '♄',  colorHex: '#f5d9a2', colorRgb: [245, 217, 162], skyType: 'saturn' },
  uranus:  { id: 'uranus',  nameJa: '天王星', nameEn: 'Uranus',  symbol: '⛢',  colorHex: '#9be8f2', colorRgb: [155, 232, 242], skyType: 'ice' },
  neptune: { id: 'neptune', nameJa: '海王星', nameEn: 'Neptune', symbol: '♆',  colorHex: '#6b9aff', colorRgb: [107, 154, 255], skyType: 'ice' },
  pluto:   { id: 'pluto',   nameJa: '冥王星', nameEn: 'Pluto',   symbol: '♇',  colorHex: '#d9c5b2', colorRgb: [217, 197, 178], skyType: 'airless' },
  iss:     { id: 'iss',     nameJa: '国際宇宙ステーション (ISS)', shortJa: 'ISS', nameEn: 'ISS', symbol: '🛰', colorHex: '#9ee8ff', colorRgb: [158, 232, 255], skyType: 'iss' }
};

/**
 * Approximate real-time International Space Station (ISS) Low Earth Orbit state.
 * Inclination 51.64°, period 92.68 min, altitude 408 km, speed 7.66 km/s, nodal regression ~ -5.0°/day.
 */
export function getISSOrbitState(jd) {
  const periodMin = 92.68;
  const periodDays = periodMin / 1440.0;
  const incDeg = 51.64;
  const d = jd - J2000_JD;
  const phaseDeg = normalizeDeg(d * (360 / periodDays) + 42.0);
  const phaseRad = phaseDeg * DEG2RAD;
  const incRad = incDeg * DEG2RAD;

  const sinLat = clamp(Math.sin(incRad) * Math.sin(phaseRad), -1, 1);
  const lat = Math.asin(sinLat) * RAD2DEG;
  const raanDeg = normalizeDeg(247.0 - 5.0 * d);
  const lonInertial = normalizeDeg(
    raanDeg + Math.atan2(Math.cos(incRad) * Math.sin(phaseRad), Math.cos(phaseRad)) * RAD2DEG
  );
  const gmstDeg = normalizeDeg(280.46061837 + 360.98564736629 * d);
  let lon = normalizeDeg(lonInertial - gmstDeg);
  if (lon > 180) lon -= 360;

  return {
    phaseDeg,
    raanDeg,
    lat,
    lon,
    altKm: 408,
    speedKms: 7.66,
    periodMin,
    incDeg
  };
}

const PLANET_MOONS_CATALOG = {
  mars: [
    { id: 'phobos', nameJa: 'フォボス', period: 0.31891, rAU: 0.085, color: '#cbbba8', phase0: 40,  incDeg: 1.1 },
    { id: 'deimos', nameJa: 'ダイモス', period: 1.26244, rAU: 0.145, color: '#dfd4c4', phase0: 210, incDeg: 1.8 }
  ],
  jupiter: [
    { id: 'io',       nameJa: 'イオ',       period: 1.76914,  rAU: 0.115, color: '#ffe68a', phase0: 15,  incDeg: 0.05 },
    { id: 'europa',   nameJa: 'エウロパ',   period: 3.55118,  rAU: 0.175, color: '#e4ecf7', phase0: 132, incDeg: 0.47 },
    { id: 'ganymede', nameJa: 'ガニメデ',   period: 7.15455,  rAU: 0.255, color: '#d6cbbd', phase0: 248, incDeg: 0.20 },
    { id: 'callisto', nameJa: 'カリスト',   period: 16.68902, rAU: 0.355, color: '#b5aa9d', phase0: 312, incDeg: 0.19 }
  ],
  saturn: [
    { id: 'enceladus', nameJa: 'エンケラドス', period: 1.37022,  rAU: 0.145, color: '#f2f8ff', phase0: 28,  incDeg: 0.02 },
    { id: 'tethys',    nameJa: 'テティス',     period: 1.88780,  rAU: 0.200, color: '#dfe8f2', phase0: 118, incDeg: 1.1 },
    { id: 'rhea',      nameJa: 'レア',         period: 4.51821,  rAU: 0.275, color: '#d4d8df', phase0: 205, incDeg: 0.35 },
    { id: 'titan',     nameJa: 'タイタン',     period: 15.94542, rAU: 0.390, color: '#f2c478', phase0: 310, incDeg: 0.35 }
  ]
};

/**
 * Return real-time phase & display radius offsets for Mars / Jupiter / Saturn moons.
 */
export function getPlanetMoons(planetId, jd) {
  const list = PLANET_MOONS_CATALOG[planetId];
  if (!list) return [];
  const d = jd - J2000_JD;
  return list.map((m) => {
    const angleDeg = normalizeDeg(m.phase0 + (d * 360) / m.period);
    return {
      ...m,
      angleDeg
    };
  });
}

const HAYABUSA2_EL = {
  a: [1.07, 0],
  e: [0.14, 0],
  I: [5.8, 0],
  L: [148.0, 32500.0],
  wBar: [211.0, 0],
  O: [251.6, 0]
};

/**
 * Heliocentric 3D positions for notable deep-space spacecraft (approximate real trajectories).
 */
export function getSpacecraftHeliocentric(jd) {
  const epoch2026 = 2461041.5; // 2026-01-01 00:00 UTC
  const yrs = (jd - epoch2026) / 365.25;
  const T = (jd - J2000_JD) / 36525.0;

  const makeEscaped = (id, nameJa, nameEn, r2026, ratePerYr, lonDeg, latDeg, launchYr, note) => {
    const r = Math.max(0.5, r2026 + yrs * ratePerYr);
    const lr = lonDeg * DEG2RAD;
    const br = latDeg * DEG2RAD;
    return {
      id, nameJa, nameEn, symbol: '◈', colorHex: '#63ffd4', colorRgb: [99, 255, 212],
      x: r * Math.cos(br) * Math.cos(lr),
      y: r * Math.cos(br) * Math.sin(lr),
      z: r * Math.sin(br),
      r,
      lightHours: (r * 499.005) / 3600,
      lonDeg, latDeg,
      escaped: true,
      launchYr,
      note
    };
  };

  const h2 = heliocentricEclipticJ2000(HAYABUSA2_EL, T, jd);
  return [
    makeEscaped('voyager1', 'ボイジャー1号', 'Voyager 1', 169.8, 3.57, 255.0, 35.0, 1977, '人類史上もっとも遠くを飛行中の探査機（星間空間を航行中）'),
    makeEscaped('voyager2', 'ボイジャー2号', 'Voyager 2', 141.6, 3.26, 290.0, -48.0, 1977, '木・土・天・海の4惑星を探査し星間空間へ到達'),
    makeEscaped('newhorizons', 'ニューホライズンズ', 'New Horizons', 63.8, 2.90, 292.0, 2.0, 2006, '冥王星とカイパーベルト天体アロコスを探査し外宇宙へ'),
    {
      id: 'hayabusa2', nameJa: 'はやぶさ2', nameEn: 'Hayabusa2', symbol: '◈',
      colorHex: '#ffe07d', colorRgb: [255, 224, 125],
      x: h2.x, y: h2.y, z: h2.z, r: h2.r,
      lightHours: (h2.r * 499.005) / 3600,
      lonDeg: normalizeDeg(Math.atan2(h2.y, h2.x) * RAD2DEG),
      latDeg: Math.asin(clamp(h2.z / Math.max(1e-6, h2.r), -1, 1)) * RAD2DEG,
      escaped: false,
      launchYr: 2014,
      el: HAYABUSA2_EL,
      note: '小惑星リュウグウからサンプル帰還後、1998 KY26へ向けて拡張ミッション中'
    }
  ];
}

/**
 * Compute top-down heliocentric ecliptic positions (AU) for Earth, Moon phase angle,
 * Mercury–Saturn, outer bodies (Uranus, Neptune, Pluto, Halley), and deep-space spacecraft.
 */
export function getSolarSystemHeliocentric(jd) {
  const T = (jd - J2000_JD) / 36525.0;
  const earth = heliocentricEclipticJ2000(EARTH_ELEMENTS, T, jd);
  const earthLonDeg = normalizeDeg(Math.atan2(earth.y, earth.x) * RAD2DEG);
  const moonData = getMoonEquatorial(jd);
  const sunData = getSunEquatorial(jd);

  const mapBody = (p) => {
    const hel = heliocentricEclipticJ2000(p.el, T, jd);
    const dx = hel.x - earth.x;
    const dy = hel.y - earth.y;
    const dz = hel.z - earth.z;
    const distEarthAU = Math.hypot(dx, dy, dz);
    const lonDeg = normalizeDeg(Math.atan2(hel.y, hel.x) * RAD2DEG);
    const sunDx = -earth.x, sunDy = -earth.y, sunDz = -earth.z;
    const cosEl = clamp((sunDx * dx + sunDy * dy + sunDz * dz) / Math.max(1e-6, earth.r * distEarthAU), -1, 1);
    const elongDeg = Math.acos(cosEl) * RAD2DEG;
    return {
      id: p.id,
      nameJa: p.nameJa,
      nameEn: p.nameEn,
      symbol: p.symbol,
      colorHex: p.colorHex,
      colorRgb: p.colorRgb,
      hasRings: Boolean(p.hasRings),
      isComet: Boolean(p.isComet),
      isDwarf: Boolean(p.isDwarf),
      note: p.note,
      x: hel.x,
      y: hel.y,
      z: hel.z,
      r: hel.r,
      lonDeg,
      distEarthAU,
      elongDeg,
      el: p.el
    };
  };

  const planets = PLANET_CATALOG.map(mapBody);
  const outerPlanets = OUTER_SOLAR_CATALOG.map(mapBody);
  const spacecraft = getSpacecraftHeliocentric(jd);

  return {
    T,
    earth: {
      x: earth.x,
      y: earth.y,
      z: earth.z,
      r: earth.r,
      lonDeg: earthLonDeg,
      el: EARTH_ELEMENTS
    },
    moon: {
      elongDeg: moonData.elongDeg,
      moonAge: moonData.moonAge,
      eclLon: normalizeDeg(sunData.eclLon + moonData.elongDeg)
    },
    planets,
    outerPlanets,
    spacecraft
  };
}

/**
 * Compute apparent Sun, Moon (null off-Earth), and visible planets from any solar system world.
 */
export function getSkyBodiesFromPlanet(jd, latDeg, lonDeg, viewPlanetId = 'earth', usePrecession = true) {
  if (!viewPlanetId || viewPlanetId === 'earth') {
    return {
      sun: getSunHorizontal(jd, latDeg, lonDeg),
      moon: getMoonHorizontal(jd, latDeg, lonDeg),
      planets: getPlanetsHorizontal(jd, latDeg, lonDeg, usePrecession)
    };
  }
  if (viewPlanetId === 'iss') {
    const iss = getISSOrbitState(jd);
    const sun = { ...getSunHorizontal(jd, iss.lat, iss.lon), phaseLabel: 'ISS 軌道上' };
    return {
      sun,
      moon: getMoonHorizontal(jd, iss.lat, iss.lon),
      planets: getPlanetsHorizontal(jd, iss.lat, iss.lon, usePrecession),
      iss
    };
  }

  const T = (jd - J2000_JD) / 36525.0;
  const lst = jdToLST(jd, lonDeg);
  const epsJ2000 = 23.4392911;

  const earthEntry = {
    id: 'earth', nameJa: '地球', nameEn: 'Earth', symbol: '🌍',
    colorHex: '#6cbcff', colorRgb: [108, 188, 255], hasRings: false,
    note: '私たちが暮らす水の惑星。火星や木星、土星からは美しく青く輝く星に見えます。',
    el: EARTH_ELEMENTS
  };
  const allWorlds = [earthEntry, ...PLANET_CATALOG, ...OUTER_SOLAR_CATALOG.filter((o) => !o.isComet)];
  const obsWorld = allWorlds.find((w) => w.id === viewPlanetId) || earthEntry;
  const obsHel = heliocentricEclipticJ2000(obsWorld.el, T, jd);

  // Sun as seen from observer planet (-obsHel)
  const sdx = -obsHel.x, sdy = -obsHel.y, sdz = -obsHel.z;
  const sDist = Math.hypot(sdx, sdy, sdz);
  const sLon = normalizeDeg(Math.atan2(sdy, sdx) * RAD2DEG);
  const sLat = Math.asin(clamp(sdz / Math.max(1e-6, sDist), -1, 1)) * RAD2DEG;
  const sEq0 = eclipticToEquatorial(sLon, sLat, epsJ2000);
  const sEq = usePrecession ? precessEquatorial(sEq0.ra, sEq0.dec, jd) : sEq0;
  const sHor = equatorialToHorizontal(sEq.ra, sEq.dec, lst, latDeg);
  const sun = {
    ra: sEq.ra,
    dec: sEq.dec,
    eclLon: sLon,
    distanceAU: sDist,
    alt: sHor.alt,
    az: sHor.az,
    phaseLabel: `${obsWorld.nameJa}の空`
  };

  const planets = allWorlds
    .filter((w) => w.id !== obsWorld.id)
    .map((p) => {
      const hel = heliocentricEclipticJ2000(p.el, T, jd);
      const dx = hel.x - obsHel.x;
      const dy = hel.y - obsHel.y;
      const dz = hel.z - obsHel.z;
      const delta = Math.hypot(dx, dy, dz);
      const eclLon = normalizeDeg(Math.atan2(dy, dx) * RAD2DEG);
      const eclLat = Math.asin(clamp(dz / Math.max(1e-6, delta), -1, 1)) * RAD2DEG;
      const eq0 = eclipticToEquatorial(eclLon, eclLat, epsJ2000);
      const eq = usePrecession ? precessEquatorial(eq0.ra, eq0.dec, jd) : eq0;
      const { alt, az } = equatorialToHorizontal(eq.ra, eq.dec, lst, latDeg);
      const cosAlpha = clamp((hel.r * hel.r + delta * delta - obsHel.r * obsHel.r) / Math.max(1e-6, 2 * hel.r * delta), -1, 1);
      const alphaDeg = Math.acos(cosAlpha) * RAD2DEG;
      let mag = 0;
      if (p.id === 'earth') mag = -3.86 + 5 * Math.log10(Math.max(0.01, hel.r * delta)) + 0.016 * alphaDeg;
      else if (p.id === 'uranus') mag = -7.19 + 5 * Math.log10(Math.max(0.01, hel.r * delta));
      else if (p.id === 'neptune') mag = -6.87 + 5 * Math.log10(Math.max(0.01, hel.r * delta));
      else if (p.id === 'pluto') mag = -1.0 + 5 * Math.log10(Math.max(0.01, hel.r * delta));
      else mag = approxPlanetMag(p.id, hel.r, delta, alphaDeg);

      return {
        id: p.id,
        nameJa: p.nameJa,
        nameEn: p.nameEn,
        symbol: p.symbol,
        colorHex: p.colorHex,
        colorRgb: p.colorRgb,
        hasRings: Boolean(p.hasRings),
        note: p.note,
        ra: eq.ra,
        dec: eq.dec,
        alt,
        az,
        mag,
        distEarthAU: delta,
        distSunAU: hel.r
      };
    });

  return { sun, moon: null, planets };
}

/**
 * Detect if the given JD falls within +/- maxDays of any major annual meteor shower peak.
 * Handles year-boundary wrap cleanly (e.g., Dec 31 -> Jan 4 Quadrantids).
 */
export function getActiveMeteorShower(jd, tzOffsetMinutes = 0, maxDays = 2.5) {
  const local = jdToLocalCivil(jd, tzOffsetMinutes);
  let best = null;
  let bestDist = maxDays;

  for (let i = 0; i < METEOR_SHOWERS.length; i++) {
    const sh = METEOR_SHOWERS[i];
    for (const dy of [-1, 0, 1]) {
      const peakJd = localCivilToJD(
        { year: local.year + dy, month: sh.month, day: sh.day, hour: sh.peakHour || 22, minute: 0, second: 0 },
        tzOffsetMinutes
      );
      const dist = Math.abs(jd - peakJd);
      if (dist <= bestDist) {
        bestDist = dist;
        best = sh;
      }
    }
  }
  return best;
}
