/**
 * HTML5 Canvas 2D stereographic sky renderer (Phase 1 + Phase 2 + Visual Themes).
 * Themes:
 *  - liquidGlass (default): iPhone Liquid Glass shimmer, optical multi-layer bloom,
 *    subtle prismatic rainbow diffraction flares, translucent Milky Way & nebulae
 *  - airglow: Sapphire-to-violet-to-peach atmospheric airglow, 2-layer mountain ridge,
 *    livelier shooting stars
 *  - mirrorLake: Crisp Nordic icy sky, sharp crystalline stars, live animated rippled
 *    lake reflection below the flat horizon
 */

import {
  DEG2RAD,
  clamp,
  normalizeDeg,
  jdToLST,
  jdToLocalCivil,
  getMeanObliquity,
  getPrecessionMatrix,
  applyMat3,
  eqToVec,
  vecToEq,
  galacticToEquatorial,
  eclipticToEquatorial,
  equatorialToHorizontal,
  precessEquatorial
} from '../astro/coords.js';
import {
  getSunHorizontal,
  getMoonHorizontal,
  getPlanetsHorizontal,
  getSkyBodiesFromPlanet,
  getISSOrbitState,
  VIEW_PLANET_META,
  getActiveMeteorShower
} from '../astro/solarSystem.js';

const COMPASS_LABELS = [
  { az: 0,   label: '北 N',  major: true },
  { az: 45,  label: '北東',   major: false },
  { az: 90,  label: '東 E',  major: true },
  { az: 135, label: '南東',   major: false },
  { az: 180, label: '南 S',  major: true },
  { az: 225, label: '南西',   major: false },
  { az: 270, label: '西 W',  major: true },
  { az: 315, label: '北西',   major: false }
];

const SKY_STOPS = [
  { alt: -18, z: [4, 8, 22],    m: [8, 16, 40],   h: [18, 32, 66] },
  { alt: -12, z: [7, 13, 32],   m: [15, 26, 56],  h: [30, 46, 82] },
  { alt: -6,  z: [16, 26, 58],  m: [38, 48, 86],  h: [112, 74, 84] },
  { alt: -1,  z: [28, 48, 96],  m: [76, 86, 128], h: [218, 120, 76] },
  { alt: 5,   z: [48, 96, 170], m: [104, 146, 202], h: [232, 186, 136] },
  { alt: 18,  z: [36, 98, 192], m: [88, 152, 224],  h: [176, 212, 245] }
];

const SKY_STOPS_AIRGLOW = [
  { alt: -18, z: [5, 11, 30],   m: [26, 30, 68],  h: [148, 94, 102] },
  { alt: -12, z: [8, 16, 38],   m: [36, 38, 76],  h: [168, 104, 98] },
  { alt: -6,  z: [16, 26, 58],  m: [48, 48, 88],  h: [176, 106, 94] },
  { alt: -1,  z: [28, 48, 96],  m: [76, 86, 128], h: [222, 124, 78] },
  { alt: 5,   z: [48, 96, 170], m: [104, 146, 202], h: [232, 186, 136] },
  { alt: 18,  z: [36, 98, 192], m: [88, 152, 224],  h: [176, 212, 245] }
];

const SKY_STOPS_LAKE = [
  { alt: -18, z: [4, 10, 26],   m: [10, 24, 52],  h: [28, 52, 88] },
  { alt: -12, z: [7, 15, 36],   m: [16, 32, 64],  h: [38, 62, 98] },
  { alt: -6,  z: [14, 28, 60],  m: [34, 54, 92],  h: [104, 88, 106] },
  { alt: -1,  z: [26, 48, 94],  m: [72, 92, 132], h: [204, 132, 96] },
  { alt: 5,   z: [46, 96, 168], m: [102, 148, 204], h: [226, 190, 152] },
  { alt: 18,  z: [34, 98, 192], m: [86, 152, 224],  h: [176, 214, 248] }
];

const IDENTITY_MAT3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

// Real J2000 deep-sky translucent nebulae & galaxies (Hubble-inspired rich translucent 3-color palettes)
const DEEP_SKY_NEBULAE = [
  {
    id: 'M42', nameJa: 'オリオン大星雲', nameEn: 'Orion Nebula', catalogCode: 'M42 / NGC 1976',
    kindJa: '散光星雲', con: 'Ori', ra: 83.82, dec: -5.39, angDeg: 4.4, mag: 4.0, distLy: 1344,
    c1: [255, 92, 168], c2: [64, 224, 240], c3: [255, 192, 92], alpha: 0.52, tilt: 0.30, ratio: 0.84,
    note: 'オリオンの三つ星の南に輝く有名な星形成領域。水素のピンク・マゼンタと酸素のターコイズが幾重にも重なり合う、肉眼でもぼんやり見える美しい星雲です。'
  },
  {
    id: 'M31', nameJa: 'アンドロメダ銀河', nameEn: 'Andromeda Galaxy', catalogCode: 'M31 / NGC 224',
    kindJa: '渦巻銀河', con: 'And', ra: 10.68, dec: 41.27, angDeg: 5.8, mag: 3.4, distLy: 2537000,
    c1: [255, 220, 152], c2: [122, 178, 255], c3: [212, 146, 255], alpha: 0.46, tilt: 0.66, ratio: 0.36,
    note: '天の川銀河のすぐ隣にある最大の渦巻銀河。肉眼で見える最も遠い天体のひとつで、約250万年前の光が今、地球に届いています。'
  },
  {
    id: 'M45', nameJa: 'すばる（プレアデス星団）', nameEn: 'Pleiades', catalogCode: 'M45',
    kindJa: '散開星団・反射星雲', con: 'Tau', ra: 56.75, dec: 24.12, angDeg: 3.8, mag: 1.6, distLy: 444,
    c1: [76, 186, 255], c2: [148, 224, 255], c3: [182, 146, 255], alpha: 0.48, tilt: 0.12, ratio: 0.88,
    note: 'おうし座の肩で青く輝く若い星々の集まり。星間ダストを青く照らす反射星雲に包まれ、日本では古くから「すばる」として親しまれてきました。'
  },
  {
    id: 'M8', nameJa: '干潟星雲', nameEn: 'Lagoon Nebula', catalogCode: 'M8 / NGC 6523',
    kindJa: '散光星雲', con: 'Sgr', ra: 270.92, dec: -24.38, angDeg: 4.0, mag: 6.0, distLy: 4100,
    c1: [255, 96, 148], c2: [76, 218, 224], c3: [255, 186, 98], alpha: 0.48, tilt: -0.22, ratio: 0.78,
    note: 'いて座の天の川の中にある大きな星形成星雲。暗黒帯がガス雲を二つに分けている姿が干潟のように見えることから名付けられました。'
  },
  {
    id: 'M20', nameJa: '三裂星雲', nameEn: 'Trifid Nebula', catalogCode: 'M20 / NGC 6514',
    kindJa: '散光・反射星雲', con: 'Sgr', ra: 270.60, dec: -23.03, angDeg: 2.9, mag: 6.3, distLy: 5200,
    c1: [255, 88, 152], c2: [72, 182, 255], c3: [218, 142, 255], alpha: 0.46, tilt: 0.45, ratio: 0.86,
    note: 'ピンクの輝線星雲と青い反射星雲が隣り合い、3本の暗黒帯が花びらのように切れ込む色彩豊かな天体です。'
  },
  {
    id: 'M16', nameJa: 'わし星雲', nameEn: 'Eagle Nebula', catalogCode: 'M16 / NGC 6611',
    kindJa: '散光星雲', con: 'Ser', ra: 274.70, dec: -13.80, angDeg: 3.3, mag: 6.4, distLy: 5700,
    c1: [64, 214, 198], c2: [255, 172, 86], c3: [232, 108, 182], alpha: 0.44, tilt: -0.35, ratio: 0.82,
    note: 'ハッブル望遠鏡の有名な写真「創造の柱」が撮影された星雲。ターコイズ色のガスと黄金色の柱が織りなす壮大な星のゆりかごです。'
  },
  {
    id: 'NGC7000', nameJa: '北アメリカ星雲', nameEn: 'North America Nebula', catalogCode: 'NGC 7000',
    kindJa: '散光星雲', con: 'Cyg', ra: 314.80, dec: 44.33, angDeg: 5.2, mag: 4.0, distLy: 2590,
    c1: [255, 92, 138], c2: [88, 198, 232], c3: [255, 174, 104], alpha: 0.44, tilt: 0.42, ratio: 0.74,
    note: 'はくちょう座のデネブのすぐ近くにある巨大な赤い星雲。全体のシルエットが北アメリカ大陸にそっくりなことから名付けられました。'
  },
  {
    id: 'NGC6992', nameJa: '網状星雲', nameEn: 'Veil Nebula', catalogCode: 'NGC 6992',
    kindJa: '超新星残骸', con: 'Cyg', ra: 312.80, dec: 30.72, angDeg: 4.0, mag: 7.0, distLy: 2400,
    c1: [68, 224, 245], c2: [255, 96, 158], c3: [158, 138, 255], alpha: 0.42, tilt: 0.72, ratio: 0.56,
    note: '約1万年〜2万年前の超新星爆発で広がったガスの繊細なベール。シアンとローズピンクがレース模様のように輝きます。'
  },
  {
    id: 'NGC3372', nameJa: 'カリーナ星雲', nameEn: 'Carina Nebula', catalogCode: 'NGC 3372',
    kindJa: '散光星雲', con: 'Car', ra: 161.27, dec: -59.87, angDeg: 5.4, mag: 3.0, distLy: 8500,
    c1: [255, 108, 148], c2: [64, 220, 232], c3: [255, 194, 88], alpha: 0.50, tilt: -0.30, ratio: 0.78,
    note: '南天の天の川で最大級の輝きを誇る大星雲。オリオン大星雲よりもはるかに巨大で、ハッブルやジェイムズ・ウェッブの象徴的な被写体です。'
  },
  {
    id: 'NGC2237', nameJa: 'ばら星雲', nameEn: 'Rosette Nebula', catalogCode: 'NGC 2237',
    kindJa: '散光星雲', con: 'Mon', ra: 98.00, dec: 4.95, angDeg: 3.7, mag: 5.5, distLy: 5200,
    c1: [255, 92, 136], c2: [86, 206, 236], c3: [255, 168, 114], alpha: 0.45, tilt: 0.08, ratio: 0.94,
    note: '冬の天の川に大輪のバラの花のように広がる美しい星雲。中央の若い星団の恒星風がガスを丸く吹き飛ばして花弁の形をつくっています。'
  },
  {
    id: 'LMC', nameJa: '大マゼラン雲', nameEn: 'Large Magellanic Cloud', catalogCode: 'LMC',
    kindJa: '伴銀河', con: 'Dor', ra: 80.89, dec: -69.76, angDeg: 8.2, mag: 0.9, distLy: 163000,
    c1: [148, 200, 255], c2: [228, 134, 232], c3: [92, 222, 232], alpha: 0.44, tilt: 0.50, ratio: 0.70,
    note: '天の川銀河のすぐ近くを巡る大きな伴銀河。南半球では夜空に浮かぶ光る雲のように肉眼でもはっきり見えます。'
  },
  {
    id: 'SMC', nameJa: '小マゼラン雲', nameEn: 'Small Magellanic Cloud', catalogCode: 'SMC',
    kindJa: '伴銀河', con: 'Tuc', ra: 13.18, dec: -72.83, angDeg: 5.4, mag: 2.7, distLy: 200000,
    c1: [152, 202, 255], c2: [198, 148, 255], c3: [108, 214, 236], alpha: 0.40, tilt: -0.40, ratio: 0.66,
    note: '大マゼラン雲と並ぶ南天の伴銀河。きょしちょう座の中に淡く広がり、無数の星や星雲を含んでいます。'
  }
];

export const DEEP_SKY_NEBULAE_DATA = DEEP_SKY_NEBULAE.map((n) => {
  const v = eqToVec(n.ra, n.dec);
  return { ...n, x0: v.x, y0: v.y, z0: v.z };
});

/**
 * Pure helper: resolve any searchable/selectable target into current horizontal coordinates.
 */
export function resolveTargetHorizontal(target, state, catalog) {
  if (!target || !state) return null;
  const { jd, observer, layers } = state;
  const usePrec = Boolean(layers && layers.precession);
  const viewPlanet = state.viewPlanet || 'earth';
  const iss = viewPlanet === 'iss' ? getISSOrbitState(jd) : null;
  const effLat = iss ? iss.lat : observer.lat;
  const effLon = iss ? iss.lon : observer.lon;
  const lst = jdToLST(jd, effLon);

  const sky = getSkyBodiesFromPlanet(jd, observer.lat, observer.lon, viewPlanet, usePrec);
  if (target.type === 'sun') {
    return { az: sky.sun.az, alt: sky.sun.alt, label: '太陽', targetFov: 44 };
  }
  if (target.type === 'moon') {
    if (!sky.moon) return null;
    return { az: sky.moon.az, alt: sky.moon.alt, label: '月', targetFov: 42 };
  }
  if (target.type === 'planet') {
    const pl = sky.planets.find((p) => p.id === target.id);
    if (!pl) return null;
    return { az: pl.az, alt: pl.alt, label: pl.nameJa, targetFov: 46 };
  }
  if (target.type === 'star') {
    const star = catalog.starById.get(target.id);
    if (!star) return null;
    const eq = usePrec ? precessEquatorial(star.ra, star.dec, jd) : { ra: star.ra, dec: star.dec };
    const h = equatorialToHorizontal(eq.ra, eq.dec, lst, effLat);
    return { az: h.az, alt: h.alt, label: star.nameJa || star.nameEn || star.bayer || star.id, targetFov: 48 };
  }
  if (target.type === 'constellation') {
    const con = catalog.constellationById.get(target.id);
    if (!con) return null;
    const eq = usePrec ? precessEquatorial(con.ra, con.dec, jd) : { ra: con.ra, dec: con.dec };
    const h = equatorialToHorizontal(eq.ra, eq.dec, lst, effLat);
    return { az: h.az, alt: h.alt, label: con.nameJa, targetFov: 68 };
  }
  if (target.type === 'nebula') {
    const neb = DEEP_SKY_NEBULAE_DATA.find((n) => n.id === target.id);
    if (!neb) return null;
    const eq = usePrec ? precessEquatorial(neb.ra, neb.dec, jd) : { ra: neb.ra, dec: neb.dec };
    const h = equatorialToHorizontal(eq.ra, eq.dec, lst, effLat);
    return { az: h.az, alt: h.alt, label: neb.nameJa, targetFov: 38 };
  }
  return null;
}

/**
 * Draw an asymmetric, Hubble-inspired translucent multi-lobe misty nebula cloud.
 * Shared by live sky renderer and circular PNG card exporter.
 */
export function drawNebulaMistyCloud(ctx, x, y, rMajor, nebula, strength, nightVision = false) {
  const a = nebula.alpha * strength;
  if (a < 0.008 || rMajor < 3) return;

  const [c1r, c1g, c1b] = nvRgb(nebula.c1, nightVision);
  const [c2r, c2g, c2b] = nvRgb(nebula.c2, nightVision);
  const [c3r, c3g, c3b] = nvRgb(nebula.c3 || nebula.c1, nightVision);

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(nebula.tilt);
  ctx.scale(1, nebula.ratio);

  const lobes = [
    { ox: 0.0,   oy: 0.0,   rs: 1.05, r: c1r, g: c1g, b: c1b, w: 0.72 },
    { ox: 0.24,  oy: -0.15, rs: 0.78, r: c2r, g: c2g, b: c2b, w: 0.78 },
    { ox: -0.25, oy: 0.16,  rs: 0.70, r: c3r, g: c3g, b: c3b, w: 0.64 },
    { ox: -0.12, oy: -0.22, rs: 0.56, r: c1r, g: c1g, b: c1b, w: 0.52 },
    { ox: 0.15,  oy: 0.23,  rs: 0.50, r: c2r, g: c2g, b: c2b, w: 0.48 }
  ];

  for (let k = 0; k < lobes.length; k++) {
    const lb = lobes[k];
    const lx = rMajor * lb.ox;
    const ly = rMajor * lb.oy;
    const lr = rMajor * lb.rs;
    const la = clamp(a * lb.w, 0, 0.72);
    const g = ctx.createRadialGradient(lx, ly, 0, lx, ly, lr);
    g.addColorStop(0.0, `rgba(${lb.r},${lb.g},${lb.b},${la.toFixed(3)})`);
    g.addColorStop(0.45, `rgba(${lb.r},${lb.g},${lb.b},${(la * 0.44).toFixed(3)})`);
    g.addColorStop(1.0, `rgba(${lb.r},${lb.g},${lb.b},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(lx, ly, lr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Soft color-tinted misty core (avoid washing colors out to pure white)
  const rCore = rMajor * 0.34;
  const cr = Math.min(255, Math.round((c1r + c2r) * 0.5 + 32));
  const cg = Math.min(255, Math.round((c1g + c2g) * 0.5 + 32));
  const cb = Math.min(255, Math.round((c1b + c2b) * 0.5 + 32));
  const core = ctx.createRadialGradient(0, 0, 0, 0, 0, rCore);
  core.addColorStop(0, nightVision ? `rgba(255, 118, 102, ${(a * 0.45).toFixed(3)})` : `rgba(${cr},${cg},${cb},${clamp(a * 0.58, 0, 0.58).toFixed(3)})`);
  core.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(0, 0, rCore, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpRgb(c1, c2, t) {
  return [
    Math.round(lerp(c1[0], c2[0], t)),
    Math.round(lerp(c1[1], c2[1], t)),
    Math.round(lerp(c1[2], c2[2], t))
  ];
}

function nvRgb(rgb, nightVision) {
  if (!nightVision) return rgb;
  const lum = Math.round(0.30 * rgb[0] + 0.59 * rgb[1] + 0.11 * rgb[2]);
  return [lum, 0, 0];
}

function rgbStr(rgb, a = 1, nightVision = false) {
  const c = nvRgb(rgb, nightVision);
  return a >= 1
    ? `rgb(${c[0]},${c[1]},${c[2]})`
    : `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`;
}

function sampleSkyPalette(sunAlt, theme) {
  const stops = theme === 'airglow'
    ? SKY_STOPS_AIRGLOW
    : theme === 'mirrorLake'
      ? SKY_STOPS_LAKE
      : SKY_STOPS;
  if (sunAlt <= stops[0].alt) return stops[0];
  const last = stops[stops.length - 1];
  if (sunAlt >= last.alt) return last;
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (sunAlt >= a.alt && sunAlt <= b.alt) {
      const t = (sunAlt - a.alt) / (b.alt - a.alt);
      return {
        z: lerpRgb(a.z, b.z, t),
        m: lerpRgb(a.m, b.m, t),
        h: lerpRgb(a.h, b.h, t)
      };
    }
  }
  return stops[0];
}

function computeStarVisibility(sunAlt) {
  return clamp((-sunAlt + 4) / 18, 0, 1);
}

function horizonRidgeDeg(azDeg, layerOffset = 0, ampScale = 1) {
  const r = (azDeg + layerOffset) * DEG2RAD;
  const wave =
    0.55 * Math.sin(r * 3 + 0.4) +
    0.35 * Math.sin(r * 7 + 1.9) +
    0.22 * Math.sin(r * 13 + 0.8) +
    0.14 * Math.sin(r * 23 + 2.7);
  return Math.max(0.0, (0.72 + wave * 0.65) * ampScale);
}

function pointToSegmentDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function boxesOverlap(a, b, pad = 2) {
  return !(
    a.x2 + pad < b.x1 ||
    a.x1 - pad > b.x2 ||
    a.y2 + pad < b.y1 ||
    a.y1 - pad > b.y2
  );
}

function buildMilkyWayPatches() {
  const patches = [];
  for (let i = 0; i < 96; i++) {
    const l = (i / 96) * 360;
    const wave = Math.sin(l * DEG2RAD * 3.1 + 0.7) * 2.5 + Math.cos(l * DEG2RAD * 5.3) * 1.4;
    const b = wave * 0.7;

    const centerDist = Math.min(Math.abs(l), Math.abs(l - 360));
    const cygDist = Math.abs(l - 75);
    const carDist = Math.abs(l - 285);
    const boostCenter = Math.exp(-(centerDist * centerDist) / 1400);
    const boostCyg = Math.exp(-(cygDist * cygDist) / 900) * 0.65;
    const boostCar = Math.exp(-(carDist * carDist) / 900) * 0.6;
    const alpha = clamp(0.036 + boostCenter * 0.095 + boostCyg * 0.055 + boostCar * 0.048, 0.028, 0.16);
    const angDeg = 8.0 + boostCenter * 5.2 + (i % 3) * 1.4;

    const eq = galacticToEquatorial(l, b);
    const vec = eqToVec(eq.ra, eq.dec);
    const violetTint = Math.sin(l * DEG2RAD * 3.8 + 0.5) > 0.0;
    patches.push({ x0: vec.x, y0: vec.y, z0: vec.z, angDeg, alpha, violetTint });

    if (i % 2 === 0) {
      const side = (i % 4 === 0 ? 1 : -1) * (4.8 + (i % 5) * 0.7);
      const eq2 = galacticToEquatorial(l + 1.8, b + side);
      const vec2 = eqToVec(eq2.ra, eq2.dec);
      patches.push({
        x0: vec2.x,
        y0: vec2.y,
        z0: vec2.z,
        angDeg: angDeg * 0.88,
        alpha: alpha * 0.48,
        violetTint: !violetTint
      });
    }
  }
  return patches;
}

/**
 * Deterministic faint background stardust (~900 stars across the celestial sphere).
 */
function buildBackgroundStardust(count = 900) {
  let seed = 133791;
  function rand() {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const palette = [
    [206, 224, 255],
    [244, 248, 255],
    [255, 236, 210],
    [214, 206, 255]
  ];
  const dust = [];
  for (let i = 0; i < count; i++) {
    const z = rand() * 2 - 1;
    const phi = rand() * Math.PI * 2;
    const r = Math.sqrt(Math.max(0, 1 - z * z));
    const mag = 5.2 + rand() * 1.4;
    const size = 0.85 + Math.pow(rand(), 2.2) * 1.1;
    const alpha = 0.16 + Math.pow(rand(), 1.8) * 0.50;
    const rgb = palette[Math.floor(rand() * palette.length)];
    dust.push({ x0: r * Math.cos(phi), y0: r * Math.sin(phi), z0: z, mag, size, alpha, rgb });
  }
  return dust;
}

function buildDeepSkyNebulae() {
  return DEEP_SKY_NEBULAE.map((n) => {
    const v = eqToVec(n.ra, n.dec);
    return { ...n, x0: v.x, y0: v.y, z0: v.z };
  });
}

/**
 * Draw a crisp Moon phase graphic on any Canvas 2D context.
 * Shared by live sky renderer, highlight modal preview, and star card exporter.
 */
export function drawMoonPhaseDisc(ctx, cx, cy, radius, elongDeg, limbAngleRad, nightVision = false) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(limbAngleRad);

  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fillStyle = nightVision ? 'rgba(54, 10, 8, 0.94)' : 'rgba(22, 28, 44, 0.92)';
  ctx.fill();

  const phaseCos = Math.cos(elongDeg * DEG2RAD);
  const absCos = Math.abs(phaseCos);
  const isFull = elongDeg > 176 && elongDeg < 184;
  const isNew = elongDeg < 4 || elongDeg > 356;

  const litFill = nightVision ? '#ff8b78' : '#f4efd8';
  const darkFill = nightVision ? 'rgba(54, 10, 8, 0.94)' : 'rgba(22, 28, 44, 0.92)';

  if (!isNew) {
    ctx.beginPath();
    if (isFull) {
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fillStyle = litFill;
      ctx.fill();
    } else {
      ctx.arc(0, 0, radius, -Math.PI / 2, Math.PI / 2, false);
      ctx.closePath();
      ctx.fillStyle = litFill;
      ctx.fill();

      if (absCos > 0.01) {
        ctx.beginPath();
        ctx.ellipse(0, 0, radius * absCos, radius, 0, 0, Math.PI * 2);
        ctx.fillStyle = phaseCos < 0 ? litFill : darkFill;
        ctx.fill();
      }
    }
  }

  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.strokeStyle = nightVision ? 'rgba(255, 110, 96, 0.35)' : 'rgba(235, 228, 200, 0.32)';
  ctx.lineWidth = Math.max(0.7, radius * 0.045);
  ctx.stroke();

  ctx.restore();
}

export function createSkyRenderer(canvas, catalog, store, onManualPan, onMeteorSpawn, onMusicBoxNote) {
  const ctx = canvas.getContext('2d');
  let width = 1;
  let height = 1;
  let dpr = 1;

  // Offscreen scratch canvas for Mirror Lake live water reflection
  const lakeScratch = document.createElement('canvas');
  const lakeCtx = lakeScratch.getContext('2d');

  const milkyWayPatches = buildMilkyWayPatches();
  const backgroundDust = buildBackgroundStardust(900);
  const precessionCircleVecs = [];
  for (let lon = 0; lon <= 360; lon += 4) {
    const eq = eclipticToEquatorial(lon, 90 - 23.4392911, 23.4392911);
    precessionCircleVecs.push(eqToVec(eq.ra, eq.dec));
  }

  // Occasional delicate shooting stars state pool (max 1 at a time, longer calm intervals)
  const meteors = [];
  let nextMeteorAtMs = performance.now() + 6500 + Math.random() * 4500;

  // Starry Music Box vertical meridian scan-line tracking & ripples
  const prevMusicX = new Map();
  const musicCooldown = new Map();
  const musicRipples = [];
  let renderedMusicDust = [];
  let lastMusicGlobalMs = 0;
  let exportingCleanFrame = false;

  let renderedStars = [];
  let renderedConstellationSegments = [];
  let renderedConstellationLabels = [];
  let renderedSolarTargets = [];
  let renderedNebulaTargets = [];

  let camBasis = null;
  let lastSunHoriz = null;

  function resize() {
    const rect = canvas.getBoundingClientRect();
    width = Math.max(1, rect.width);
    height = Math.max(1, rect.height);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    lakeScratch.width = canvas.width;
    lakeScratch.height = canvas.height;
  }

  const ro = new ResizeObserver(() => {
    resize();
    render(performance.now());
  });
  ro.observe(canvas);
  resize();

  function buildCameraBasis(camAltDeg, camAzDeg, fovDeg) {
    const alt = camAltDeg * DEG2RAD;
    const az = camAzDeg * DEG2RAD;
    const cosAlt = Math.cos(alt);
    const sinAlt = Math.sin(alt);
    const cosAz = Math.cos(az);
    const sinAz = Math.sin(az);

    const fx = cosAlt * sinAz;
    const fy = cosAlt * cosAz;
    const fz = sinAlt;

    const rx = cosAz;
    const ry = -sinAz;
    const rz = 0;

    const ux = ry * fz - rz * fy;
    const uy = rz * fx - rx * fz;
    const uz = rx * fy - ry * fx;

    const minDim = Math.min(width, height);
    const focal = (minDim * 0.5) / Math.tan((fovDeg * DEG2RAD) / 4);

    return {
      fx, fy, fz,
      rx, ry, rz,
      ux, uy, uz,
      cx: width * 0.5,
      cy: height * 0.5,
      focal
    };
  }

  function projectHorizontal(altDeg, azDeg, basis = camBasis) {
    const alt = altDeg * DEG2RAD;
    const az = azDeg * DEG2RAD;
    const cosAlt = Math.cos(alt);
    const vx = cosAlt * Math.sin(az);
    const vy = cosAlt * Math.cos(az);
    const vz = Math.sin(alt);

    const z = vx * basis.fx + vy * basis.fy + vz * basis.fz;
    if (z <= -0.82) return null;

    const x = vx * basis.rx + vy * basis.ry + vz * basis.rz;
    const y = vx * basis.ux + vy * basis.uy + vz * basis.uz;

    const k = basis.focal / (1 + z);
    return {
      x: basis.cx + x * k,
      y: basis.cy - y * k,
      z
    };
  }

  function drawSkyBackground(sunHoriz, basis, lightPollution, nightVision, theme, viewPlanet = 'earth') {
    const palette = sampleSkyPalette(sunHoriz.alt, theme);
    const meta = VIEW_PLANET_META[viewPlanet] || VIEW_PLANET_META.earth;
    const skyType = meta.skyType || 'earth';
    const topProj = projectHorizontal(89.5, store.getState().camera.az, basis);
    const horProj = projectHorizontal(0, store.getState().camera.az, basis);

    let yTop = 0;
    let yHor = height;
    if (topProj && horProj && Math.abs(horProj.y - topProj.y) > 20) {
      yTop = topProj.y;
      yHor = horProj.y;
    }

    const grad = ctx.createLinearGradient(0, Math.min(yTop, yHor - 10), 0, Math.max(yHor, height * 0.92));
    if (nightVision) {
      grad.addColorStop(0, '#090101');
      grad.addColorStop(0.6, '#140302');
      grad.addColorStop(1, '#260604');
    } else if (skyType === 'iss') {
      grad.addColorStop(0, '#000004');
      grad.addColorStop(0.65, '#01030b');
      grad.addColorStop(1, '#030612');
    } else if (skyType === 'airless') {
      grad.addColorStop(0, '#000003');
      grad.addColorStop(0.7, '#020309');
      grad.addColorStop(1, '#080b16');
    } else if (skyType === 'mars') {
      const df = clamp((sunHoriz.alt + 12) / 28, 0, 1);
      grad.addColorStop(0, rgbStr(lerpRgb([4, 6, 18], [86, 48, 36], df)));
      grad.addColorStop(0.55, rgbStr(lerpRgb([14, 10, 22], [148, 86, 56], df)));
      grad.addColorStop(1, rgbStr(lerpRgb([36, 22, 24], [198, 126, 82], df)));
    } else if (skyType === 'venus') {
      const df = clamp((sunHoriz.alt + 14) / 28, 0, 1);
      grad.addColorStop(0, rgbStr(lerpRgb([10, 8, 14], [122, 92, 42], df)));
      grad.addColorStop(1, rgbStr(lerpRgb([34, 24, 18], [218, 168, 88], df)));
    } else if (skyType === 'gas' || skyType === 'saturn') {
      const df = clamp((sunHoriz.alt + 12) / 28, 0, 1);
      grad.addColorStop(0, rgbStr(lerpRgb([4, 6, 16], [56, 44, 34], df)));
      grad.addColorStop(1, rgbStr(lerpRgb([18, 14, 22], [138, 108, 72], df)));
    } else if (skyType === 'ice') {
      const df = clamp((sunHoriz.alt + 12) / 28, 0, 1);
      grad.addColorStop(0, rgbStr(lerpRgb([2, 6, 18], [14, 48, 86], df)));
      grad.addColorStop(1, rgbStr(lerpRgb([6, 16, 36], [42, 108, 148], df)));
    } else if (theme === 'airglow' && sunHoriz.alt < -4) {
      grad.addColorStop(0, rgbStr(palette.z));
      grad.addColorStop(0.46, rgbStr(palette.m));
      grad.addColorStop(0.84, rgbStr(palette.h));
      grad.addColorStop(1, 'rgb(34, 24, 44)');
    } else {
      grad.addColorStop(0, rgbStr(palette.z));
      grad.addColorStop(0.56, rgbStr(palette.m));
      grad.addColorStop(1, rgbStr(palette.h));
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Vacuum of space: skip atmospheric airglow, urban light pollution & twilight wash
    if (skyType === 'iss' || skyType === 'airless') return;

    // Subtle atmospheric airglow veil for airglow theme
    if (!nightVision && theme === 'airglow' && sunHoriz.alt < -6 && yHor > 40 && yHor < height + 120) {
      const bandH = Math.max(90, height * 0.24);
      const glow = ctx.createLinearGradient(0, yHor - bandH, 0, yHor + 20);
      glow.addColorStop(0, 'rgba(92, 68, 128, 0)');
      glow.addColorStop(0.55, 'rgba(168, 102, 122, 0.20)');
      glow.addColorStop(0.92, 'rgba(228, 146, 112, 0.28)');
      glow.addColorStop(1, 'rgba(40, 26, 48, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, yHor - bandH, width, bandH + 20);
    }

    // Light pollution urban skyglow along horizon at night
    const lpNorm = lightPollution / 100;
    if (lpNorm > 0.25 && sunHoriz.alt < -4) {
      const nightFactor = clamp((-sunHoriz.alt - 4) / 10, 0, 1);
      const glowAlpha = (lpNorm - 0.25) * 0.54 * nightFactor;
      const lpGrad = ctx.createLinearGradient(0, Math.min(yHor, height) - height * 0.48, 0, Math.max(yHor, height));
      lpGrad.addColorStop(0, nightVision ? 'rgba(60, 0, 0, 0)' : 'rgba(65, 58, 92, 0)');
      lpGrad.addColorStop(
        1,
        nightVision
          ? `rgba(120, 12, 8, ${(glowAlpha * 0.7).toFixed(3)})`
          : `rgba(196, 132, 86, ${glowAlpha.toFixed(3)})`
      );
      ctx.fillStyle = lpGrad;
      ctx.fillRect(0, 0, width, height);
    }

    // Warm directional twilight / sunrise / sunset glow around Sun azimuth
    if (sunHoriz.alt > -16 && sunHoriz.alt < 12) {
      const glowStrength = sunHoriz.alt >= 0
        ? clamp(1 - sunHoriz.alt / 12, 0, 1) * 0.55
        : clamp((sunHoriz.alt + 16) / 16, 0, 1) * 0.65;
      const glowPos = projectHorizontal(Math.max(0, sunHoriz.alt), sunHoriz.az, basis);
      if (glowPos) {
        const radius = Math.max(width, height) * 0.62;
        const sunGrad = ctx.createRadialGradient(glowPos.x, glowPos.y, 0, glowPos.x, glowPos.y, radius);
        sunGrad.addColorStop(0, rgbStr([255, 168, 92], glowStrength * 0.72, nightVision));
        sunGrad.addColorStop(0.32, rgbStr([220, 102, 74], glowStrength * 0.36, nightVision));
        sunGrad.addColorStop(1, 'rgba(20, 28, 60, 0)');
        ctx.fillStyle = sunGrad;
        ctx.fillRect(0, 0, width, height);
      }
    }
  }

  function drawMilkyWay(precMat, lst, lat, basis, starVis, lightPollution, nightVision, showHorizon, theme) {
    const lpAtten = Math.pow(clamp(1 - lightPollution / 100, 0, 1), 1.45);
    const strength = starVis * lpAtten;
    if (strength < 0.05) return;

    const pxPerDeg = basis.focal * 0.5 * DEG2RAD;
    ctx.save();
    if (!nightVision) ctx.globalCompositeOperation = 'screen';

    for (let i = 0; i < milkyWayPatches.length; i++) {
      const mp = milkyWayPatches[i];
      const pv = applyMat3(precMat, mp.x0, mp.y0, mp.z0);
      const eq = vecToEq(pv.x, pv.y, pv.z);
      const h = equatorialToHorizontal(eq.ra, eq.dec, lst, lat);
      if (showHorizon && h.alt < -8) continue;

      const p = projectHorizontal(h.alt, h.az, basis);
      if (!p) continue;
      const rPx = clamp(mp.angDeg * pxPerDeg * (1.9 / (1 + Math.max(-0.5, p.z))), 30, 300);
      if (p.x < -rPx || p.x > width + rPx || p.y < -rPx || p.y > height + rPx) continue;

      const a = mp.alpha * strength * (theme === 'mirrorLake' ? 0.78 : 1.0);
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rPx);
      if (nightVision) {
        g.addColorStop(0, `rgba(188, 28, 20, ${a.toFixed(3)})`);
        g.addColorStop(0.5, `rgba(110, 12, 8, ${(a * 0.42).toFixed(3)})`);
        g.addColorStop(1, 'rgba(60, 0, 0, 0)');
      } else if (mp.violetTint && theme === 'liquidGlass') {
        g.addColorStop(0, `rgba(164, 152, 245, ${(a * 0.76).toFixed(3)})`);
        g.addColorStop(0.45, `rgba(112, 148, 224, ${(a * 0.44).toFixed(3)})`);
        g.addColorStop(1, 'rgba(40, 62, 120, 0)');
      } else if (theme === 'airglow') {
        g.addColorStop(0, `rgba(196, 190, 232, ${(a * 0.75).toFixed(3)})`);
        g.addColorStop(0.48, `rgba(148, 156, 206, ${(a * 0.40).toFixed(3)})`);
        g.addColorStop(1, 'rgba(60, 66, 118, 0)');
      } else {
        g.addColorStop(0, `rgba(132, 188, 246, ${(a * 0.88).toFixed(3)})`);
        g.addColorStop(0.45, `rgba(98, 142, 212, ${(a * 0.48).toFixed(3)})`);
        g.addColorStop(1, 'rgba(46, 72, 132, 0)');
      }
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, rPx, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawDeepSkyNebulae(precMat, lst, lat, basis, starVis, lightPollution, nightVision, showHorizon) {
    renderedNebulaTargets = [];
    const lpAtten = clamp(Math.pow(clamp(1 - lightPollution / 100, 0, 1), 1.05) * (lightPollution <= 40 ? 1.12 : 1.0), 0, 1);
    const strength = starVis * lpAtten;
    if (strength < 0.06) return;

    const pxPerDeg = basis.focal * 0.5 * DEG2RAD;
    ctx.save();
    if (!nightVision) ctx.globalCompositeOperation = 'screen';

    for (let i = 0; i < DEEP_SKY_NEBULAE_DATA.length; i++) {
      const n = DEEP_SKY_NEBULAE_DATA[i];
      const pv = applyMat3(precMat, n.x0, n.y0, n.z0);
      const eq = vecToEq(pv.x, pv.y, pv.z);
      const h = equatorialToHorizontal(eq.ra, eq.dec, lst, lat);
      if (showHorizon && h.alt < -4) continue;

      const p = projectHorizontal(h.alt, h.az, basis);
      if (!p) continue;
      const rMajor = clamp(n.angDeg * pxPerDeg * 2.5, 28, 220);
      if (p.x < -rMajor || p.x > width + rMajor || p.y < -rMajor || p.y > height + rMajor) continue;

      drawNebulaMistyCloud(ctx, p.x, p.y, rMajor, n, strength, nightVision);
      renderedNebulaTargets.push({
        type: 'nebula',
        id: n.id,
        nebula: n,
        horiz: h,
        x: p.x,
        y: p.y,
        r: clamp(rMajor * 0.55, 22, 46),
        rMajor,
        box: null
      });
    }
    ctx.restore();
  }

  function drawBackgroundDust(precMat, lst, lat, basis, starVis, limitingMag, nightVision, showHorizon, collectMusicDust = false) {
    renderedMusicDust = [];
    if (starVis < 0.12 || limitingMag < 4.2) return;
    const lpVis = clamp((limitingMag - 3.6) / 2.2, 0, 1);
    const baseVis = starVis * lpVis;
    if (baseVis < 0.06) return;

    const scanCx = width * 0.5;
    const scanBand = width * 0.3;
    ctx.save();
    for (let i = 0; i < backgroundDust.length; i++) {
      const d = backgroundDust[i];
      const pv = applyMat3(precMat, d.x0, d.y0, d.z0);
      const eq = vecToEq(pv.x, pv.y, pv.z);
      const h = equatorialToHorizontal(eq.ra, eq.dec, lst, lat);
      if (showHorizon && h.alt < 0.2) continue;
      const p = projectHorizontal(h.alt, h.az, basis);
      if (!p || p.x < 0 || p.x > width || p.y < 0 || p.y > height) continue;

      const altFade = h.alt < 12 ? clamp(h.alt / 12, 0.2, 1) : 1;
      const a = d.alpha * baseVis * altFade;
      if (a < 0.05) continue;
      const [r, g, b] = nvRgb(d.rgb, nightVision);
      ctx.fillStyle = `rgba(${r},${g},${b},${a.toFixed(3)})`;
      ctx.fillRect(p.x - d.size * 0.5, p.y - d.size * 0.5, d.size, d.size);

      if (collectMusicDust && d.mag <= 6.2 && Math.abs(p.x - scanCx) < scanBand) {
        renderedMusicDust.push({ id: i, x: p.x, y: p.y, mag: d.mag, rgb: d.rgb });
      }
    }
    ctx.restore();
  }

  function drawRadiantMarker(rx, ry, shower, nightVision, starVis, tSec) {
    const pulse = 0.72 + 0.28 * Math.sin(tSec * 2.8);
    const a = 0.76 * starVis * pulse;
    ctx.save();
    ctx.strokeStyle = rgbStr([184, 224, 255], a * 0.8, nightVision);
    ctx.lineWidth = 1.1;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.arc(rx, ry, 13, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // 6 delicate outward radial ticks showing meteor direction
    for (let k = 0; k < 6; k++) {
      const ang = (k / 6) * Math.PI * 2 + 0.2;
      ctx.beginPath();
      ctx.moveTo(rx + Math.cos(ang) * 16, ry + Math.sin(ang) * 16);
      ctx.lineTo(rx + Math.cos(ang) * 23, ry + Math.sin(ang) * 23);
      ctx.stroke();
    }

    ctx.fillStyle = rgbStr([255, 240, 200], a * 0.9, nightVision);
    ctx.beginPath();
    ctx.arc(rx, ry, 2.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = '11px "Hiragino Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = rgbStr([206, 232, 255], 0.88 * starVis, nightVision);
    ctx.fillText(`✦ ${shower.nameJa} 放射点`, rx, ry - 26);
    ctx.restore();
  }

  function updateAndDrawShootingStars(nowMs, starVis, nightVision, theme, showHorizon, activeShower, radiantScreen, tSec) {
    if (starVis < 0.32) {
      meteors.length = 0;
      return;
    }

    const hasRadiant = Boolean(activeShower && radiantScreen);
    if (hasRadiant) {
      drawRadiantMarker(radiantScreen.x, radiantScreen.y, activeShower, nightVision, starVis, tSec);
    }

    const isAirglow = theme === 'airglow';
    const maxMeteors = hasRadiant ? 2 : 1;
    if (nowMs >= nextMeteorAtMs && meteors.length < maxMeteors) {
      let spawned = false;
      if (hasRadiant) {
        // Physically radiate outward from active meteor shower radiant
        const theta = Math.random() * Math.PI * 2;
        const dist0 = 38 + Math.random() * 190;
        const sx = radiantScreen.x + Math.cos(theta) * dist0;
        const sy = radiantScreen.y + Math.sin(theta) * dist0;
        const len = clamp(34 + dist0 * 0.28, 42, 102);
        if (sx >= 20 && sx <= width - 20 && sy >= 20 && sy <= height * 0.82) {
          meteors.push({
            startMs: nowMs,
            durMs: 520 + Math.random() * 340,
            x0: sx,
            y0: sy,
            dx: Math.cos(theta) * len,
            dy: Math.sin(theta) * len
          });
          spawned = true;
        }
      }
      if (!spawned) {
        const startX = width * (0.14 + Math.random() * 0.66);
        const startY = height * (0.06 + Math.random() * 0.32);
        const angle = (Math.random() < 0.65 ? 1 : -1) * (0.36 + Math.random() * 0.34);
        const len = 52 + Math.random() * 58;
        meteors.push({
          startMs: nowMs,
          durMs: 550 + Math.random() * 380,
          x0: startX,
          y0: startY,
          dx: Math.cos(angle) * len * (angle > 0 ? 1 : -1),
          dy: Math.abs(Math.sin(angle) * len) + 14
        });
      }
      if (onMeteorSpawn) onMeteorSpawn();
      nextMeteorAtMs = nowMs + (hasRadiant
        ? 5500 + Math.random() * 6500
        : isAirglow
          ? 9500 + Math.random() * 10500
          : 14000 + Math.random() * 14000);
    }

    ctx.save();
    for (let i = meteors.length - 1; i >= 0; i--) {
      const m = meteors[i];
      const u = (nowMs - m.startMs) / m.durMs;
      if (u >= 1) {
        meteors.splice(i, 1);
        continue;
      }
      const headU = clamp(u * 1.15, 0, 1);
      const tailU = clamp(headU - 0.56, 0, 1);
      const fade = Math.sin(u * Math.PI);
      const a = fade * starVis * (isAirglow ? 0.86 : 0.78);
      if (showHorizon && m.y0 + m.dy * headU > height * 0.88) continue;

      const hx = m.x0 + m.dx * headU;
      const hy = m.y0 + m.dy * headU;
      const tx = m.x0 + m.dx * tailU;
      const ty = m.y0 + m.dy * tailU;

      const grad = ctx.createLinearGradient(tx, ty, hx, hy);
      if (nightVision) {
        grad.addColorStop(0, 'rgba(180, 30, 20, 0)');
        grad.addColorStop(0.65, `rgba(255, 88, 72, ${(a * 0.45).toFixed(3)})`);
        grad.addColorStop(1, `rgba(255, 180, 165, ${a.toFixed(3)})`);
      } else {
        grad.addColorStop(0, 'rgba(148, 206, 255, 0)');
        grad.addColorStop(0.55, `rgba(182, 222, 255, ${(a * 0.48).toFixed(3)})`);
        grad.addColorStop(1, `rgba(255, 250, 236, ${a.toFixed(3)})`);
      }

      ctx.strokeStyle = grad;
      ctx.lineWidth = 1.15;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(hx, hy);
      ctx.stroke();

      const hGlow = ctx.createRadialGradient(hx, hy, 0, hx, hy, 4.2);
      hGlow.addColorStop(0, nightVision ? `rgba(255, 195, 180, ${(a * 0.9).toFixed(3)})` : `rgba(255, 252, 240, ${(a * 0.9).toFixed(3)})`);
      hGlow.addColorStop(1, 'rgba(180, 220, 255, 0)');
      ctx.fillStyle = hGlow;
      ctx.beginPath();
      ctx.arc(hx, hy, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawGreatCurve(points, strokeStyle, lineWidth = 1, dashed = false) {
    ctx.save();
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    if (dashed) ctx.setLineDash([5, 5]);
    ctx.beginPath();
    let started = false;
    let prev = null;
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (!p || (prev && Math.hypot(p.x - prev.x, p.y - prev.y) > Math.max(width, height) * 0.45)) {
        started = false;
        prev = p;
        continue;
      }
      if (!started) {
        ctx.moveTo(p.x, p.y);
        started = true;
      } else {
        ctx.lineTo(p.x, p.y);
      }
      prev = p;
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawEquatorialGrid(lst, lat, basis, alphaScale, nightVision) {
    const col = rgbStr([116, 164, 240], 0.22 * alphaScale, nightVision);
    const eqCol = rgbStr([140, 194, 255], 0.42 * alphaScale, nightVision);

    for (let dec = -75; dec <= 75; dec += 15) {
      const pts = [];
      for (let ra = 0; ra <= 360; ra += 4) {
        const h = equatorialToHorizontal(ra, dec, lst, lat);
        pts.push(projectHorizontal(h.alt, h.az, basis));
      }
      drawGreatCurve(pts, dec === 0 ? eqCol : col, dec === 0 ? 1.25 : 0.75);
    }

    for (let ra = 0; ra < 360; ra += 30) {
      const pts = [];
      for (let dec = -84; dec <= 84; dec += 4) {
        const h = equatorialToHorizontal(ra, dec, lst, lat);
        pts.push(projectHorizontal(h.alt, h.az, basis));
      }
      drawGreatCurve(pts, col, 0.75);
    }

    ctx.save();
    ctx.font = '10px ui-monospace, monospace';
    ctx.fillStyle = rgbStr([155, 198, 255], 0.62 * alphaScale, nightVision);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let hIdx = 0; hIdx < 24; hIdx += 2) {
      const h = equatorialToHorizontal(hIdx * 15, 0, lst, lat);
      if (h.alt < 1) continue;
      const p = projectHorizontal(h.alt, h.az, basis);
      if (p && p.x > 16 && p.x < width - 16 && p.y > 48 && p.y < height - 16) {
        ctx.fillText(`${hIdx}h`, p.x, p.y - 7);
      }
    }
    ctx.restore();
  }

  function drawPrecessionGuides(precMat, lst, lat, basis, alphaScale, nightVision, showHorizon, epochYear) {
    const circleCol = rgbStr([255, 180, 110], 0.34 * alphaScale, nightVision);
    const pts = [];
    for (let i = 0; i < precessionCircleVecs.length; i++) {
      const v = precessionCircleVecs[i];
      const pv = applyMat3(precMat, v.x, v.y, v.z);
      const eq = vecToEq(pv.x, pv.y, pv.z);
      const h = equatorialToHorizontal(eq.ra, eq.dec, lst, lat);
      pts.push(showHorizon && h.alt < -2 ? null : projectHorizontal(h.alt, h.az, basis));
    }
    drawGreatCurve(pts, circleCol, 1.0, true);

    const ncpH = equatorialToHorizontal(0, 90, lst, lat);
    if (!showHorizon || ncpH.alt >= -1) {
      const p = projectHorizontal(ncpH.alt, ncpH.az, basis);
      if (p && p.x > 10 && p.x < width - 10 && p.y > 40 && p.y < height - 10) {
        ctx.save();
        ctx.strokeStyle = rgbStr([255, 198, 128], 0.85 * alphaScale, nightVision);
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(p.x - 7, p.y); ctx.lineTo(p.x + 7, p.y);
        ctx.moveTo(p.x, p.y - 7); ctx.lineTo(p.x, p.y + 7);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.font = '10.5px "Hiragino Sans", system-ui, sans-serif';
        ctx.fillStyle = rgbStr([255, 212, 152], 0.9 * alphaScale, nightVision);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(`天の北極 (${epochYear}年)`, p.x + 10, p.y);
        ctx.restore();
      }
    }
  }

  function drawEclipticGrid(jd, lst, lat, basis, alphaScale, nightVision) {
    const eps = getMeanObliquity(jd);
    const col = rgbStr([255, 206, 112], 0.48 * alphaScale, nightVision);
    const tickCol = rgbStr([255, 214, 130], 0.65 * alphaScale, nightVision);

    const pts = [];
    for (let lon = 0; lon <= 360; lon += 3) {
      const eq = eclipticToEquatorial(lon, 0, eps);
      const h = equatorialToHorizontal(eq.ra, eq.dec, lst, lat);
      pts.push(projectHorizontal(h.alt, h.az, basis));
    }
    drawGreatCurve(pts, col, 1.35, true);

    ctx.save();
    ctx.font = '10px ui-monospace, monospace';
    ctx.fillStyle = tickCol;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let lon = 0; lon < 360; lon += 30) {
      const eq = eclipticToEquatorial(lon, 0, eps);
      const h = equatorialToHorizontal(eq.ra, eq.dec, lst, lat);
      if (h.alt < 1) continue;
      const p = projectHorizontal(h.alt, h.az, basis);
      if (p && p.x > 16 && p.x < width - 16 && p.y > 48 && p.y < height - 16) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillText(`${lon}°`, p.x, p.y - 10);
      }
    }
    ctx.restore();
  }

  function drawPrismaticFlare(x, y, size, baseRgb, alpha, prismatic, nightVision) {
    ctx.save();
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    if (prismatic && !nightVision) {
      for (const [dx, dy] of dirs) {
        const grad = ctx.createLinearGradient(x, y, x + dx * size, y + dy * size);
        grad.addColorStop(0.0, `rgba(255, 254, 250, ${(alpha * 0.92).toFixed(3)})`);
        grad.addColorStop(0.32, `rgba(132, 224, 255, ${(alpha * 0.62).toFixed(3)})`);
        grad.addColorStop(0.64, `rgba(212, 158, 255, ${(alpha * 0.42).toFixed(3)})`);
        grad.addColorStop(1.0, 'rgba(255, 212, 146, 0)');
        ctx.strokeStyle = grad;
        ctx.lineWidth = 1.15;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + dx * size, y + dy * size);
        ctx.stroke();
      }
      // Subtle diagonal micro-glints
      const dLen = size * 0.45;
      ctx.strokeStyle = `rgba(210, 232, 255, ${(alpha * 0.24).toFixed(3)})`;
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(x - dLen * 0.707, y - dLen * 0.707);
      ctx.lineTo(x + dLen * 0.707, y + dLen * 0.707);
      ctx.moveTo(x - dLen * 0.707, y + dLen * 0.707);
      ctx.lineTo(x + dLen * 0.707, y - dLen * 0.707);
      ctx.stroke();
    } else {
      const [r, g, b] = nvRgb(baseRgb, nightVision);
      for (const [dx, dy] of dirs) {
        const grad = ctx.createLinearGradient(x, y, x + dx * size, y + dy * size);
        grad.addColorStop(0, `rgba(${r},${g},${b},${(alpha * 0.56).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
        ctx.strokeStyle = grad;
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + dx * size, y + dy * size);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawSun(sunHoriz, basis, nightVision, showHorizon, isSelected) {
    if (showHorizon && sunHoriz.alt < -4) return;
    const p = projectHorizontal(sunHoriz.alt, sunHoriz.az, basis);
    if (!p) return;

    const distScale = clamp(1 / Math.sqrt(Math.max(0.15, sunHoriz.distanceAU || 1.0)), 0.28, 1.65);
    const rCore = clamp((11 + (78 - store.getState().camera.fov) * 0.08) * distScale, 2.5, 28);
    const corona = ctx.createRadialGradient(p.x, p.y, rCore * 0.4, p.x, p.y, rCore * 6.5);
    corona.addColorStop(0, rgbStr([255, 248, 214], 0.92, nightVision));
    corona.addColorStop(0.22, rgbStr([255, 218, 128], 0.42, nightVision));
    corona.addColorStop(1, 'rgba(255, 180, 90, 0)');
    ctx.fillStyle = corona;
    ctx.beginPath();
    ctx.arc(p.x, p.y, rCore * 6.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = nightVision ? '#ff8b78' : '#fff9e6';
    ctx.beginPath();
    ctx.arc(p.x, p.y, rCore, 0, Math.PI * 2);
    ctx.fill();

    if (isSelected) {
      ctx.save();
      ctx.strokeStyle = nightVision ? 'rgba(255,120,100,0.9)' : 'rgba(255,214,122,0.9)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(p.x, p.y, rCore + 8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    renderedSolarTargets.push({ type: 'sun', id: 'sun', x: p.x, y: p.y, r: Math.max(rCore + 8, 22) });
  }

  function drawRidgePolygon(basis, layerOffset, ampScale, fillStyle, rimStyle) {
    const ridgePts = [];
    for (let az = 0; az <= 360; az += 3) {
      ridgePts.push(projectHorizontal(horizonRidgeDeg(az, layerOffset, ampScale), az, basis));
    }
    const validScreen = ridgePts.filter(Boolean);
    if (validScreen.length < 3) return;

    const camAlt = store.getState().camera.alt;
    const closedRing = validScreen.length >= 118;

    ctx.save();
    ctx.beginPath();
    ctx.fillStyle = fillStyle;
    if (closedRing) {
      if (camAlt >= 0) {
        ctx.rect(-width * 2, -height * 2, width * 5, height * 5);
        ctx.moveTo(validScreen[0].x, validScreen[0].y);
        for (let i = 1; i < validScreen.length; i++) ctx.lineTo(validScreen[i].x, validScreen[i].y);
        ctx.closePath();
        ctx.fill('evenodd');
      } else {
        ctx.moveTo(validScreen[0].x, validScreen[0].y);
        for (let i = 1; i < validScreen.length; i++) ctx.lineTo(validScreen[i].x, validScreen[i].y);
        ctx.closePath();
        ctx.fill();
      }
    } else {
      const camAz = store.getState().camera.az;
      const relPts = [];
      for (let dAz = -170; dAz <= 170; dAz += 3) {
        const az = normalizeDeg(camAz + dAz);
        const p = projectHorizontal(horizonRidgeDeg(az, layerOffset, ampScale), az, basis);
        if (p) relPts.push(p);
      }
      if (relPts.length >= 2) {
        if (relPts[0].x > relPts[relPts.length - 1].x) relPts.reverse();
        ctx.moveTo(relPts[0].x - 2000, height + 2000);
        ctx.lineTo(relPts[0].x - 2000, relPts[0].y);
        for (let i = 0; i < relPts.length; i++) ctx.lineTo(relPts[i].x, relPts[i].y);
        ctx.lineTo(relPts[relPts.length - 1].x + 2000, relPts[relPts.length - 1].y);
        ctx.lineTo(relPts[relPts.length - 1].x + 2000, height + 2000);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();

    if (rimStyle) {
      const rimPts = [];
      const camAz = store.getState().camera.az;
      for (let dAz = -180; dAz <= 180; dAz += 3) {
        const az = normalizeDeg(camAz + dAz);
        rimPts.push(projectHorizontal(horizonRidgeDeg(az, layerOffset, ampScale), az, basis));
      }
      drawGreatCurve(rimPts, rimStyle, 1.1);
    }
  }

  function drawCompassTicks(basis, nightVision, theme) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const majorRgb = theme === 'mirrorLake' ? [224, 240, 255] : theme === 'airglow' ? [255, 206, 172] : [255, 224, 150];
    for (const c of COMPASS_LABELS) {
      const p = projectHorizontal(0, c.az, basis);
      if (!p || p.x < -30 || p.x > width + 30 || p.y < 36 || p.y > height - 6) continue;

      ctx.strokeStyle = c.major
        ? rgbStr(majorRgb, 0.78, nightVision)
        : rgbStr([168, 198, 240], 0.42, nightVision);
      ctx.lineWidth = c.major ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - 4);
      ctx.lineTo(p.x, p.y + (c.major ? 6 : 4));
      ctx.stroke();

      ctx.font = c.major ? 'bold 12px "Hiragino Sans", system-ui, sans-serif' : '11px "Hiragino Sans", system-ui, sans-serif';
      ctx.fillStyle = c.major
        ? rgbStr(majorRgb, 0.96, nightVision)
        : rgbStr([184, 208, 242], 0.78, nightVision);
      ctx.fillText(c.label, p.x, p.y + 8);
    }
    ctx.restore();
  }

  function drawISSEarthLimb(basis, sunHoriz, issState, nightVision, tSec) {
    const limbAlt = -2.0;
    const limbPts = [];
    for (let az = 0; az <= 360; az += 3) {
      limbPts.push(projectHorizontal(limbAlt, az, basis));
    }
    const validScreen = limbPts.filter(Boolean);
    if (validScreen.length < 3) return;

    const camState = store.getState().camera;
    const camAlt = camState.alt;
    const camAz = camState.az;
    const closedRing = validScreen.length >= 118;

    const dayFactor = clamp((sunHoriz.alt + 16) / 30, 0, 1);
    const buildEarthPath = () => {
      ctx.beginPath();
      if (closedRing) {
        if (camAlt >= limbAlt) {
          ctx.rect(-width * 2, -height * 2, width * 5, height * 5);
          ctx.moveTo(validScreen[0].x, validScreen[0].y);
          for (let i = 1; i < validScreen.length; i++) ctx.lineTo(validScreen[i].x, validScreen[i].y);
          ctx.closePath();
          return 'evenodd';
        }
        ctx.moveTo(validScreen[0].x, validScreen[0].y);
        for (let i = 1; i < validScreen.length; i++) ctx.lineTo(validScreen[i].x, validScreen[i].y);
        ctx.closePath();
        return 'nonzero';
      }
      const relPts = [];
      for (let dAz = -170; dAz <= 170; dAz += 3) {
        const p = projectHorizontal(limbAlt, normalizeDeg(camAz + dAz), basis);
        if (p) relPts.push(p);
      }
      if (relPts.length < 2) return null;
      if (relPts[0].x > relPts[relPts.length - 1].x) relPts.reverse();
      ctx.moveTo(relPts[0].x - 2000, height + 2000);
      ctx.lineTo(relPts[0].x - 2000, relPts[0].y);
      for (let i = 0; i < relPts.length; i++) ctx.lineTo(relPts[i].x, relPts[i].y);
      ctx.lineTo(relPts[relPts.length - 1].x + 2000, relPts[relPts.length - 1].y);
      ctx.lineTo(relPts[relPts.length - 1].x + 2000, height + 2000);
      ctx.closePath();
      return 'nonzero';
    };

    // 1. Clipped Earth disc/hemisphere fill with ocean gradient, clouds & city lights
    const horCenter = projectHorizontal(limbAlt, camAz, basis);
    const yTopFill = horCenter ? clamp(horCenter.y - 40, 0, height * 0.85) : height * 0.55;
    const earthGrad = ctx.createLinearGradient(0, yTopFill, 0, height);
    if (nightVision) {
      earthGrad.addColorStop(0, '#3a0906');
      earthGrad.addColorStop(0.35, '#1e0403');
      earthGrad.addColorStop(1, '#080101');
    } else {
      const topCol = lerpRgb([14, 42, 92], [58, 152, 232], dayFactor);
      const midCol = lerpRgb([6, 18, 44], [22, 82, 168], dayFactor);
      const deepCol = lerpRgb([2, 7, 18], [9, 34, 82], dayFactor);
      earthGrad.addColorStop(0, rgbStr(topCol));
      earthGrad.addColorStop(0.38, rgbStr(midCol));
      earthGrad.addColorStop(1, rgbStr(deepCol));
    }

    ctx.save();
    const fillRule = buildEarthPath();
    if (fillRule) {
      ctx.fillStyle = earthGrad;
      ctx.fill(fillRule);
      ctx.clip(fillRule);

      // Drifting cloud wisps rotating softly with orbital phase
      const driftLon = issState ? issState.phaseDeg * 0.85 : tSec * 1.4;
      for (let i = 0; i < 16; i++) {
        const cAz = normalizeDeg(i * 23.7 + driftLon * 0.45);
        const cAlt = -5.5 - (i % 5) * 4.8;
        const cp = projectHorizontal(cAlt, cAz, basis);
        if (!cp || cp.x < -180 || cp.x > width + 180 || cp.y < -120 || cp.y > height + 120) continue;
        const rx = 56 + (i % 4) * 34;
        const ry = 12 + (i % 3) * 8;
        const cloudA = (0.08 + dayFactor * 0.16) * (i % 2 === 0 ? 1 : 0.7);
        ctx.save();
        ctx.translate(cp.x, cp.y);
        ctx.rotate(((i % 5) - 2) * 0.08);
        const cg = ctx.createRadialGradient(0, 0, 2, 0, 0, rx);
        if (nightVision) {
          cg.addColorStop(0, `rgba(210, 82, 72, ${(cloudA * 0.5).toFixed(3)})`);
          cg.addColorStop(1, 'rgba(120, 20, 14, 0)');
        } else {
          const cCol = lerpRgb([138, 178, 224], [244, 250, 255], dayFactor);
          cg.addColorStop(0, `rgba(${cCol[0]},${cCol[1]},${cCol[2]},${cloudA.toFixed(3)})`);
          cg.addColorStop(1, `rgba(${cCol[0]},${cCol[1]},${cCol[2]},0)`);
        }
        ctx.scale(1, ry / rx);
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.arc(0, 0, rx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Golden twinkling city lights on night/twilight side of Earth
      if (dayFactor < 0.76) {
        const nightStrength = clamp((0.76 - dayFactor) / 0.62, 0, 1);
        for (let c = 0; c < 48; c++) {
          const lAz = normalizeDeg(c * 31.3 + driftLon * 0.7 + Math.sin(c * 2.1) * 14);
          const lAlt = -4.2 - ((c * 17) % 26) * 1.1;
          const lp = projectHorizontal(lAlt, lAz, basis);
          if (!lp || lp.x < -10 || lp.x > width + 10 || lp.y < -10 || lp.y > height + 10) continue;
          const tw = 0.65 + 0.35 * Math.sin(tSec * 2.6 + c * 1.7);
          const rDot = (c % 5 === 0) ? 2.1 : 1.25;
          const la = (0.35 + (c % 4) * 0.14) * nightStrength * tw;
          ctx.fillStyle = nightVision
            ? `rgba(255, 118, 96, ${(la * 0.85).toFixed(3)})`
            : `rgba(255, 222, 146, ${la.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(lp.x, lp.y, rDot, 0, Math.PI * 2);
          ctx.fill();
          if (c % 5 === 0) {
            ctx.fillStyle = nightVision
              ? `rgba(255, 92, 76, ${(la * 0.25).toFixed(3)})`
              : `rgba(255, 198, 108, ${(la * 0.28).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(lp.x, lp.y, rDot * 4.2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }
    ctx.restore();

    // 2. Luminous atmospheric airglow rim along the curved Earth limb
    const rimPts = [];
    for (let dAz = -180; dAz <= 180; dAz += 3) {
      rimPts.push(projectHorizontal(limbAlt, normalizeDeg(camAz + dAz), basis));
    }
    if (nightVision) {
      drawGreatCurve(rimPts, 'rgba(255, 86, 70, 0.16)', 20);
      drawGreatCurve(rimPts, 'rgba(255, 112, 92, 0.42)', 7);
      drawGreatCurve(rimPts, 'rgba(255, 168, 148, 0.82)', 1.8);
    } else {
      const outerCol = lerpRgb([64, 196, 255], [96, 206, 255], dayFactor);
      const midCol = lerpRgb([118, 228, 212], [156, 228, 255], dayFactor);
      const coreCol = lerpRgb([242, 222, 152], [228, 248, 255], dayFactor);
      drawGreatCurve(rimPts, rgbStr(outerCol, 0.16 + dayFactor * 0.14), 26);
      drawGreatCurve(rimPts, rgbStr(midCol, 0.36 + dayFactor * 0.16), 9);
      drawGreatCurve(rimPts, rgbStr(coreCol, 0.78 + dayFactor * 0.18), 2.0);
    }

    drawCompassTicks(basis, nightVision, 'liquidGlass');
  }

  function drawHorizon(basis, sunAlt, nightVision, theme, tSec) {
    const camAlt = store.getState().camera.alt;
    const horCenter = projectHorizontal(0, store.getState().camera.az, basis);

    // Mirror Lake live animated rippled water reflection
    if (theme === 'mirrorLake' && horCenter && camAlt > -18 && camAlt < 52 && horCenter.y > 40 && horCenter.y < height - 10) {
      const waterY = Math.round(horCenter.y);
      const waterH = height - waterY;

      // Copy current frame's sky backing pixels to scratch canvas
      lakeCtx.setTransform(1, 0, 0, 1, 0, 0);
      lakeCtx.clearRect(0, 0, lakeScratch.width, lakeScratch.height);
      lakeCtx.drawImage(canvas, 0, 0);

      // Draw dark glassy lake base below shoreline
      const lakeGrad = ctx.createLinearGradient(0, waterY, 0, height);
      if (nightVision) {
        lakeGrad.addColorStop(0, '#180302');
        lakeGrad.addColorStop(1, '#090101');
      } else {
        lakeGrad.addColorStop(0, 'rgba(10, 22, 44, 0.96)');
        lakeGrad.addColorStop(1, 'rgba(3, 8, 18, 0.99)');
      }
      ctx.fillStyle = lakeGrad;
      ctx.fillRect(0, waterY, width, waterH);

      // Copy flipped sky strips with gentle horizontal wave ripples
      const strips = Math.max(18, Math.min(48, Math.round(waterH / 5)));
      const stripH = waterH / strips;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, waterY, width, waterH);
      ctx.clip();

      for (let i = 0; i < strips; i++) {
        const dy = i * stripH;
        const srcYCss = Math.max(0, waterY - (dy + stripH) * 1.12);
        const srcHCss = Math.max(1, stripH * 1.15);
        const shiftX = Math.sin(tSec * 2.0 + i * 0.55) * (1.2 + dy * 0.025);
        const fade = 0.52 * Math.exp(-dy / Math.max(70, waterH * 0.65));

        ctx.globalAlpha = fade;
        ctx.save();
        ctx.translate(shiftX, waterY + dy + stripH);
        ctx.scale(1, -1);
        ctx.drawImage(
          lakeScratch,
          0, srcYCss * dpr,
          lakeScratch.width, srcHCss * dpr,
          -12, 0,
          width + 24, stripH + 1
        );
        ctx.restore();
      }
      ctx.restore();

      // Crisp icy shoreline highlight
      ctx.save();
      ctx.strokeStyle = nightVision ? 'rgba(255, 110, 96, 0.45)' : 'rgba(206, 232, 255, 0.52)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(0, waterY);
      ctx.lineTo(width, waterY);
      ctx.stroke();
      ctx.restore();

      drawCompassTicks(basis, nightVision, theme);
      return;
    }

    // Standard / Liquid Glass / Airglow layered mountain silhouettes
    const rimAlpha = sunAlt > -6 ? 0.42 : 0.30;
    const farFill = nightVision
      ? 'rgba(30, 5, 4, 0.88)'
      : theme === 'airglow'
        ? 'rgba(46, 36, 58, 0.88)'
        : 'rgba(10, 18, 38, 0.90)';
    const nearFill = ctx.createLinearGradient(0, height * 0.45, 0, height);
    if (nightVision) {
      nearFill.addColorStop(0, 'rgba(18, 2, 2, 0.96)');
      nearFill.addColorStop(1, 'rgba(8, 1, 1, 0.99)');
    } else if (theme === 'airglow') {
      nearFill.addColorStop(0, 'rgba(16, 12, 26, 0.95)');
      nearFill.addColorStop(1, 'rgba(6, 5, 12, 0.99)');
    } else {
      nearFill.addColorStop(0, 'rgba(6, 10, 22, 0.94)');
      nearFill.addColorStop(1, 'rgba(3, 5, 12, 0.99)');
    }

    const rimColor = theme === 'airglow'
      ? rgbStr([255, 182, 146], rimAlpha * 1.15, nightVision)
      : rgbStr([146, 198, 255], rimAlpha, nightVision);

    // Distant ridge
    drawRidgePolygon(basis, 28, 1.55, farFill, null);
    // Foreground ridge with delicate rim highlight
    drawRidgePolygon(basis, 0, 1.0, nearFill, rimColor);

    drawCompassTicks(basis, nightVision, theme);
  }

  let flyAnim = null;

  function flyTo(targetAz, targetAlt, targetFov = null, durationMs = 750) {
    prevMusicX.clear();
    const { camera } = store.getState();
    const dAz = ((targetAz - camera.az + 540) % 360) - 180;
    flyAnim = {
      startMs: performance.now(),
      durationMs: Math.max(120, durationMs),
      startAz: camera.az,
      dAz,
      startAlt: camera.alt,
      targetAlt: clamp(targetAlt, -85, 89),
      startFov: camera.fov,
      targetFov: targetFov !== null ? clamp(targetFov, 12, 130) : camera.fov
    };
  }

  function renderNavGuidance(state, basis, nowMs) {
    const tgt = state.navTarget;
    if (!tgt) return;
    const res = resolveTargetHorizontal(tgt, state, catalog);
    if (!res) return;

    const nightVision = Boolean(state.environment.nightVision);
    const altRad = res.alt * DEG2RAD;
    const azRad = res.az * DEG2RAD;
    const vx = Math.cos(altRad) * Math.sin(azRad);
    const vy = Math.cos(altRad) * Math.cos(azRad);
    const vz = Math.sin(altRad);

    const dotF = clamp(vx * basis.fx + vy * basis.fy + vz * basis.fz, -1, 1);
    const angSepDeg = Math.acos(dotF) * (180 / Math.PI);
    const locked = angSepDeg <= 12 && res.alt >= -2;
    const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.006);

    const accentRgb = nightVision
      ? [255, 96, 82]
      : locked
        ? [118, 255, 198]
        : [124, 220, 255];

    const p = projectHorizontal(res.alt, res.az, basis);
    const onScreen = p && p.x >= 24 && p.x <= width - 24 && p.y >= 88 && p.y <= height - 24;

    ctx.save();
    if (onScreen) {
      const r = (locked ? 22 : 24) + pulse * 5;
      const cx = width * 0.5;
      const cy = height * 0.5;

      // When target is already visible on screen but not yet centered, draw a center viewfinder
      // and a short dashed guide tether stopping strictly BEFORE the target reticle (no overshoot).
      if (!locked) {
        const dx = p.x - cx;
        const dy = p.y - cy;
        const dist = Math.hypot(dx, dy);
        const centerRingR = 16;

        ctx.save();
        ctx.strokeStyle = `rgba(${accentRgb[0]},${accentRgb[1]},${accentRgb[2]},0.36)`;
        ctx.lineWidth = 1.2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(cx, cy, centerRingR, 0, Math.PI * 2);
        ctx.stroke();

        if (dist > r + centerRingR + 18) {
          const ux = dx / dist;
          const uy = dy / dist;
          const startX = cx + ux * (centerRingR + 4);
          const startY = cy + uy * (centerRingR + 4);
          const endX = p.x - ux * (r + 14);
          const endY = p.y - uy * (r + 14);

          ctx.strokeStyle = `rgba(${accentRgb[0]},${accentRgb[1]},${accentRgb[2]},0.52)`;
          ctx.lineWidth = 1.5;
          ctx.setLineDash([5, 5]);
          ctx.beginPath();
          ctx.moveTo(startX, startY);
          ctx.lineTo(endX, endY);
          ctx.stroke();

          // Small inline directional chevron at the midpoint of the tether
          const midX = (startX + endX) * 0.5;
          const midY = (startY + endY) * 0.5;
          const angle = Math.atan2(uy, ux);
          ctx.setLineDash([]);
          ctx.translate(midX, midY);
          ctx.rotate(angle);
          ctx.fillStyle = `rgba(${accentRgb[0]},${accentRgb[1]},${accentRgb[2]},${(0.75 + pulse * 0.22).toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(8, 0);
          ctx.lineTo(-5, -5.5);
          ctx.lineTo(-2.5, 0);
          ctx.lineTo(-5, 5.5);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }

      // Soft halo ring around target
      ctx.strokeStyle = `rgba(${accentRgb[0]},${accentRgb[1]},${accentRgb[2]},${(0.45 + pulse * 0.35).toFixed(3)})`;
      ctx.lineWidth = locked ? 2.4 : 1.8;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.stroke();

      // 4 crisp reticle ticks
      const tIn = r + 3;
      const tOut = r + 11;
      ctx.beginPath();
      ctx.moveTo(p.x - tOut, p.y); ctx.lineTo(p.x - tIn, p.y);
      ctx.moveTo(p.x + tIn, p.y);  ctx.lineTo(p.x + tOut, p.y);
      ctx.moveTo(p.x, p.y - tOut); ctx.lineTo(p.x, p.y - tIn);
      ctx.moveTo(p.x, p.y + tIn);  ctx.lineTo(p.x, p.y + tOut);
      ctx.stroke();

      // Subtle pill label above reticle
      const lbl = locked ? `✨ ${res.label}` : `🎯 ${res.label}`;
      ctx.font = '700 11px "Hiragino Sans", system-ui, sans-serif';
      const tw = ctx.measureText(lbl).width;
      const ly = p.y - r - 18;
      if (ly > 92) {
        ctx.fillStyle = nightVision ? 'rgba(30,4,4,0.82)' : 'rgba(6,14,34,0.78)';
        ctx.beginPath();
        ctx.roundRect(p.x - tw * 0.5 - 8, ly - 10, tw + 16, 20, 999);
        ctx.fill();
        ctx.strokeStyle = `rgba(${accentRgb[0]},${accentRgb[1]},${accentRgb[2]},0.65)`;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = nightVision ? '#ffb0a4' : '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(lbl, p.x, ly + 0.5);
      }
    } else {
      // Only draw outer screen-edge chevron when target is OFF-SCREEN
      let dx = vx * basis.rx + vy * basis.ry + vz * basis.rz;
      let dy = -(vx * basis.ux + vy * basis.uy + vz * basis.uz);
      if (Math.hypot(dx, dy) < 1e-4) {
        dx = 1;
        dy = 0;
      }
      const theta = Math.atan2(dy, dx);
      const rx = Math.max(80, Math.min(width * 0.42, width * 0.5 - 38));
      const ry = Math.max(80, Math.min(height * 0.31, height * 0.5 - 104));
      const ax = width * 0.5 + Math.cos(theta) * rx;
      const ay = height * 0.5 + Math.sin(theta) * ry;

      ctx.translate(ax, ay);
      ctx.rotate(theta);
      const sz = 14 + pulse * 3;
      ctx.fillStyle = `rgba(${accentRgb[0]},${accentRgb[1]},${accentRgb[2]},${(0.76 + pulse * 0.22).toFixed(3)})`;
      ctx.shadowColor = `rgba(${accentRgb[0]},${accentRgb[1]},${accentRgb[2]},0.8)`;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.moveTo(sz, 0);
      ctx.lineTo(-sz * 0.65, -sz * 0.68);
      ctx.lineTo(-sz * 0.28, 0);
      ctx.lineTo(-sz * 0.65, sz * 0.68);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  function drawStarTrails(starEntries, lst, latDeg, basis, starVis, limitingMag, nightVision, clipHorizon, trailHours) {
    const hours = clamp(Number(trailHours) || 3.0, 0.5, 8.0);
    const spanDeg = hours * 15.0;
    const steps = clamp(Math.round(hours * 6), 10, 36);
    const magCut = Math.min(limitingMag - 0.15, 4.9);

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    let drawn = 0;
    for (let i = 0; i < starEntries.length; i++) {
      const { star, eq } = starEntries[i];
      if (star.mag > magCut) continue;
      if (drawn >= 300) break;

      const pts = [];
      for (let k = 0; k <= steps; k++) {
        const sampleLst = lst - spanDeg * (1 - k / steps);
        const h = equatorialToHorizontal(eq.ra, eq.dec, sampleLst, latDeg);
        if (clipHorizon && h.alt < -0.5) {
          pts.push(null);
          continue;
        }
        const p = projectHorizontal(h.alt, h.az, basis);
        if (!p || p.x < -80 || p.x > width + 80 || p.y < -80 || p.y > height + 80) {
          pts.push(null);
          continue;
        }
        pts.push(p);
      }

      // Draw contiguous visible segments with tail->head fade
      let seg = [];
      const flushSeg = () => {
        if (seg.length < 2) {
          seg = [];
          return;
        }
        const tail = seg[0];
        const head = seg[seg.length - 1];
        const grad = ctx.createLinearGradient(tail.x, tail.y, head.x, head.y);
        const peakAlpha = clamp((0.92 - star.mag * 0.12) * starVis, 0.18, 0.88);
        const [r, g, b] = nvRgb(star.colorRgb, nightVision);
        grad.addColorStop(0, `rgba(${r},${g},${b},0)`);
        grad.addColorStop(0.55, `rgba(${r},${g},${b},${(peakAlpha * 0.48).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${r},${g},${b},${peakAlpha.toFixed(3)})`);
        ctx.strokeStyle = grad;
        ctx.lineWidth = clamp(2.45 - star.mag * 0.34, 0.85, 2.55);
        ctx.beginPath();
        ctx.moveTo(seg[0].x, seg[0].y);
        for (let m = 1; m < seg.length; m++) {
          ctx.lineTo(seg[m].x, seg[m].y);
        }
        ctx.stroke();
        seg = [];
      };

      for (let k = 0; k < pts.length; k++) {
        if (pts[k]) seg.push(pts[k]);
        else flushSeg();
      }
      flushSeg();
      drawn++;
    }
    ctx.restore();
  }

  function exportSnapshotPNG(state) {
    exportingCleanFrame = true;
    try {
      render(performance.now());
    } finally {
      exportingCleanFrame = false;
    }
    const out = document.createElement('canvas');
    out.width = canvas.width;
    out.height = canvas.height;
    const octx = out.getContext('2d');
    octx.drawImage(canvas, 0, 0);

    const local = jdToLocalCivil(state.jd, state.tzOffset);
    const pad = (n) => String(Math.floor(n)).padStart(2, '0');
    const trailsTxt = state.layers.starTrails ? ` · 星の軌跡 ${Number(state.environment.trailHours || 3).toFixed(1)}時間` : '';
    const stamp = `${local.year}/${pad(local.month)}/${pad(local.day)} ${pad(local.hour)}:${pad(local.minute)} · ${state.observer.name}${trailsTxt}`;

    const scale = Math.max(1, out.width / 1280);
    octx.save();
    octx.font = `600 ${Math.round(20 * scale)}px "Hiragino Sans", system-ui, sans-serif`;
    const tw = octx.measureText(stamp).width;
    const px = Math.round(24 * scale);
    const py = out.height - Math.round(28 * scale);
    octx.fillStyle = 'rgba(4, 8, 22, 0.56)';
    octx.beginPath();
    octx.roundRect(px - Math.round(12 * scale), py - Math.round(22 * scale), tw + Math.round(24 * scale), Math.round(34 * scale), 999);
    octx.fill();
    octx.fillStyle = state.environment.nightVision ? '#ff9c90' : 'rgba(240, 246, 255, 0.94)';
    octx.textBaseline = 'middle';
    octx.fillText(stamp, px, py - Math.round(5 * scale));
    octx.restore();

    const a = document.createElement('a');
    a.download = `stellar_sky_${local.year}${pad(local.month)}${pad(local.day)}_${pad(local.hour)}${pad(local.minute)}.png`;
    a.href = out.toDataURL('image/png');
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function render(nowMs = performance.now()) {
    if (flyAnim) {
      const curState = store.getState();
      if (curState.gyroEnabled) {
        flyAnim = null;
      } else {
        const elapsed = nowMs - flyAnim.startMs;
        const u = clamp(elapsed / flyAnim.durationMs, 0, 1);
        const ease = 1 - Math.pow(1 - u, 3);
        store.setCamera({
          az: flyAnim.startAz + flyAnim.dAz * ease,
          alt: lerp(flyAnim.startAlt, flyAnim.targetAlt, ease),
          fov: lerp(flyAnim.startFov, flyAnim.targetFov, ease)
        });
        if (u >= 1) flyAnim = null;
      }
    }

    const state = store.getState();
    const { jd, tzOffset, observer, camera, layers, environment, selection } = state;
    const isAR = Boolean(state.ar && state.ar.active);
    const theme = state.theme || 'liquidGlass';
    const nightVision = Boolean(environment.nightVision);
    const lightPollution = environment.lightPollution ?? 25;
    const viewPlanet = state.viewPlanet || 'earth';
    const skyMeta = VIEW_PLANET_META[viewPlanet] || VIEW_PLANET_META.earth;
    const isSpaceView = skyMeta.skyType === 'iss' || skyMeta.skyType === 'airless';
    const effLightPollution = isSpaceView ? 0 : lightPollution;
    const limitingMag = isAR ? 5.2 : (isSpaceView ? 6.2 : 6.0 - (lightPollution / 100) * 3.5);
    const tSec = nowMs * 0.001;

    const skyBodies = getSkyBodiesFromPlanet(jd, observer.lat, observer.lon, viewPlanet, layers.precession);
    const issState = viewPlanet === 'iss' ? (skyBodies.iss || getISSOrbitState(jd)) : null;
    const effLat = issState ? issState.lat : observer.lat;
    const effLon = issState ? issState.lon : observer.lon;
    const lst = jdToLST(jd, effLon);
    const precMat = layers.precession ? getPrecessionMatrix(jd) : IDENTITY_MAT3;
    const sunHoriz = skyBodies.sun;
    lastSunHoriz = sunHoriz;

    const rawStarVis = computeStarVisibility(sunHoriz.alt);
    const starVis = isAR
      ? Math.max(rawStarVis, 0.90)
      : (skyMeta.skyType === 'airless' || skyMeta.skyType === 'iss')
        ? 1.0
        : skyMeta.skyType === 'mars' || skyMeta.skyType === 'gas' || skyMeta.skyType === 'saturn' || skyMeta.skyType === 'ice'
          ? Math.max(rawStarVis, 0.55)
          : rawStarVis;
    const basis = buildCameraBasis(camera.alt, camera.az, camera.fov);
    camBasis = basis;
    renderedSolarTargets = [];

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 1. Sky background gradient (or transparent clear in AR camera mode)
    if (isAR) {
      ctx.clearRect(0, 0, width, height);
    } else {
      drawSkyBackground(sunHoriz, basis, lightPollution, nightVision, theme, viewPlanet);
    }

    // 2. Translucent Milky Way & Deep-Sky Nebulae
    renderedNebulaTargets = [];
    if (layers.milkyWay && starVis > 0.05) {
      drawMilkyWay(precMat, lst, effLat, basis, starVis, effLightPollution, nightVision, layers.horizon, theme);
    }
    if (layers.nebulae && starVis > 0.06) {
      drawDeepSkyNebulae(precMat, lst, effLat, basis, starVis, effLightPollution, nightVision, layers.horizon);
    }

    // 3. Deterministic background stardust for depth
    drawBackgroundDust(precMat, lst, effLat, basis, starVis, limitingMag, nightVision, layers.horizon, Boolean(environment.starMusicBox && !exportingCleanFrame));

    // 4. Grids & precession circle
    const gridAlpha = lerp(0.55, 1.0, starVis);
    if (layers.eqGrid) {
      drawEquatorialGrid(lst, effLat, basis, gridAlpha, nightVision);
    }
    if (layers.eclGrid) {
      drawEclipticGrid(jd, lst, effLat, basis, gridAlpha, nightVision);
    }
    const localYear = jdToLocalCivil(jd, tzOffset).year;
    if (layers.precession && (layers.eqGrid || Math.abs(localYear - 2000) > 150)) {
      drawPrecessionGuides(precMat, lst, effLat, basis, gridAlpha, nightVision, layers.horizon, localYear);
    }

    // Transform all catalog stars once per frame
    const starProjMap = new Map();
    renderedStars = [];
    for (let i = 0; i < catalog.stars.length; i++) {
      const s = catalog.stars[i];
      const pv = applyMat3(precMat, s.x0, s.y0, s.z0);
      const eq = vecToEq(pv.x, pv.y, pv.z);
      const h = equatorialToHorizontal(eq.ra, eq.dec, lst, effLat);
      const p = projectHorizontal(h.alt, h.az, basis);
      const entry = { star: s, eq, horiz: h, proj: p };
      starProjMap.set(s.id, entry);
      if (p) renderedStars.push(entry);
    }

    // 5. Constellation lines (subtle endpoint-softened per theme)
    renderedConstellationSegments = [];
    renderedConstellationLabels = [];
    if (starVis > 0.04) {
      const selectedConId = selection && selection.type === 'constellation'
        ? selection.id
        : (selection && selection.type === 'star' ? catalog.starById.get(selection.id)?.con : null);

      const baseLineRgb = theme === 'airglow'
        ? [238, 214, 224]
        : theme === 'mirrorLake'
          ? [208, 228, 250]
          : [164, 208, 255];

      if (layers.constellationLines || selectedConId) {
        ctx.save();
        for (let i = 0; i < catalog.constellations.length; i++) {
          const con = catalog.constellations[i];
          const isSelected = con.id === selectedConId;
          if (!layers.constellationLines && !isSelected) continue;

          ctx.strokeStyle = isSelected
            ? rgbStr([124, 224, 255], 0.9 * Math.max(starVis, 0.35), nightVision)
            : rgbStr(baseLineRgb, (theme === 'mirrorLake' ? 0.28 : 0.32) * starVis, nightVision);
          ctx.lineWidth = isSelected ? 2.0 : 0.95;

          ctx.beginPath();
          for (let j = 0; j < con.resolvedLines.length; j++) {
            const [aStar, bStar] = con.resolvedLines[j];
            const ea = starProjMap.get(aStar.id);
            const eb = starProjMap.get(bStar.id);
            if (!ea || !eb || !ea.proj || !eb.proj) continue;
            if (layers.horizon && ea.horiz.alt < -1.5 && eb.horiz.alt < -1.5) continue;
            const segLen = Math.hypot(eb.proj.x - ea.proj.x, eb.proj.y - ea.proj.y);
            if (segLen > Math.max(width, height) * 0.9 || segLen < 12) continue;

            // Trim slightly near endpoints so bright stars shine cleanly without crossing bars
            const trim = Math.min(6, segLen * 0.14) / segLen;
            const x1 = ea.proj.x + (eb.proj.x - ea.proj.x) * trim;
            const y1 = ea.proj.y + (eb.proj.y - ea.proj.y) * trim;
            const x2 = eb.proj.x - (eb.proj.x - ea.proj.x) * trim;
            const y2 = eb.proj.y - (eb.proj.y - ea.proj.y) * trim;

            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);

            if (ea.proj.x >= -100 && ea.proj.x <= width + 100 && ea.proj.y >= -100 && ea.proj.y <= height + 100) {
              renderedConstellationSegments.push({ con, x1: ea.proj.x, y1: ea.proj.y, x2: eb.proj.x, y2: eb.proj.y });
            }
          }
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // 6. Occasional shooting stars (with active meteor shower radiant & radial trajectories)
    if (layers.shootingStars) {
      const activeShower = getActiveMeteorShower(jd, tzOffset);
      let radiantScreen = null;
      if (activeShower) {
        const rv = eqToVec(activeShower.ra, activeShower.dec);
        const rpv = applyMat3(precMat, rv.x, rv.y, rv.z);
        const req = vecToEq(rpv.x, rpv.y, rpv.z);
        const rh = equatorialToHorizontal(req.ra, req.dec, lst, effLat);
        if (!layers.horizon || rh.alt > 0) {
          const rp = projectHorizontal(rh.alt, rh.az, basis);
          if (rp && rp.x > -20 && rp.x < width + 20 && rp.y > 20 && rp.y < height - 20) {
            radiantScreen = rp;
          }
        }
      }
      updateAndDrawShootingStars(nowMs, starVis, nightVision, theme, layers.horizon, activeShower, radiantScreen, tSec);
    }

    // 6.5 Analytic long-exposure star trails (diurnal arcs around celestial pole)
    if (layers.starTrails && !isAR && starVis > 0.08) {
      drawStarTrails(
        renderedStars,
        lst,
        effLat,
        basis,
        starVis,
        limitingMag,
        nightVision,
        layers.horizon,
        environment.trailHours
      );
    }

    // 7. Catalog stars (theme-tuned optical shimmer & prismatic flares)
    const fovBoost = clamp((85 - camera.fov) / 70, 0, 1.0);
    for (let i = renderedStars.length - 1; i >= 0; i--) {
      const { star, horiz, proj } = renderedStars[i];
      if (proj.x < -30 || proj.x > width + 30 || proj.y < -30 || proj.y > height + 30) continue;
      if (layers.horizon && horiz.alt < -0.5) continue;

      const lpFade = clamp((limitingMag + 0.8 + fovBoost * 0.9 - star.mag) / 1.5, 0, 1);
      if (lpFade < 0.03) continue;

      const brightTwilight = clamp((2.0 - star.mag) * 0.14, 0, 0.45);
      const localVis = clamp(starVis + (sunHoriz.alt < 4 ? brightTwilight * (1 - clamp((sunHoriz.alt + 6) / 10, 0, 1)) : 0), 0, 1);
      if (localVis < 0.02) continue;

      const belowDim = !layers.horizon && horiz.alt < 0 ? 0.48 : 1.0;
      const alphaBase = clamp(1.08 - (star.mag + 1.0) * 0.12 + fovBoost * 0.18, 0.24, 1.0);
      const altAtm = horiz.alt > 0 && horiz.alt < 12 ? 0.72 + (horiz.alt / 12) * 0.28 : 1.0;
      const shimmerSpeed = theme === 'liquidGlass' ? 1.55 : 2.1;
      const twinkleAmp = horiz.alt > 0 && horiz.alt < 25 ? 0.09 * (1 - horiz.alt / 25) : 0.04;
      const twinkle = 1 - twinkleAmp + twinkleAmp * Math.sin(tSec * (shimmerSpeed + (star.ra % 2.4)) + star.dec);

      const alpha = alphaBase * localVis * lpFade * belowDim * altAtm * twinkle;
      const sizeBase = theme === 'mirrorLake' ? 3.2 - star.mag * 0.52 : 3.85 - star.mag * 0.62;
      const radius = clamp(sizeBase + fovBoost * 0.5, 0.85, 5.4);
      const rawRgb = theme === 'mirrorLake'
        ? lerpRgb(star.colorRgb, [224, 240, 255], 0.30)
        : star.colorRgb;
      const [r, g, b] = nvRgb(rawRgb, nightVision);

      if (star.mag <= 2.3) {
        const glowMult = theme === 'liquidGlass'
          ? (star.mag <= 0.4 ? 6.4 : 4.4)
          : theme === 'mirrorLake'
            ? 3.6
            : 4.8;
        const glowR = radius * glowMult;
        const halo = ctx.createRadialGradient(proj.x, proj.y, 0, proj.x, proj.y, glowR);
        halo.addColorStop(0, `rgba(${r},${g},${b},${(alpha * 0.78).toFixed(3)})`);
        halo.addColorStop(0.28, `rgba(${r},${g},${b},${(alpha * (theme === 'liquidGlass' ? 0.30 : 0.22)).toFixed(3)})`);
        halo.addColorStop(1, `rgba(${r},${g},${b},0)`);
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(proj.x, proj.y, glowR, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = nightVision
        ? `rgba(${Math.min(255, r + 40)},12,8,${alpha.toFixed(3)})`
        : `rgba(${Math.min(255, r + 38)},${Math.min(255, g + 38)},${Math.min(255, b + 38)},${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(proj.x, proj.y, radius, 0, Math.PI * 2);
      ctx.fill();

      // Optical cross-flare / Liquid Glass prismatic flare
      const flareLimit = theme === 'liquidGlass' ? 1.25 : (theme === 'mirrorLake' ? 0.8 : 0.65);
      if (star.mag <= flareLimit && alpha > 0.32) {
        const flareLen = (theme === 'liquidGlass' ? 18 : 13) + (flareLimit - star.mag) * (theme === 'liquidGlass' ? 12 : 7.5);
        drawPrismaticFlare(proj.x, proj.y, flareLen * twinkle, rawRgb, alpha * 0.92, theme === 'liquidGlass', nightVision);
      }
    }

    // 8. Solar system bodies (Sun, Moon when on Earth, planets including blue Earth off-Earth)
    if (layers.planets) {
      drawSun(sunHoriz, basis, nightVision, layers.horizon, selection && selection.type === 'sun');

      const moonInfo = skyBodies.moon;
      const mp = (moonInfo && (!layers.horizon || moonInfo.alt >= -1.5)) ? projectHorizontal(moonInfo.alt, moonInfo.az, basis) : null;
      if (moonInfo && mp && mp.x > -40 && mp.x < width + 40 && mp.y > -40 && mp.y < height + 40) {
        const mRadius = clamp(10 + (78 - camera.fov) * 0.11, 8, 22);
        const haloR = mRadius * (2.8 + moonInfo.illumination * 2.4);
        const mHalo = ctx.createRadialGradient(mp.x, mp.y, mRadius * 0.55, mp.x, mp.y, haloR);
        const haloAlpha = (0.14 + moonInfo.illumination * 0.28) * Math.max(starVis, 0.3);
        mHalo.addColorStop(0, rgbStr(theme === 'mirrorLake' ? [210, 232, 255] : [244, 236, 200], haloAlpha, nightVision));
        mHalo.addColorStop(1, 'rgba(200, 190, 150, 0)');
        ctx.fillStyle = mHalo;
        ctx.beginPath();
        ctx.arc(mp.x, mp.y, haloR, 0, Math.PI * 2);
        ctx.fill();

        let limbAngle = moonInfo.waxing ? 0 : Math.PI;
        const sunP = projectHorizontal(sunHoriz.alt, sunHoriz.az, basis);
        if (sunP && Math.hypot(sunP.x - mp.x, sunP.y - mp.y) > 4) {
          limbAngle = Math.atan2(sunP.y - mp.y, sunP.x - mp.x);
        } else {
          limbAngle = moonInfo.brightLimbPA - Math.PI / 2;
        }
        drawMoonPhaseDisc(ctx, mp.x, mp.y, mRadius, moonInfo.elongDeg, limbAngle, nightVision);
        renderedSolarTargets.push({ type: 'moon', id: 'moon', x: mp.x, y: mp.y, r: Math.max(mRadius + 8, 20), info: moonInfo, proj: mp });
      }

      const planetsInfo = skyBodies.planets;
      for (let i = 0; i < planetsInfo.length; i++) {
        const pl = planetsInfo[i];
        if (layers.horizon && pl.alt < -0.5) continue;
        const pp = projectHorizontal(pl.alt, pl.az, basis);
        if (!pp || pp.x < -30 || pp.x > width + 30 || pp.y < -30 || pp.y > height + 30) continue;

        const plVis = clamp(starVis + (sunHoriz.alt < 4 ? 0.35 : 0), 0, 1);
        if (plVis < 0.08) continue;
        const pRadius = clamp(4.6 - pl.mag * 0.42 + fovBoost * 0.6, 2.8, 6.2);
        const [pr, pg, pb] = nvRgb(pl.colorRgb, nightVision);

        const glowR = pRadius * 4.5;
        const pHalo = ctx.createRadialGradient(pp.x, pp.y, 0, pp.x, pp.y, glowR);
        pHalo.addColorStop(0, `rgba(${pr},${pg},${pb},${(0.86 * plVis).toFixed(3)})`);
        pHalo.addColorStop(0.35, `rgba(${pr},${pg},${pb},${(0.30 * plVis).toFixed(3)})`);
        pHalo.addColorStop(1, `rgba(${pr},${pg},${pb},0)`);
        ctx.fillStyle = pHalo;
        ctx.beginPath();
        ctx.arc(pp.x, pp.y, glowR, 0, Math.PI * 2);
        ctx.fill();

        if (pl.hasRings) {
          ctx.save();
          ctx.translate(pp.x, pp.y);
          ctx.rotate(-0.42);
          ctx.strokeStyle = `rgba(${pr},${pg},${pb},${(0.75 * plVis).toFixed(3)})`;
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.ellipse(0, 0, pRadius * 2.25, pRadius * 0.72, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        ctx.fillStyle = nightVision ? `rgba(${Math.min(255, pr + 30)},20,12,${plVis.toFixed(3)})` : `rgb(${pr},${pg},${pb})`;
        ctx.beginPath();
        ctx.arc(pp.x, pp.y, pRadius, 0, Math.PI * 2);
        ctx.fill();

        renderedSolarTargets.push({ type: 'planet', id: pl.id, x: pp.x, y: pp.y, r: 18, info: pl, proj: pp });
      }
    }

    // 9. Horizon silhouette (or glowing Earth limb in ISS mode, or guide line in AR mode, or Mirror Lake reflection)
    if (layers.horizon) {
      if (isAR) {
        const linePts = [];
        const camAz = camera.az;
        for (let dAz = -170; dAz <= 170; dAz += 4) {
          linePts.push(projectHorizontal(0, normalizeDeg(camAz + dAz), basis));
        }
        drawGreatCurve(linePts, rgbStr([184, 224, 255], 0.42, nightVision), 1.0, true);
        drawCompassTicks(basis, nightVision, theme);
      } else if (viewPlanet === 'iss') {
        drawISSEarthLimb(basis, sunHoriz, issState, nightVision, tSec);
      } else {
        drawHorizon(basis, sunHoriz.alt, nightVision, theme, tSec);
      }
    }

    // 10. Selection reticle
    if (selection) {
      const pulse = 0.72 + 0.28 * Math.sin(tSec * 4.5);
      let sx = null;
      let sy = null;
      let sr = 14 + pulse * 3;
      if (selection.type === 'star') {
        const entry = starProjMap.get(selection.id);
        if (entry && entry.proj) { sx = entry.proj.x; sy = entry.proj.y; }
      } else if (selection.type === 'moon' || selection.type === 'planet') {
        const tgt = renderedSolarTargets.find((t) => t.type === selection.type && t.id === selection.id);
        if (tgt) { sx = tgt.x; sy = tgt.y; sr = Math.max(tgt.r - 2, 16) + pulse * 2.5; }
      } else if (selection.type === 'nebula') {
        const ntgt = renderedNebulaTargets.find((t) => t.id === selection.id);
        if (ntgt) { sx = ntgt.x; sy = ntgt.y; sr = Math.max(ntgt.r * 0.9, 24) + pulse * 3; }
      }
      if (sx !== null) {
        ctx.save();
        if (selection.type === 'nebula') ctx.setLineDash([4, 4]);
        ctx.strokeStyle = selection.type === 'nebula'
          ? rgbStr([236, 178, 255], 0.9 * pulse, nightVision)
          : rgbStr([255, 214, 122], 0.9 * pulse, nightVision);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 11. Collision-culled zoom-adaptive labels
    const placedBoxes = [];
    if (starVis > 0.14 || layers.planets) {
      ctx.save();
      ctx.textBaseline = 'middle';

      if (layers.planets && starVis > 0.08) {
        for (const tgt of renderedSolarTargets) {
          if (tgt.type !== 'moon' && tgt.type !== 'planet') continue;
          const label = tgt.type === 'moon' ? `月（${tgt.info.moonAge.toFixed(1)}日）` : tgt.info.nameJa;
          ctx.font = 'bold 11.5px "Hiragino Sans", system-ui, sans-serif';
          const tw = ctx.measureText(label).width;
          const offX = tgt.type === 'moon' ? Math.max(tgt.r - 6, 12) : 9;
          const box = { x1: tgt.x + offX, y1: tgt.y - 8, x2: tgt.x + offX + tw, y2: tgt.y + 8 };
          placedBoxes.push(box);
          ctx.textAlign = 'left';
          ctx.fillStyle = tgt.type === 'moon'
            ? rgbStr([255, 240, 186], 0.96, nightVision)
            : rgbStr([255, 210, 120], 0.96, nightVision);
          ctx.fillText(label, box.x1, tgt.y);
        }
      }

      if (starVis > 0.14) {
        const selectedStarId = selection && selection.type === 'star' ? selection.id : null;
        const selectedConId = selection && selection.type === 'constellation' ? selection.id : null;
        const selectedNebId = selection && selection.type === 'nebula' ? selection.id : null;

        // Nebula name labels (soft pastel rose-lavender, clickable)
        if ((layers.nebulae && layers.nebulaNames) || selectedNebId) {
          for (let i = 0; i < renderedNebulaTargets.length; i++) {
            const nt = renderedNebulaTargets[i];
            const isSelected = nt.id === selectedNebId;
            if (!isSelected && !(layers.nebulae && layers.nebulaNames)) continue;
            if (layers.horizon && nt.horiz.alt < 1.0 && !isSelected) continue;
            if (nt.x < 16 || nt.x > width - 60 || nt.y < 58 || nt.y > height - 24) continue;

            const text = `${nt.nebula.nameJa}`;
            ctx.font = isSelected
              ? 'bold 11.5px "Hiragino Sans", system-ui, sans-serif'
              : '10.5px "Hiragino Sans", system-ui, sans-serif';
            const tw = ctx.measureText(text).width;
            const lx = nt.x;
            const ly = nt.y + Math.min(nt.r * 0.62, 22) + 8;
            const box = { x1: lx - tw * 0.5, y1: ly - 7, x2: lx + tw * 0.5, y2: ly + 7 };
            if (!isSelected && placedBoxes.some((b) => boxesOverlap(box, b, 3))) continue;
            placedBoxes.push(box);
            nt.box = box;

            ctx.textAlign = 'center';
            ctx.fillStyle = isSelected
              ? rgbStr([248, 204, 255], 0.98, nightVision)
              : rgbStr([236, 194, 255], 0.86 * starVis, nightVision);
            ctx.fillText(text, lx, ly);
          }
        }

        if (layers.constellationNames || selectedConId) {
          const conLabelRgb = theme === 'airglow' ? [232, 206, 218] : theme === 'mirrorLake' ? [196, 224, 248] : [162, 206, 255];
          for (let i = 0; i < catalog.constellations.length; i++) {
            const con = catalog.constellations[i];
            const isSelected = con.id === selectedConId;
            if (!layers.constellationNames && !isSelected) continue;

            const pv = applyMat3(precMat, con.x0, con.y0, con.z0);
            const eq = vecToEq(pv.x, pv.y, pv.z);
            const h = equatorialToHorizontal(eq.ra, eq.dec, lst, effLat);
            if (layers.horizon && h.alt < 1.5 && !isSelected) continue;

            const p = projectHorizontal(h.alt, h.az, basis);
            if (!p || p.x < 30 || p.x > width - 30 || p.y < 60 || p.y > height - 30) continue;
            if (!isSelected && camera.fov > 95 && con.brightestMag > 3.2) continue;

            ctx.font = isSelected
              ? 'bold 13px "Hiragino Sans", system-ui, sans-serif'
              : '11.5px "Hiragino Sans", system-ui, sans-serif';
            const text = con.nameJa;
            const tw = ctx.measureText(text).width;
            const box = { x1: p.x - tw * 0.5, y1: p.y - 7, x2: p.x + tw * 0.5, y2: p.y + 7 };
            if (!isSelected && placedBoxes.some((b) => boxesOverlap(box, b, 6))) continue;
            placedBoxes.push(box);

            ctx.textAlign = 'center';
            ctx.fillStyle = isSelected
              ? rgbStr([130, 224, 255], 0.96, nightVision)
              : rgbStr(conLabelRgb, 0.72 * starVis, nightVision);
            ctx.fillText(text, p.x, p.y);
            renderedConstellationLabels.push({ con, box });
          }
        }

        let starLabelMagLimit = 2.15;
        if (camera.fov > 90) starLabelMagLimit = 1.25;
        else if (camera.fov > 60) starLabelMagLimit = 2.15;
        else if (camera.fov > 35) starLabelMagLimit = 3.1;
        else starLabelMagLimit = 6.0;
        starLabelMagLimit = Math.min(starLabelMagLimit, limitingMag + 0.35);

        if (layers.starNames || selectedStarId) {
          ctx.textAlign = 'left';
          for (let i = 0; i < catalog.stars.length; i++) {
            const s = catalog.stars[i];
            const isSelected = s.id === selectedStarId;
            if (!s.nameJa && !s.nameEn) continue;
            if (!isSelected && (!layers.starNames || s.mag > starLabelMagLimit)) continue;

            const entry = starProjMap.get(s.id);
            if (!entry || !entry.proj) continue;
            if (layers.horizon && entry.horiz.alt < 0.2 && !isSelected) continue;

            const { x, y } = entry.proj;
            if (x < 10 || x > width - 60 || y < 56 || y > height - 20) continue;

            const text = s.nameJa || s.nameEn;
            ctx.font = isSelected
              ? 'bold 12px "Hiragino Sans", system-ui, sans-serif'
              : '11px "Hiragino Sans", system-ui, sans-serif';
            const tw = ctx.measureText(text).width;
            const offX = clamp(5.5 - s.mag * 0.6, 5, 9);
            const box = { x1: x + offX, y1: y - 7, x2: x + offX + tw, y2: y + 7 };
            if (!isSelected && placedBoxes.some((b) => boxesOverlap(box, b, 3))) continue;
            placedBoxes.push(box);

            ctx.fillStyle = isSelected
              ? rgbStr([255, 224, 140], 0.98, nightVision)
              : rgbStr([236, 244, 255], 0.88 * starVis, nightVision);
            ctx.fillText(text, box.x1, y);
          }
        }
      }
      ctx.restore();
    }

    if (state.navTarget) {
      renderNavGuidance(state, basis, nowMs);
    }

    // Starry Music Box meridian scan line, crossing triggers & luminous ripples
    if (environment.starMusicBox && !exportingCleanFrame) {
      const scanX = width * 0.5;
      const lineGrad = ctx.createLinearGradient(0, 56, 0, height - 20);
      if (nightVision) {
        lineGrad.addColorStop(0, 'rgba(255, 108, 92, 0)');
        lineGrad.addColorStop(0.2, 'rgba(255, 108, 92, 0.34)');
        lineGrad.addColorStop(0.8, 'rgba(255, 108, 92, 0.34)');
        lineGrad.addColorStop(1, 'rgba(255, 108, 92, 0)');
      } else {
        lineGrad.addColorStop(0, 'rgba(156, 224, 255, 0)');
        lineGrad.addColorStop(0.2, 'rgba(156, 224, 255, 0.36)');
        lineGrad.addColorStop(0.8, 'rgba(156, 224, 255, 0.36)');
        lineGrad.addColorStop(1, 'rgba(156, 224, 255, 0)');
      }
      ctx.save();
      ctx.strokeStyle = lineGrad;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.moveTo(scanX, 56);
      ctx.lineTo(scanX, height - 20);
      ctx.stroke();
      ctx.setLineDash([]);

      // Small ♪ badge beneath top HUD
      const badgeY = Math.min(92, height * 0.14);
      ctx.font = '700 11px "Hiragino Sans", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = nightVision ? 'rgba(255, 154, 140, 0.85)' : 'rgba(206, 236, 255, 0.85)';
      ctx.fillText('♪', scanX, badgeY);

      let notesThisFrame = 0;
      const activeDustKeys = new Set();
      const checkCrossing = (key, curX, curY, mag, sp, isPlanet, colorRgb, label, maxR = 54) => {
        const prevX = prevMusicX.get(key);
        prevMusicX.set(key, curX);
        if (prevX === undefined) return;
        const dx = Math.abs(curX - prevX);
        if (dx < 1e-5 || dx > width * 0.22) return;
        const crossed = (prevX < scanX && curX >= scanX) || (prevX > scanX && curX <= scanX);
        if (!crossed) return;

        const lastObj = musicCooldown.get(key) || 0;
        if (nowMs - lastObj < 1500) return;
        if (nowMs - lastMusicGlobalMs < 75 || notesThisFrame >= 3) return;

        musicCooldown.set(key, nowMs);
        lastMusicGlobalMs = nowMs;
        notesThisFrame++;

        if (onMusicBoxNote) {
          onMusicBoxNote({
            id: key,
            mag,
            sp,
            yNorm: clamp(1 - curY / Math.max(1, height), 0, 1),
            isPlanet
          });
        }
        musicRipples.push({
          x: scanX,
          y: curY,
          startMs: nowMs,
          durMs: maxR < 36 ? 950 : 1400,
          maxR,
          rgb: colorRgb || [180, 226, 255],
          label: label || ''
        });
      };

      // Catalog stars: trigger all visible stars up to mag 6.0+
      const catMagCap = Math.max(6.0, limitingMag + 0.6);
      for (let i = 0; i < renderedStars.length; i++) {
        const { star, horiz, proj } = renderedStars[i];
        if (star.mag > catMagCap) continue;
        if (layers.horizon && horiz.alt < -0.5) continue;
        if (proj.y < 16 || proj.y > height - 16) continue;
        const showLabel = star.mag <= 4.2 ? (star.nameJa || star.nameEn || '') : '';
        const rMax = star.mag <= 3.6 ? 54 : 36;
        checkCrossing(`s:${star.id}`, proj.x, proj.y, star.mag, star.spectralType || star.spec || 'G', false, star.colorRgb, showLabel, rMax);
      }

      // Faint background stardust (mag 5.2–6.2): delicate quiet micro-notes
      for (let i = 0; i < renderedMusicDust.length; i++) {
        const d = renderedMusicDust[i];
        if (d.y < 16 || d.y > height - 16) continue;
        const dKey = `d:${d.id}`;
        activeDustKeys.add(dKey);
        checkCrossing(dKey, d.x, d.y, d.mag, 'A', false, d.rgb, '', 28);
      }
      for (const k of prevMusicX.keys()) {
        if (k.startsWith('d:') && !activeDustKeys.has(k)) {
          prevMusicX.delete(k);
        }
      }

      // Deep-sky nebulae & galaxies: warm ambient bloom tones
      if (layers.nebulae) {
        for (let i = 0; i < renderedNebulaTargets.length; i++) {
          const nt = renderedNebulaTargets[i];
          if (layers.horizon && nt.horiz.alt < -0.5) continue;
          if (nt.y < 16 || nt.y > height - 16) continue;
          checkCrossing(`n:${nt.id}`, nt.x, nt.y, nt.nebula.mag, 'K', true, nt.nebula.c1, nt.nebula.nameJa, 62);
        }
      }

      if (layers.planets) {
        for (let i = 0; i < renderedSolarTargets.length; i++) {
          const tgt = renderedSolarTargets[i];
          if (tgt.type !== 'planet' && tgt.type !== 'moon') continue;
          if (tgt.y < 16 || tgt.y > height - 16) continue;
          const tMag = tgt.type === 'moon' ? -2.0 : (tgt.info ? tgt.info.mag : 0);
          const tRgb = tgt.type === 'moon' ? [255, 240, 192] : (tgt.info ? tgt.info.colorRgb : [255, 220, 160]);
          const tLbl = tgt.type === 'moon' ? '月' : (tgt.info ? tgt.info.nameJa : '');
          checkCrossing(`p:${tgt.id}`, tgt.x, tgt.y, tMag, 'G', true, tRgb, tLbl, 60);
        }
      }

      // Draw luminous expanding ripples for triggered notes
      for (let i = musicRipples.length - 1; i >= 0; i--) {
        const rp = musicRipples[i];
        const u = (nowMs - rp.startMs) / rp.durMs;
        if (u >= 1) {
          musicRipples.splice(i, 1);
          continue;
        }
        const fade = (1 - u) * (1 - u);
        const rad = 5 + u * (rp.maxR || 54);
        const [rr, rg, rb] = nvRgb(rp.rgb, nightVision);
        ctx.strokeStyle = `rgba(${rr},${rg},${rb},${(fade * (rp.label ? 0.85 : 0.62)).toFixed(3)})`;
        ctx.lineWidth = (rp.label ? 1.6 : 1.15) * (1 - u * 0.45);
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rad, 0, Math.PI * 2);
        ctx.stroke();

        if (rp.label && u < 0.82) {
          ctx.font = '600 10.5px "Hiragino Sans", system-ui, sans-serif';
          ctx.textAlign = 'left';
          ctx.fillStyle = `rgba(${rr},${rg},${rb},${(fade * 0.92).toFixed(3)})`;
          ctx.fillText(`♪ ${rp.label}`, rp.x + 12, rp.y - 6 - u * 8);
        }
      }
      ctx.restore();
    } else if (prevMusicX.size > 0 || musicRipples.length > 0 || renderedMusicDust.length > 0) {
      prevMusicX.clear();
      musicRipples.length = 0;
      renderedMusicDust = [];
    }

    ctx.restore();
  }

  function pickObject(px, py) {
    const { layers } = store.getState();

    if (layers.planets) {
      for (const tgt of renderedSolarTargets) {
        if (tgt.type === 'moon' && Math.hypot(px - tgt.x, py - tgt.y) <= tgt.r) return { type: 'moon', id: 'moon' };
      }
      for (const tgt of renderedSolarTargets) {
        if (tgt.type === 'planet' && Math.hypot(px - tgt.x, py - tgt.y) <= tgt.r) return { type: 'planet', id: tgt.id };
      }
      for (const tgt of renderedSolarTargets) {
        if (tgt.type === 'sun' && Math.hypot(px - tgt.x, py - tgt.y) <= tgt.r) return { type: 'sun', id: 'sun' };
      }
    }

    let bestStar = null;
    let bestScore = Infinity;
    for (let i = 0; i < renderedStars.length; i++) {
      const { star, horiz, proj } = renderedStars[i];
      if (layers.horizon && horiz.alt < -0.5) continue;
      const dist = Math.hypot(px - proj.x, py - proj.y);
      const hitRadius = clamp(18 - star.mag * 1.1, 13, 24);
      if (dist <= hitRadius) {
        const score = dist + Math.max(0, star.mag) * 1.4;
        if (score < bestScore) {
          bestScore = score;
          bestStar = star;
        }
      }
    }
    if (bestStar) return { type: 'star', id: bestStar.id };

    // 2.5 Nebula labels & wispy clouds
    if (layers.nebulae) {
      for (let i = 0; i < renderedNebulaTargets.length; i++) {
        const nt = renderedNebulaTargets[i];
        if (nt.box && px >= nt.box.x1 - 6 && px <= nt.box.x2 + 6 && py >= nt.box.y1 - 6 && py <= nt.box.y2 + 6) {
          return { type: 'nebula', id: nt.id };
        }
      }
      let bestNeb = null;
      let bestNebDist = Infinity;
      for (let i = 0; i < renderedNebulaTargets.length; i++) {
        const nt = renderedNebulaTargets[i];
        if (layers.horizon && nt.horiz.alt < -1.0) continue;
        const d = Math.hypot(px - nt.x, py - nt.y);
        if (d <= nt.r && d < bestNebDist) {
          bestNebDist = d;
          bestNeb = nt;
        }
      }
      if (bestNeb) return { type: 'nebula', id: bestNeb.id };
    }

    for (let i = 0; i < renderedConstellationLabels.length; i++) {
      const { con, box } = renderedConstellationLabels[i];
      if (px >= box.x1 - 8 && px <= box.x2 + 8 && py >= box.y1 - 8 && py <= box.y2 + 8) {
        return { type: 'constellation', id: con.id };
      }
    }

    let bestCon = null;
    let bestSegDist = 14;
    for (let i = 0; i < renderedConstellationSegments.length; i++) {
      const seg = renderedConstellationSegments[i];
      const d = pointToSegmentDist(px, py, seg.x1, seg.y1, seg.x2, seg.y2);
      if (d < bestSegDist) {
        bestSegDist = d;
        bestCon = seg.con;
      }
    }
    if (bestCon) return { type: 'constellation', id: bestCon.id };

    return null;
  }

  const activePointers = new Map();
  let dragStart = null;
  let didDrag = false;
  let lastPinchDist = null;

  function onPointerDown(e) {
    flyAnim = null;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    canvas.setPointerCapture(e.pointerId);
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointers.size === 1) {
      dragStart = { x: e.clientX, y: e.clientY };
      didDrag = false;
      canvas.classList.add('dragging');
    } else if (activePointers.size === 2) {
      const pts = Array.from(activePointers.values());
      lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      didDrag = true;
    }
  }

  function onPointerMove(e) {
    if (!activePointers.has(e.pointerId)) return;
    const prev = activePointers.get(e.pointerId);
    const cur = { x: e.clientX, y: e.clientY };
    activePointers.set(e.pointerId, cur);

    if (activePointers.size === 1) {
      const dx = cur.x - prev.x;
      const dy = cur.y - prev.y;
      const curState = store.getState();
      if (dragStart && Math.hypot(cur.x - dragStart.x, cur.y - dragStart.y) > 6) {
        didDrag = true;
      }
      const { camera } = curState;
      const degPerPx = camera.fov / Math.min(width, height) * 0.92;
      if (curState.ar && curState.ar.active && curState.gyroEnabled) {
        // In active AR+gyro mode, horizontal drag fine-tunes compass alignment offset
        store.setAR({ azOffsetDeg: curState.ar.azOffsetDeg - dx * degPerPx });
      } else {
        if (didDrag && onManualPan) onManualPan();
        store.setCamera({
          az: camera.az - dx * degPerPx,
          alt: camera.alt + dy * degPerPx
        });
      }
    } else if (activePointers.size === 2) {
      const pts = Array.from(activePointers.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (lastPinchDist && dist > 10) {
        const { camera } = store.getState();
        store.setCamera({ fov: camera.fov * (lastPinchDist / dist) });
      }
      lastPinchDist = dist;
    }
  }

  function onPointerUp(e) {
    if (!activePointers.has(e.pointerId)) return;
    activePointers.delete(e.pointerId);
    if (activePointers.size < 2) lastPinchDist = null;
    if (activePointers.size === 0) {
      canvas.classList.remove('dragging');
      if (!didDrag) {
        const rect = canvas.getBoundingClientRect();
        store.setSelection(pickObject(e.clientX - rect.left, e.clientY - rect.top));
      }
      dragStart = null;
      didDrag = false;
    }
  }

  function onWheel(e) {
    flyAnim = null;
    e.preventDefault();
    const { camera } = store.getState();
    store.setCamera({ fov: camera.fov * (e.deltaY > 0 ? 1.1 : 0.91) });
  }

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });

  return {
    render,
    flyTo,
    exportSnapshotPNG,
    getLastSunHoriz() {
      return lastSunHoriz;
    },
    destroy() {
      ro.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
    }
  };
}
