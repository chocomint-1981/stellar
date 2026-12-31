/**
 * Detail card UI for selected Stars, Constellations, Sun, Moon, and Planets.
 */

import {
  jdToLST,
  jdToLocalCivil,
  localCivilToJD,
  clamp,
  precessEquatorial,
  equatorialToHorizontal,
  formatRA,
  formatDec,
  azimuthToCompassJa
} from '../astro/coords.js';
import {
  getSunHorizontal,
  getMoonHorizontal,
  getSkyBodiesFromPlanet
} from '../astro/solarSystem.js';
import { DEEP_SKY_NEBULAE_DATA, resolveTargetHorizontal } from '../render/skyCanvas.js?v=ar15';

// Locally bundled public-domain NASA / ESA photography (100% offline capable)
const CELESTIAL_PHOTOS = {
  M42:     { src: './assets/celestial/M42.jpg?v=ar5',     credit: 'NASA / ESA Hubble', globe: false },
  M31:     { src: './assets/celestial/M31.jpg?v=ar5',     credit: 'NASA / JPL / GALEX', globe: false },
  M45:     { src: './assets/celestial/M45.jpg?v=ar5',     credit: 'NASA / ESA / JPL', globe: false },
  M8:      { src: './assets/celestial/M8.jpg?v=ar5',      credit: 'NASA / ESA Hubble', globe: false },
  M20:     { src: './assets/celestial/M20.jpg?v=ar5',     credit: 'NASA / JPL / ESA', globe: false },
  M16:     { src: './assets/celestial/M16.jpg?v=ar5',     credit: 'NASA / ESA Hubble', globe: false },
  NGC7000: { src: './assets/celestial/NGC7000.jpg?v=ar5', credit: 'NASA / JPL Spitzer', globe: false },
  NGC6992: { src: './assets/celestial/NGC6992.jpg?v=ar5', credit: 'NASA / ESA Hubble', globe: false },
  NGC3372: { src: './assets/celestial/NGC3372.jpg?v=ar5', credit: 'NASA / ESA Hubble', globe: false },
  NGC2237: { src: './assets/celestial/NGC2237.jpg?v=ar5', credit: 'NASA / JPL / Chandra', globe: false },
  LMC:     { src: './assets/celestial/LMC.jpg?v=ar5',     credit: 'NASA / JPL Spitzer', globe: false },
  SMC:     { src: './assets/celestial/SMC.jpg?v=ar5',     credit: 'NASA / ESA Hubble', globe: false },
  sun:     { src: './assets/celestial/sun.jpg?v=ar5',     credit: 'NASA / SDO', globe: true },
  moon:    { src: './assets/celestial/moon.jpg?v=ar5',    credit: 'NASA / LRO', globe: true },
  mercury: { src: './assets/celestial/mercury.jpg?v=ar5', credit: 'NASA / MESSENGER', globe: true },
  venus:   { src: './assets/celestial/venus.jpg?v=ar5',   credit: 'NASA / JPL Magellan', globe: true },
  mars:    { src: './assets/celestial/mars.jpg?v=ar5',    credit: 'NASA / ESA Hubble', globe: true },
  jupiter: { src: './assets/celestial/jupiter.jpg?v=ar5', credit: 'NASA / ESA Hubble', globe: true },
  saturn:  { src: './assets/celestial/saturn.jpg?v=ar5',  credit: 'NASA / JPL Cassini', globe: true }
};

function makeProceduralGlobeCard(id, colorHex, colorRgb, label, nightVision) {
  const wrap = el('div', 'info-media-card info-media-canvas-wrap');
  const canvas = document.createElement('canvas');
  const cssW = 296, cssH = 140;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  canvas.style.width = '100%';
  canvas.style.height = 'auto';
  canvas.className = 'info-media-canvas';
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.fillStyle = nightVision ? '#0c0202' : '#030712';
  ctx.fillRect(0, 0, cssW, cssH);
  const cx = cssW * 0.5, cy = cssH * 0.5, r = 46;
  const [cr, cg, cb] = nightVision ? [210, 48, 38] : colorRgb;
  const halo = ctx.createRadialGradient(cx, cy, r * 0.7, cx, cy, r * 1.65);
  halo.addColorStop(0, `rgba(${cr},${cg},${cb},0.42)`);
  halo.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.65, 0, Math.PI * 2);
  ctx.fill();
  if (id === 'uranus' && !nightVision) {
    ctx.strokeStyle = 'rgba(180,235,245,0.45)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(cx, cy, r * 0.34, r * 1.38, 0.25, 0, Math.PI * 2);
    ctx.stroke();
  }
  const g = ctx.createRadialGradient(cx - r * 0.32, cy - r * 0.28, r * 0.1, cx, cy, r);
  g.addColorStop(0, nightVision ? '#ffc0b6' : '#ffffff');
  g.addColorStop(0.32, nightVision ? '#d4463c' : colorHex);
  g.addColorStop(1, nightVision ? '#2a0605' : `rgb(${Math.round(cr * 0.25)},${Math.round(cg * 0.28)},${Math.round(cb * 0.36)})`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  wrap.appendChild(canvas);
  wrap.appendChild(el('span', 'info-media-caption', `${label} · イメージ図`));
  return wrap;
}

// Known solar radii for prominent stars (R_sun)
const KNOWN_SOLAR_RADII = {
  Ori_alp: 764, Sco_alp: 680, Cet_omi: 350, Cyg_alp: 203, Her_alp: 284,
  Ori_bet: 79, Car_alp: 71, Per_alp: 68, Ori_zet: 20, Ori_eps: 32,
  Ori_del: 16, CMa_del: 215, Tau_alp: 44, Cas_alp: 42, UMi_alp: 38,
  UMa_alp: 30, Boo_alp: 25, Dra_gam: 53, UMi_bet: 42, Peg_bet: 95,
  Peg_eps: 185, And_bet: 86, And_gam: 80, Gem_bet: 9.1, Aur_alp: 12.2,
  Eri_alp: 9.2, Vir_alp: 7.5, CMa_gam: 5.5, Leo_alp: 3.1, Cru_alp: 8.4,
  Lyr_alp: 2.4, CMi_alp: 2.0, Aql_alp: 1.8, PsA_alp: 1.8, CMa_alp: 1.7,
  Gem_alp: 2.4, Cen_alp: 1.2, Cet_tau: 0.79, Eri_eps: 0.74
};

function estimateStarSizeInfo(star) {
  const spec = String(star.spec || 'G2V').trim();
  const sType = spec.charAt(0).toUpperCase();
  const isSuper = /Ia|Ib/.test(spec);
  const isGiant = !isSuper && /II|III/.test(spec);
  const isSub = !isSuper && !isGiant && /IV/.test(spec);

  let radiusSun = KNOWN_SOLAR_RADII[star.id];
  if (!radiusSun) {
    if (isSuper) {
      radiusSun = sType === 'M' ? 550 : sType === 'K' ? 220 : sType === 'G' ? 110 : 55;
    } else if (isGiant) {
      radiusSun = sType === 'M' ? 65 : sType === 'K' ? 22 : sType === 'G' ? 11 : 5;
    } else if (isSub) {
      radiusSun = sType === 'K' ? 4.5 : sType === 'G' ? 2.8 : 3.2;
    } else {
      radiusSun = sType === 'O' ? 11 : sType === 'B' ? 4.2 : sType === 'A' ? 2.0 : sType === 'F' ? 1.4 : sType === 'G' ? 1.0 : sType === 'K' ? 0.78 : 0.42;
    }
  }
  const classLabelJa = isSuper ? '超巨星' : isGiant ? '巨星' : isSub ? '準巨星' : '主系列星';
  return { radiusSun, classLabelJa };
}

function makePhotoMediaCard(photoId, altText) {
  const info = CELESTIAL_PHOTOS[photoId];
  if (!info) return null;
  const wrap = el('div', 'info-media-card');
  const img = document.createElement('img');
  img.className = `info-media-photo${info.globe ? ' is-globe' : ''}`;
  img.src = info.src;
  img.alt = altText;
  img.loading = 'eager';
  img.decoding = 'async';
  img.addEventListener('error', () => {
    wrap.remove();
  });
  wrap.appendChild(img);
  wrap.appendChild(el('span', 'info-media-caption', `Photo: ${info.credit}`));
  return wrap;
}

function makeStarVisualCard(star, nightVision) {
  const wrap = el('div', 'info-media-card info-media-canvas-wrap');
  const canvas = document.createElement('canvas');
  const cssW = 296;
  const cssH = 128;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  canvas.style.width = '100%';
  canvas.style.height = 'auto';
  canvas.className = 'info-media-canvas';

  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);

  const bg = ctx.createLinearGradient(0, 0, cssW, cssH);
  if (nightVision) {
    bg.addColorStop(0, '#120303');
    bg.addColorStop(1, '#200505');
  } else {
    bg.addColorStop(0, '#04091a');
    bg.addColorStop(0.55, '#07112b');
    bg.addColorStop(1, '#0c1836');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, cssW, cssH);

  for (let i = 0; i < 28; i++) {
    const sx = ((i * 73 + 19) % 288) + 4;
    const sy = ((i * 41 + 11) % 116) + 6;
    const sr = (i % 3 === 0) ? 1.1 : 0.65;
    ctx.fillStyle = nightVision ? 'rgba(255,95,80,0.28)' : 'rgba(220,236,255,0.28)';
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  const { radiusSun, classLabelJa } = estimateStarSizeInfo(star);
  const [sr, sg, sb] = nightVision
    ? [Math.round(0.3 * star.colorRgb[0] + 0.59 * star.colorRgb[1] + 0.11 * star.colorRgb[2]), 18, 12]
    : star.colorRgb;
  const sunRgb = nightVision ? [210, 26, 18] : [255, 224, 148];

  const ratioLabel = radiusSun >= 10
    ? `約 ${Math.round(radiusSun).toLocaleString()} 倍`
    : `約 ${radiusSun.toFixed(1)} 倍`;

  if (radiusSun >= 12) {
    const giantR = Math.min(260, 120 + Math.log10(radiusSun) * 48);
    const gx = cssW + giantR - 118;
    const gy = cssH * 0.52;

    const halo = ctx.createRadialGradient(gx, gy, giantR * 0.85, gx, gy, giantR + 34);
    halo.addColorStop(0, `rgba(${sr},${sg},${sb},0.55)`);
    halo.addColorStop(1, `rgba(${sr},${sg},${sb},0)`);
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(gx, gy, giantR + 34, 0, Math.PI * 2);
    ctx.fill();

    const body = ctx.createRadialGradient(gx - giantR * 0.25, gy - giantR * 0.15, giantR * 0.1, gx, gy, giantR);
    body.addColorStop(0, 'rgba(255,255,255,0.92)');
    body.addColorStop(0.28, `rgba(${sr},${sg},${sb},0.96)`);
    body.addColorStop(1, `rgba(${Math.round(sr * 0.45)},${Math.round(sg * 0.4)},${Math.round(sb * 0.45)},1)`);
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(gx, gy, giantR, 0, Math.PI * 2);
    ctx.fill();

    const sunX = 76;
    const sunY = cssH * 0.56;
    const sunR = radiusSun > 180 ? 3.2 : 5.5;
    const sh = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, sunR * 3.4);
    sh.addColorStop(0, `rgba(${sunRgb[0]},${sunRgb[1]},${sunRgb[2]},0.85)`);
    sh.addColorStop(1, `rgba(${sunRgb[0]},${sunRgb[1]},${sunRgb[2]},0)`);
    ctx.fillStyle = sh;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR * 3.4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = `rgb(${sunRgb[0]},${sunRgb[1]},${sunRgb[2]})`;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = '600 10.5px sans-serif';
    ctx.fillStyle = nightVision ? '#ff9d90' : 'rgba(230,240,255,0.9)';
    ctx.textAlign = 'center';
    ctx.fillText('太陽 (1 R☉)', sunX, sunY + 24);
  } else {
    const maxR = 34;
    const refMax = Math.max(1.0, radiusSun);
    const sunR = Math.max(6, (1.0 / refMax) * maxR);
    const targetR = Math.max(6, (radiusSun / refMax) * maxR);

    const drawGlobe = (cx, cy, r, rgb, label, sub) => {
      const h = ctx.createRadialGradient(cx, cy, r * 0.4, cx, cy, r * 1.9);
      h.addColorStop(0, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.55)`);
      h.addColorStop(1, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0)`);
      ctx.fillStyle = h;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.9, 0, Math.PI * 2);
      ctx.fill();

      const g = ctx.createRadialGradient(cx - r * 0.28, cy - r * 0.28, r * 0.08, cx, cy, r);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.55, `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`);
      g.addColorStop(1, `rgb(${Math.round(rgb[0] * 0.58)},${Math.round(rgb[1] * 0.58)},${Math.round(rgb[2] * 0.62)})`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.textAlign = 'center';
      ctx.font = '600 10.5px sans-serif';
      ctx.fillStyle = nightVision ? '#ffa296' : 'rgba(235,244,255,0.92)';
      ctx.fillText(label, cx, cy + maxR + 18);
      ctx.font = '10px sans-serif';
      ctx.fillStyle = nightVision ? '#d47062' : 'rgba(170,196,232,0.85)';
      ctx.fillText(sub, cx, cy + maxR + 31);
    };

    drawGlobe(88, 56, sunR, sunRgb, '太陽', '1.0 R☉');
    drawGlobe(208, 56, targetR, [sr, sg, sb], star.nameJa || star.nameEn || star.bayer, ratioLabel);
  }

  ctx.textAlign = 'left';
  ctx.font = '700 11px sans-serif';
  ctx.fillStyle = nightVision ? '#ffaaa0' : '#ffde96';
  ctx.fillText(`${classLabelJa} · 直径 太陽の${ratioLabel}`, 12, 20);

  if (radiusSun >= 12) {
    ctx.font = '10px sans-serif';
    ctx.fillStyle = nightVision ? '#d47062' : 'rgba(180,206,240,0.78)';
    ctx.fillText('※大きさの比較イメージ', 12, 34);
  }

  wrap.appendChild(canvas);
  wrap.appendChild(el('span', 'info-media-caption', `スペクトル型 ${star.spec || '不明'}`));
  return wrap;
}

function makeConstellationVisualCard(con, memberStars, nightVision) {
  const wrap = el('div', 'info-media-card info-media-canvas-wrap');
  const canvas = document.createElement('canvas');
  const cssW = 296;
  const cssH = 148;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  canvas.style.width = '100%';
  canvas.style.height = 'auto';
  canvas.className = 'info-media-canvas';

  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);

  const bg = ctx.createRadialGradient(cssW * 0.5, cssH * 0.45, 12, cssW * 0.5, cssH * 0.5, cssW * 0.65);
  if (nightVision) {
    bg.addColorStop(0, '#200606');
    bg.addColorStop(1, '#0c0202');
  } else {
    bg.addColorStop(0, '#0d1b3f');
    bg.addColorStop(1, '#040919');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, cssW, cssH);

  ctx.strokeStyle = nightVision ? 'rgba(255,90,75,0.14)' : 'rgba(148,196,255,0.14)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.arc(cssW / 2, cssH / 2, 54, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cssW / 2 - 64, cssH / 2);
  ctx.lineTo(cssW / 2 + 64, cssH / 2);
  ctx.moveTo(cssW / 2, cssH / 2 - 62);
  ctx.lineTo(cssW / 2, cssH / 2 + 62);
  ctx.stroke();

  const deg = Math.PI / 180;
  const ra0 = con.ra * deg;
  const dec0 = con.dec * deg;
  const sinD0 = Math.sin(dec0);
  const cosD0 = Math.cos(dec0);

  function proj(s) {
    const ra = s.ra * deg;
    const dec = s.dec * deg;
    const dRa = ra - ra0;
    const sinD = Math.sin(dec);
    const cosD = Math.cos(dec);
    const cosC = sinD0 * sinD + cosD0 * cosD * Math.cos(dRa);
    if (cosC <= 0.05) return null;
    const x = -(cosD * Math.sin(dRa)) / cosC;
    const y = -(cosD0 * sinD - sinD0 * cosD * Math.cos(dRa)) / cosC;
    return { x, y };
  }

  const starPts = new Map();
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const s of memberStars) {
    const p = proj(s);
    if (!p) continue;
    starPts.set(s.id, p);
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  const spanX = Math.max(0.08, maxX - minX);
  const spanY = Math.max(0.08, maxY - minY);
  const scale = Math.min((cssW - 64) / spanX, (cssH - 46) / spanY);
  const midX = (minX + maxX) * 0.5;
  const midY = (minY + maxY) * 0.5;

  const toCanvas = (p) => ({
    x: cssW * 0.5 + (p.x - midX) * scale,
    y: cssH * 0.5 + (p.y - midY) * scale
  });

  ctx.strokeStyle = nightVision ? 'rgba(255,100,85,0.62)' : 'rgba(138,198,255,0.68)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (const [a, b] of con.resolvedLines || []) {
    const pa = starPts.get(a.id);
    const pb = starPts.get(b.id);
    if (!pa || !pb) continue;
    const ca = toCanvas(pa);
    const cb = toCanvas(pb);
    ctx.moveTo(ca.x, ca.y);
    ctx.lineTo(cb.x, cb.y);
  }
  ctx.stroke();

  for (const s of memberStars) {
    const p = starPts.get(s.id);
    if (!p) continue;
    const c = toCanvas(p);
    const r = Math.max(1.5, Math.min(4.6, 3.8 - s.mag * 0.45));
    const [sr, sg, sb] = nightVision
      ? [Math.round(0.3 * s.colorRgb[0] + 0.59 * s.colorRgb[1] + 0.11 * s.colorRgb[2]), 20, 14]
      : s.colorRgb;

    const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, r * 2.8);
    g.addColorStop(0, `rgba(${sr},${sg},${sb},0.75)`);
    g.addColorStop(1, `rgba(${sr},${sg},${sb},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(c.x, c.y, r * 2.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = nightVision ? '#ffb0a4' : '#ffffff';
    ctx.beginPath();
    ctx.arc(c.x, c.y, r * 0.72, 0, Math.PI * 2);
    ctx.fill();
  }

  const labeled = memberStars.filter((s) => s.nameJa && starPts.has(s.id)).slice(0, 3);
  ctx.font = '600 10px sans-serif';
  ctx.fillStyle = nightVision ? 'rgba(255,168,156,0.9)' : 'rgba(220,236,255,0.9)';
  for (const s of labeled) {
    const c = toCanvas(starPts.get(s.id));
    const label = s.nameJa.replace(/（.*）/, '');
    const lx = c.x > cssW - 76 ? c.x - 6 : c.x + 7;
    ctx.textAlign = c.x > cssW - 76 ? 'right' : 'left';
    ctx.fillText(label, lx, c.y + 3);
  }

  wrap.appendChild(canvas);
  wrap.appendChild(el('span', 'info-media-caption', `${con.nameEn} · 星図`));
  return wrap;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function pad2Alt(n) {
  return String(Math.floor(n)).padStart(2, '0');
}

function fmtHourMin(hourFloat) {
  if (hourFloat === null || hourFloat === undefined || Number.isNaN(hourFloat)) return '--:--';
  const totalMin = Math.round(((hourFloat % 24) + 24) % 24 * 60) % 1440;
  return `${pad2Alt(Math.floor(totalMin / 60))}:${pad2Alt(totalMin % 60)}`;
}

function computeDailyAltitudeProfile(target, state, catalog) {
  const local = jdToLocalCivil(state.jd, state.tzOffset);
  const startJd = localCivilToJD({ year: local.year, month: local.month, day: local.day, hour: 0, minute: 0, second: 0 }, state.tzOffset);
  const curHour = clamp(local.hour + local.minute / 60 + (local.second || 0) / 3600, 0, 24);
  const steps = 96; // 15-min intervals
  const samples = [];
  let maxAlt = -999;
  let minAlt = 999;
  let transitHour = 0;
  let riseHour = null;
  let setHour = null;

  for (let i = 0; i <= steps; i++) {
    const hr = (i / steps) * 24;
    const sampleJd = startJd + hr / 24;
    const res = resolveTargetHorizontal(target, { ...state, jd: sampleJd }, catalog);
    const sun = getSunHorizontal(sampleJd, state.observer.lat, state.observer.lon);
    const alt = res ? res.alt : -90;
    samples.push({ hr, alt, sunAlt: sun.alt });
    if (alt > maxAlt) {
      maxAlt = alt;
      transitHour = hr;
    }
    if (alt < minAlt) minAlt = alt;
    if (i > 0) {
      const prev = samples[i - 1].alt;
      if (riseHour === null && prev < 0 && alt >= 0) {
        const frac = (-prev) / Math.max(0.0001, alt - prev);
        riseHour = samples[i - 1].hr + frac * (24 / steps);
      }
      if (setHour === null && prev >= 0 && alt < 0) {
        const frac = prev / Math.max(0.0001, prev - alt);
        setHour = samples[i - 1].hr + frac * (24 / steps);
      }
    }
  }

  return {
    samples,
    curHour,
    maxAlt,
    minAlt,
    transitHour,
    transitJd: startJd + transitHour / 24,
    riseHour,
    setHour
  };
}

export function initInfoCard(store, catalog, onNavigateTarget, onJumpTransit, onOpenOrrery, onOpenCon3d) {
  const card = document.getElementById('info-card');
  let mythOpenConId = null;

  function makeFindButton(type, id, label) {
    if (!onNavigateTarget) return null;
    const btn = el('button', 'info-find-btn', '🎯 夜空で探す（矢印ガイド）');
    btn.type = 'button';
    btn.addEventListener('click', () => onNavigateTarget({ type, id, label }));
    return btn;
  }

  function makeOrreryButton(planetId) {
    if (!onOpenOrrery) return null;
    const btn = el('button', 'info-orrery-btn', '🪐 太陽系の配置を見る（オーラリー）');
    btn.type = 'button';
    btn.addEventListener('click', () => onOpenOrrery(planetId));
    return btn;
  }

  function makeAltitudeProfileCard(target, state) {
    const prof = computeDailyAltitudeProfile(target, state, catalog);
    const nv = Boolean(state.environment.nightVision);
    const wrap = el('div', 'info-alt-card');

    wrap.appendChild(el('div', 'info-alt-heading', '📈 今日の出没・南中（高度変化）'));

    const stats = el('div', 'info-alt-stats');
    const makeCell = (lbl, val) => {
      const c = el('div', 'info-alt-cell');
      c.appendChild(el('span', 'info-alt-label', lbl));
      c.appendChild(el('span', 'info-alt-val', val));
      return c;
    };
    if (prof.minAlt >= 0) {
      stats.appendChild(makeCell('昇る', '沈まない'));
      stats.appendChild(makeCell('最高', `${fmtHourMin(prof.transitHour)} (${Math.round(prof.maxAlt)}°)`));
      stats.appendChild(makeCell('沈む', '周極'));
    } else if (prof.maxAlt < 0) {
      stats.appendChild(makeCell('昇る', '昇らない'));
      stats.appendChild(makeCell('最高', `${fmtHourMin(prof.transitHour)} (${Math.round(prof.maxAlt)}°)`));
      stats.appendChild(makeCell('沈む', '終日下'));
    } else {
      stats.appendChild(makeCell('昇る', fmtHourMin(prof.riseHour)));
      stats.appendChild(makeCell('南中', `${fmtHourMin(prof.transitHour)} (${Math.round(prof.maxAlt)}°)`));
      stats.appendChild(makeCell('沈む', fmtHourMin(prof.setHour)));
    }
    wrap.appendChild(stats);

    const canvas = document.createElement('canvas');
    const cssW = 280;
    const cssH = 82;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    canvas.style.width = '100%';
    canvas.style.height = 'auto';
    canvas.className = 'info-alt-canvas';

    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);

    const padL = 6, padR = 6, padT = 8, padB = 16;
    const plotW = cssW - padL - padR;
    const plotH = cssH - padT - padB;
    const toX = (hr) => padL + (hr / 24) * plotW;
    const toY = (alt) => padT + ((90 - clamp(alt, -90, 90)) / 180) * plotH;
    const y0 = toY(0);

    // Day vs night background bands
    for (let i = 0; i < prof.samples.length - 1; i++) {
      const s = prof.samples[i];
      const x1 = toX(s.hr);
      const x2 = toX(prof.samples[i + 1].hr);
      if (s.sunAlt > -6) {
        ctx.fillStyle = nv ? 'rgba(90,14,12,0.34)' : 'rgba(255,214,138,0.12)';
        ctx.fillRect(x1, padT, x2 - x1 + 0.5, plotH);
      } else {
        ctx.fillStyle = nv ? 'rgba(18,3,3,0.7)' : 'rgba(8,16,38,0.55)';
        ctx.fillRect(x1, padT, x2 - x1 + 0.5, plotH);
      }
    }

    // Horizon line (0 deg)
    ctx.strokeStyle = nv ? 'rgba(255,95,80,0.45)' : 'rgba(160,198,255,0.42)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(padL, y0);
    ctx.lineTo(padL + plotW, y0);
    ctx.stroke();
    ctx.setLineDash([]);

    // Fill area above horizon
    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, padT, plotW, y0 - padT);
    ctx.clip();
    ctx.beginPath();
    ctx.moveTo(toX(prof.samples[0].hr), y0);
    for (const s of prof.samples) ctx.lineTo(toX(s.hr), toY(s.alt));
    ctx.lineTo(toX(24), y0);
    ctx.closePath();
    ctx.fillStyle = nv ? 'rgba(255,92,78,0.22)' : 'rgba(124,208,255,0.22)';
    ctx.fill();
    ctx.restore();

    // Curve
    ctx.strokeStyle = nv ? '#ff8e80' : '#7cd4ff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < prof.samples.length; i++) {
      const s = prof.samples[i];
      if (i === 0) ctx.moveTo(toX(s.hr), toY(s.alt));
      else ctx.lineTo(toX(s.hr), toY(s.alt));
    }
    ctx.stroke();

    // Peak transit dot
    const tx = toX(prof.transitHour);
    const ty = toY(prof.maxAlt);
    ctx.fillStyle = nv ? '#ffb0a4' : '#ffde96';
    ctx.beginPath();
    ctx.arc(tx, ty, 3, 0, Math.PI * 2);
    ctx.fill();

    // Current time vertical line
    const cxLine = toX(prof.curHour);
    ctx.strokeStyle = nv ? 'rgba(255,176,164,0.85)' : 'rgba(255,222,150,0.85)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cxLine, padT);
    ctx.lineTo(cxLine, padT + plotH);
    ctx.stroke();

    // Axis ticks (0, 6, 12, 18, 24)
    ctx.font = '9.5px monospace';
    ctx.fillStyle = nv ? '#c8685c' : 'rgba(170,196,232,0.72)';
    for (const hTick of [0, 6, 12, 18, 24]) {
      ctx.textAlign = hTick === 0 ? 'left' : hTick === 24 ? 'right' : 'center';
      ctx.fillText(`${hTick}`, toX(hTick), cssH - 4);
    }

    wrap.appendChild(canvas);

    if (onJumpTransit && prof.maxAlt >= 0) {
      const jumpBtn = el('button', 'info-alt-jump-btn', `⏱ 南中（${fmtHourMin(prof.transitHour)}）へ移動`);
      jumpBtn.type = 'button';
      jumpBtn.addEventListener('click', () => onJumpTransit(prof.transitJd, target));
      wrap.appendChild(jumpBtn);
    }

    return wrap;
  }

  function makeStat(label, valueNodeOrText, valueClass = '') {
    const wrap = el('div');
    wrap.appendChild(el('span', 'info-stat-label', label));
    const val = el('span', `info-stat-value ${valueClass}`.trim());
    if (typeof valueNodeOrText === 'string') {
      val.textContent = valueNodeOrText;
    } else {
      val.appendChild(valueNodeOrText);
    }
    wrap.appendChild(val);
    return wrap;
  }

  function makeHeader(kind, title, subtitle) {
    const header = el('div', 'info-card-header');
    const titleWrap = el('div');
    titleWrap.appendChild(el('span', 'info-kind', kind));
    titleWrap.appendChild(el('h3', 'info-title', title));
    if (subtitle) titleWrap.appendChild(el('p', 'info-subtitle', subtitle));

    const closeBtn = el('button', 'close-btn', '×');
    closeBtn.type = 'button';
    closeBtn.title = '閉じる';
    closeBtn.addEventListener('click', () => store.setSelection(null));

    header.appendChild(titleWrap);
    header.appendChild(closeBtn);
    return header;
  }

  function renderStar(star, state) {
    const con = catalog.constellationById.get(star.con);
    const lst = jdToLST(state.jd, state.observer.lon);
    const eq = state.layers.precession ? precessEquatorial(star.ra, star.dec, state.jd) : { ra: star.ra, dec: star.dec };
    const horiz = equatorialToHorizontal(eq.ra, eq.dec, lst, state.observer.lat);

    card.innerHTML = '';
    const subParts = [];
    if (star.nameEn) subParts.push(star.nameEn);
    if (star.bayer) subParts.push(star.bayer);
    if (star.hip) subParts.push(`HIP ${star.hip}`);
    card.appendChild(makeHeader('恒星', star.nameJa || star.nameEn || star.bayer || star.id, subParts.join(' · ')));

    if (con) {
      const conBtn = el('button', 'info-link-btn', `✦ ${con.nameJa}（${con.nameEn}）を見る`);
      conBtn.type = 'button';
      conBtn.addEventListener('click', () => store.setSelection({ type: 'constellation', id: con.id }));
      card.appendChild(conBtn);
    }
    card.appendChild(makeStarVisualCard(star, Boolean(state.environment.nightVision)));
    const findStarBtn = makeFindButton('star', star.id, star.nameJa || star.nameEn || star.bayer || star.id);
    if (findStarBtn) card.appendChild(findStarBtn);

    const grid = el('div', 'info-grid');
    grid.appendChild(makeStat('等級（明るさ）', `${star.mag.toFixed(2)} 等`));

    const specWrap = el('span');
    specWrap.style.display = 'inline-flex';
    specWrap.style.alignItems = 'center';
    specWrap.style.gap = '5px';
    const swatch = el('span', 'color-swatch');
    swatch.style.backgroundColor = star.colorHex;
    specWrap.appendChild(swatch);
    specWrap.appendChild(document.createTextNode(star.spec || '不明'));
    grid.appendChild(makeStat('スペクトル型', specWrap));

    const distText = star.distLy != null
      ? `約 ${star.distLy >= 100 ? Math.round(star.distLy).toLocaleString() : star.distLy} 光年`
      : '不明';
    grid.appendChild(makeStat('地球からの距離', distText));

    const isUp = horiz.alt >= 0;
    grid.appendChild(makeStat('現在の見え方', `${isUp ? '地平線上' : '地平線下'}（${horiz.alt.toFixed(1)}°）`, isUp ? 'info-status-up' : 'info-status-down'));
    grid.appendChild(makeStat('方位', `${azimuthToCompassJa(horiz.az)}（${Math.round(horiz.az)}°）`));
    grid.appendChild(makeStat('赤経 / 赤緯 (J2000)', `${formatRA(star.ra).slice(0, 6)} / ${formatDec(star.dec).slice(0, 4)}`));
    card.appendChild(grid);

    card.appendChild(el('p', 'info-subtitle', `色・温度の目安: ${star.colorLabelJa}`));
    if (star.note) {
      const noteEl = el('p', 'info-desc', star.note);
      noteEl.style.marginTop = '8px';
      card.appendChild(noteEl);
    }
    if (star.nameOrigin) {
      const originBox = el('div', 'info-origin-box');
      originBox.appendChild(el('div', 'info-origin-heading', '✦ 名前の由来・ものがたり'));
      originBox.appendChild(el('p', 'info-origin-text', star.nameOrigin));
      card.appendChild(originBox);
    }
    if (con && con.myth) {
      card.appendChild(el('p', 'info-desc-sub', `【${con.nameJa}の由来】${con.myth}`));
    }
    card.appendChild(makeAltitudeProfileCard({ type: 'star', id: star.id, label: star.nameJa || star.nameEn || star.id }, state));
  }

  function renderConstellation(con, state) {
    const lst = jdToLST(state.jd, state.observer.lon);
    const eq = state.layers.precession ? precessEquatorial(con.ra, con.dec, state.jd) : { ra: con.ra, dec: con.dec };
    const horiz = equatorialToHorizontal(eq.ra, eq.dec, lst, state.observer.lat);
    const memberStars = catalog.starsByConstellation.get(con.id) || [];

    card.innerHTML = '';
    card.appendChild(makeHeader(`星座 · ${con.season}`, con.nameJa, `${con.nameEn}（${con.id}）`));
    card.appendChild(makeConstellationVisualCard(con, memberStars, Boolean(state.environment.nightVision)));
    const findConBtn = makeFindButton('constellation', con.id, con.nameJa);
    if (findConBtn) card.appendChild(findConBtn);
    if (onOpenCon3d) {
      const con3dBtn = el('button', 'info-orrery-btn', '🧊 3D奥行きワープ（横から見る）');
      con3dBtn.type = 'button';
      con3dBtn.addEventListener('click', () => onOpenCon3d(con.id));
      card.appendChild(con3dBtn);
    }

    const grid = el('div', 'info-grid');
    const isUp = horiz.alt >= 0;
    grid.appendChild(makeStat('中心高度', `${horiz.alt.toFixed(1)}°（${isUp ? '地平線上' : '地平線下'}）`, isUp ? 'info-status-up' : 'info-status-down'));
    grid.appendChild(makeStat('中心方位', `${azimuthToCompassJa(horiz.az)}（${Math.round(horiz.az)}°）`));
    grid.appendChild(makeStat('見ごろの季節', con.season));
    grid.appendChild(makeStat('収録恒星数', `${memberStars.length} 個`));
    card.appendChild(grid);

    card.appendChild(el('p', 'info-desc', con.myth));

    // Toggle button for concise mythology / origin story
    const isMythOpen = mythOpenConId === con.id;
    const mythBtn = el('button', `info-myth-btn ${isMythOpen ? 'open' : ''}`.trim(), isMythOpen ? '📖 神話をとじる' : '📖 神話・由来をよむ');
    mythBtn.type = 'button';
    mythBtn.addEventListener('click', () => {
      mythOpenConId = mythOpenConId === con.id ? null : con.id;
      renderConstellation(con, store.getState());
    });
    card.appendChild(mythBtn);

    if (isMythOpen) {
      const mythBox = el('div', 'info-myth-box');
      mythBox.appendChild(el('div', 'info-myth-heading', `📖 ${con.nameJa}の物語・由来`));
      const storyText = con.mythStory || con.myth || '';
      for (const para of storyText.split('\n').map((s) => s.trim()).filter(Boolean)) {
        mythBox.appendChild(el('p', 'info-myth-text', para));
      }
      card.appendChild(mythBox);
    }

    const notable = memberStars.filter((s) => s.nameJa || s.nameEn || s.mag <= 3.0).slice(0, 8);
    if (notable.length > 0) {
      const wrap = el('div', 'info-stars-wrap');
      wrap.appendChild(el('div', 'info-stars-label', '主な恒星（タップで詳細）'));
      const chips = el('div', 'info-chip-list');
      for (const s of notable) {
        const chip = el('button', 'info-chip', `${s.nameJa || s.nameEn || s.bayer} (${s.mag.toFixed(1)}等)`);
        chip.type = 'button';
        chip.addEventListener('click', () => store.setSelection({ type: 'star', id: s.id }));
        chips.appendChild(chip);
      }
      wrap.appendChild(chips);
      card.appendChild(wrap);
    }
    card.appendChild(makeAltitudeProfileCard({ type: 'constellation', id: con.id, label: con.nameJa }, state));
  }

  function renderMoon(state) {
    const moon = getMoonHorizontal(state.jd, state.observer.lat, state.observer.lon);
    card.innerHTML = '';
    card.appendChild(makeHeader('衛星・月', `月（${moon.phaseNameJa}）`, 'Moon'));
    const moonPhoto = makePhotoMediaCard('moon', '月（NASA LRO）');
    if (moonPhoto) card.appendChild(moonPhoto);
    const findMoonBtn = makeFindButton('moon', 'moon', '月');
    if (findMoonBtn) card.appendChild(findMoonBtn);

    const grid = el('div', 'info-grid');
    grid.appendChild(makeStat('月齢', `${moon.moonAge.toFixed(1)} 日`));
    grid.appendChild(makeStat('輝面比（明るさ）', `${(moon.illumination * 100).toFixed(1)} %`));
    grid.appendChild(makeStat('地球からの距離', `約 ${Math.round(moon.distanceKm).toLocaleString()} km`));
    const isUp = moon.alt >= 0;
    grid.appendChild(makeStat('現在の見え方', `${isUp ? '地平線上' : '地平線下'}（${moon.alt.toFixed(1)}°）`, isUp ? 'info-status-up' : 'info-status-down'));
    grid.appendChild(makeStat('方位', `${azimuthToCompassJa(moon.az)}（${Math.round(moon.az)}°）`));
    grid.appendChild(makeStat('太陽離角', `${moon.elongDeg.toFixed(1)}°`));
    card.appendChild(grid);

    card.appendChild(el('p', 'info-desc', `現在の月は「${moon.phaseNameJa}」です。約29.53日周期で満ち欠けを繰り返し、太陽との位置関係で光る面が変化します。`));
    card.appendChild(makeAltitudeProfileCard({ type: 'moon', id: 'moon', label: '月' }, state));
    const orrBtn = makeOrreryButton('earth');
    if (orrBtn) card.appendChild(orrBtn);
  }

  function renderSun(state) {
    const sky = getSkyBodiesFromPlanet(state.jd, state.observer.lat, state.observer.lon, state.viewPlanet || 'earth', state.layers.precession);
    const sun = sky.sun;
    card.innerHTML = '';
    card.appendChild(makeHeader('恒星・太陽', '太陽', 'Sun'));
    const sunPhoto = makePhotoMediaCard('sun', '太陽（NASA SDO）');
    if (sunPhoto) card.appendChild(sunPhoto);
    const findSunBtn = makeFindButton('sun', 'sun', '太陽');
    if (findSunBtn) card.appendChild(findSunBtn);

    const grid = el('div', 'info-grid');
    grid.appendChild(makeStat('現在の空の状態', sun.phaseLabel));
    grid.appendChild(makeStat('観測地との距離', `${sun.distanceAU.toFixed(3)} AU`));
    const isUp = sun.alt >= 0;
    grid.appendChild(makeStat('高度', `${sun.alt.toFixed(1)}°（${isUp ? '地平線上' : '地平線下'}）`, isUp ? 'info-status-up' : 'info-status-down'));
    grid.appendChild(makeStat('方位', `${azimuthToCompassJa(sun.az)}（${Math.round(sun.az)}°）`));
    grid.appendChild(makeStat('黄経', `${sun.eclLon.toFixed(1)}°`));
    grid.appendChild(makeStat('赤経 / 赤緯', `${formatRA(sun.ra).slice(0, 6)} / ${formatDec(sun.dec).slice(0, 4)}`));
    card.appendChild(grid);

    card.appendChild(el('p', 'info-desc', '太陽の高度によって昼・ゴールデンアワー・薄明・夜が切り替わります。黄道上を1年かけて一周します。'));
    card.appendChild(makeAltitudeProfileCard({ type: 'sun', id: 'sun', label: '太陽' }, state));
    const orrBtn = makeOrreryButton('sun');
    if (orrBtn) card.appendChild(orrBtn);
  }

  function renderPlanet(planetId, state) {
    const sky = getSkyBodiesFromPlanet(state.jd, state.observer.lat, state.observer.lon, state.viewPlanet || 'earth', state.layers.precession);
    const pl = sky.planets.find((p) => p.id === planetId);
    if (!pl) {
      card.classList.add('hidden');
      return;
    }

    card.innerHTML = '';
    card.appendChild(makeHeader('太陽系天体', `${pl.symbol} ${pl.nameJa}`, pl.nameEn));
    const plPhoto = makePhotoMediaCard(pl.id, `${pl.nameJa}（NASA）`);
    if (plPhoto) card.appendChild(plPhoto);
    else card.appendChild(makeProceduralGlobeCard(pl.id, pl.colorHex, pl.colorRgb, pl.nameJa, Boolean(state.environment.nightVision)));
    const findPlBtn = makeFindButton('planet', pl.id, pl.nameJa);
    if (findPlBtn) card.appendChild(findPlBtn);

    const grid = el('div', 'info-grid');
    grid.appendChild(makeStat('推定等級', `${pl.mag.toFixed(1)} 等`));
    grid.appendChild(makeStat('観測地からの距離', `${pl.distEarthAU.toFixed(2)} AU`));
    const isUp = pl.alt >= 0;
    grid.appendChild(makeStat('現在の見え方', `${isUp ? '地平線上' : '地平線下'}（${pl.alt.toFixed(1)}°）`, isUp ? 'info-status-up' : 'info-status-down'));
    grid.appendChild(makeStat('方位', `${azimuthToCompassJa(pl.az)}（${Math.round(pl.az)}°）`));
    grid.appendChild(makeStat('太陽からの距離', `${pl.distSunAU.toFixed(2)} AU`));
    grid.appendChild(makeStat('赤経 / 赤緯', `${formatRA(pl.ra).slice(0, 6)} / ${formatDec(pl.dec).slice(0, 4)}`));
    card.appendChild(grid);

    card.appendChild(el('p', 'info-desc', pl.note));
    card.appendChild(makeAltitudeProfileCard({ type: 'planet', id: pl.id, label: pl.nameJa }, state));
    const orrBtn = makeOrreryButton(pl.id);
    if (orrBtn) card.appendChild(orrBtn);
  }

  function renderNebula(nebulaId, state) {
    const neb = DEEP_SKY_NEBULAE_DATA.find((n) => n.id === nebulaId);
    if (!neb) {
      card.classList.add('hidden');
      return;
    }
    const con = catalog.constellationById.get(neb.con);
    const lst = jdToLST(state.jd, state.observer.lon);
    const eq = state.layers.precession ? precessEquatorial(neb.ra, neb.dec, state.jd) : { ra: neb.ra, dec: neb.dec };
    const horiz = equatorialToHorizontal(eq.ra, eq.dec, lst, state.observer.lat);

    card.innerHTML = '';
    card.appendChild(makeHeader(`星雲・銀河 · ${neb.kindJa}`, neb.nameJa, `${neb.nameEn} · ${neb.catalogCode}`));

    if (con) {
      const conBtn = el('button', 'info-link-btn', `✦ ${con.nameJa}（${con.nameEn}）を見る`);
      conBtn.type = 'button';
      conBtn.addEventListener('click', () => store.setSelection({ type: 'constellation', id: con.id }));
      card.appendChild(conBtn);
    }

    const nebPhoto = makePhotoMediaCard(neb.id, `${neb.nameJa}（NASA / ESA）`);
    if (nebPhoto) card.appendChild(nebPhoto);
    const findNebBtn = makeFindButton('nebula', neb.id, neb.nameJa);
    if (findNebBtn) card.appendChild(findNebBtn);

    // Hubble 3-color palette preview
    const palRow = el('div', 'nebula-palette-row');
    palRow.appendChild(el('span', 'info-stat-label', '彩りイメージ'));
    const dots = el('div', 'nebula-palette-dots');
    for (const c of [neb.c1, neb.c2, neb.c3]) {
      const dot = el('span', 'nebula-dot');
      dot.style.backgroundColor = `rgb(${c[0]},${c[1]},${c[2]})`;
      dot.style.boxShadow = `0 0 8px rgba(${c[0]},${c[1]},${c[2]},0.75)`;
      dots.appendChild(dot);
    }
    palRow.appendChild(dots);
    card.appendChild(palRow);

    const grid = el('div', 'info-grid');
    grid.appendChild(makeStat('見かけの等級', `${neb.mag.toFixed(1)} 等`));
    const distLabel = neb.distLy >= 10000
      ? `約 ${(neb.distLy / 10000).toFixed(1)} 万光年`
      : `約 ${Math.round(neb.distLy).toLocaleString()} 光年`;
    grid.appendChild(makeStat('地球からの距離', distLabel));
    const isUp = horiz.alt >= 0;
    grid.appendChild(makeStat('現在の見え方', `${isUp ? '地平線上' : '地平線下'}（${horiz.alt.toFixed(1)}°）`, isUp ? 'info-status-up' : 'info-status-down'));
    grid.appendChild(makeStat('方位', `${azimuthToCompassJa(horiz.az)}（${Math.round(horiz.az)}°）`));
    grid.appendChild(makeStat('赤経 / 赤緯 (J2000)', `${formatRA(neb.ra).slice(0, 6)} / ${formatDec(neb.dec).slice(0, 4)}`));
    grid.appendChild(makeStat('種別', neb.kindJa));
    card.appendChild(grid);

    card.appendChild(el('p', 'info-desc', neb.note));
    card.appendChild(makeAltitudeProfileCard({ type: 'nebula', id: neb.id, label: neb.nameJa }, state));
  }

  function update(state) {
    const sel = state.selection;
    if (!sel) {
      card.classList.add('hidden');
      return;
    }
    card.classList.remove('hidden');
    if (sel.type === 'star') {
      const star = catalog.starById.get(sel.id);
      if (star) renderStar(star, state);
      else card.classList.add('hidden');
    } else if (sel.type === 'constellation') {
      const con = catalog.constellationById.get(sel.id);
      if (con) renderConstellation(con, state);
      else card.classList.add('hidden');
    } else if (sel.type === 'moon') {
      renderMoon(state);
    } else if (sel.type === 'sun') {
      renderSun(state);
    } else if (sel.type === 'planet') {
      renderPlanet(sel.id, state);
    } else if (sel.type === 'nebula') {
      renderNebula(sel.id, state);
    }
  }

  let lastUpdateMs = 0;
  store.subscribe((state, reason) => {
    if (!state.selection) {
      card.classList.add('hidden');
      return;
    }
    const now = performance.now();
    if (reason === 'selection' || now - lastUpdateMs > 250) {
      lastUpdateMs = now;
      update(state);
    }
  });
}
