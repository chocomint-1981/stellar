/**
 * Local catalog loader and adapter.
 * Loads stars.json, constellations.json, and cities.json via fetch(new URL(..., import.meta.url))
 * so it works identically in both Vite dev/build and zero-build native browser ES modules.
 *
 * Swapping stars.json with a larger catalog (e.g. Hipparcos/Yale BSC) only requires matching
 * the minimal fields: id, con, ra (deg), dec (deg), mag, spec.
 */

import { eqToVec } from '../astro/coords.js';

const SPECTRAL_PALETTE = {
  O: { hex: '#9bb8ff', rgb: [155, 184, 255], labelJa: '青色（超高温・約30,000K以上）' },
  B: { hex: '#b8ccff', rgb: [184, 204, 255], labelJa: '青白色（高温・約10,000〜30,000K）' },
  A: { hex: '#e8efff', rgb: [232, 239, 255], labelJa: '白色（約7,500〜10,000K）' },
  F: { hex: '#fff7e4', rgb: [255, 247, 228], labelJa: '黄白色（約6,000〜7,500K）' },
  G: { hex: '#ffe6b5', rgb: [255, 230, 181], labelJa: '黄色（太陽型・約5,200〜6,000K）' },
  K: { hex: '#ffc987', rgb: [255, 201, 135], labelJa: '橙色（やや低温・約3,700〜5,200K）' },
  M: { hex: '#ff9d6b', rgb: [255, 157, 107], labelJa: '赤橙色（低温・約3,700K以下）' },
  C: { hex: '#ff7d57', rgb: [255, 125, 87],  labelJa: '深赤色（炭素星）' },
  S: { hex: '#ff8a61', rgb: [255, 138, 97],  labelJa: '赤橙色（S型星）' },
  W: { hex: '#9ec4ff', rgb: [158, 196, 255], labelJa: '青白色（ウォルフ・ライエ星）' }
};

const DEFAULT_SPECTRAL = { hex: '#e4ebff', rgb: [228, 235, 255], labelJa: '白色（詳細分類不明）' };

/**
 * Convert spectral class string (e.g. "A1V", "M1-2Ia-ab", "G2V") to display color info.
 */
export function spectralToColor(spec) {
  if (!spec || typeof spec !== 'string') return DEFAULT_SPECTRAL;
  const letter = spec.trim().toUpperCase().charAt(0);
  return SPECTRAL_PALETTE[letter] || DEFAULT_SPECTRAL;
}

/**
 * Fetch and index all local catalog JSON files.
 */
export async function loadCatalog() {
  let rawStars, rawConstellations, cities;

  if (typeof window !== 'undefined' && window.__STELLAR_EMBEDDED_DATA__) {
    ({
      stars: rawStars,
      constellations: rawConstellations,
      cities
    } = window.__STELLAR_EMBEDDED_DATA__);
  } else {
    const [starsRes, constellationsRes, citiesRes] = await Promise.all([
      fetch(new URL('./stars.json?v=ar15', import.meta.url)),
      fetch(new URL('./constellations.json?v=ar15', import.meta.url)),
      fetch(new URL('./cities.json?v=ar15', import.meta.url))
    ]);

    if (!starsRes.ok || !constellationsRes.ok || !citiesRes.ok) {
      throw new Error('ローカル天文カタログの読み込みに失敗しました。');
    }

    [rawStars, rawConstellations, cities] = await Promise.all([
      starsRes.json(),
      constellationsRes.json(),
      citiesRes.json()
    ]);
  }

  const starById = new Map();
  const starsByConstellation = new Map();

  const stars = rawStars.map((s) => {
    const vec = eqToVec(s.ra, s.dec);
    const color = spectralToColor(s.spec);
    const enriched = {
      ...s,
      nameJa: s.nameJa || '',
      nameEn: s.nameEn || '',
      bayer: s.bayer || '',
      note: s.note || '',
      x0: vec.x,
      y0: vec.y,
      z0: vec.z,
      colorHex: color.hex,
      colorRgb: color.rgb,
      colorLabelJa: color.labelJa
    };
    starById.set(enriched.id, enriched);
    if (!starsByConstellation.has(enriched.con)) {
      starsByConstellation.set(enriched.con, []);
    }
    starsByConstellation.get(enriched.con).push(enriched);
    return enriched;
  });

  // Sort stars by brightness (brightest first) for consistent labeling/hit priority
  stars.sort((a, b) => a.mag - b.mag);
  for (const list of starsByConstellation.values()) {
    list.sort((a, b) => a.mag - b.mag);
  }

  const constellationById = new Map();
  const constellations = rawConstellations.map((c) => {
    const vec = eqToVec(c.ra, c.dec);
    const memberStars = starsByConstellation.get(c.id) || [];
    const brightestMag = memberStars.length > 0 ? memberStars[0].mag : 5.0;
    const enriched = {
      ...c,
      x0: vec.x,
      y0: vec.y,
      z0: vec.z,
      brightestMag,
      resolvedLines: c.lines
        .map(([aId, bId]) => [starById.get(aId), starById.get(bId)])
        .filter(([a, b]) => a && b)
    };
    constellationById.set(enriched.id, enriched);
    return enriched;
  });

  constellations.sort((a, b) => a.brightestMag - b.brightestMag);

  const cityById = new Map(cities.map((c) => [c.id, c]));

  return {
    stars,
    constellations,
    cities,
    starById,
    constellationById,
    starsByConstellation,
    cityById
  };
}
