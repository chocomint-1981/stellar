/**
 * Planisphere-style circular star card PNG exporter (1200 x 1520 px).
 * Syncs visually with the active theme (liquidGlass / airglow / mirrorLake),
 * includes Hubble-tinted translucent nebulae, optional constellation lines,
 * constellation names, star names, and Moon/planets.
 */

import {
  DEG2RAD,
  clamp,
  jdToLST,
  jdToLocalCivil,
  getPrecessionMatrix,
  applyMat3,
  eqToVec,
  vecToEq,
  galacticToEquatorial,
  equatorialToHorizontal
} from '../astro/coords.js';
import { getMoonHorizontal, getPlanetsHorizontal } from '../astro/solarSystem.js';
import {
  drawMoonPhaseDisc,
  DEEP_SKY_NEBULAE_DATA,
  drawNebulaMistyCloud
} from './skyCanvas.js?v=ar15';

function pad2Card(n) {
  return String(Math.floor(n)).padStart(2, '0');
}

function projectPlanisphere(altDeg, azDeg, cx, cy, domeR) {
  if (altDeg < -0.5) return null;
  const r = domeR * ((90 - clamp(altDeg, 0, 90)) / 90);
  const azRad = azDeg * DEG2RAD;
  return {
    x: cx - r * Math.sin(azRad),
    y: cy - r * Math.cos(azRad)
  };
}

export function exportStarCard(state, catalog, customMessage = '', options = {}) {
  const {
    showConstellationLines = true,
    showConstellationNames = true,
    showStarNames = true,
    showSolarSystem = true
  } = options;
  const { jd, tzOffset, observer, layers } = state;
  const theme = state.theme || 'liquidGlass';
  const local = jdToLocalCivil(jd, tzOffset);
  const lst = jdToLST(jd, observer.lon);
  const precMat = layers.precession ? getPrecessionMatrix(jd) : [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const moon = getMoonHorizontal(jd, observer.lat, observer.lon);
  const planets = getPlanetsHorizontal(jd, observer.lat, observer.lon, layers.precession);

  // Theme palettes matching the live sky renderer & Liquid Glass UI
  const palettes = {
    liquidGlass: {
      bg0: '#0d1a3a', bg1: '#070d20', bg2: '#03060f',
      dome0: '#07112b', dome1: '#0c193a', dome2: '#152954',
      borderOuter: 'rgba(204, 228, 255, 0.42)', borderInner: 'rgba(255, 222, 152, 0.22)',
      ringMain: 'rgba(220, 238, 255, 0.62)', ringSub: 'rgba(164, 206, 255, 0.26)',
      domeRim: 'rgba(232, 244, 255, 0.85)',
      accentText: 'rgba(255, 222, 152, 0.90)', compassText: '#e6f2ff',
      lineColor: 'rgba(162, 208, 255, 0.44)', conLabel: 'rgba(168, 212, 255, 0.82)',
      starLabel: 'rgba(240, 246, 255, 0.90)', planetLabel: '#ffde96',
      mw0: 'rgba(146, 188, 252, 0.11)', mw1: 'rgba(176, 156, 245, 0.05)',
      airglowRim: null, prismatic: true
    },
    airglow: {
      bg0: '#241a36', bg1: '#120d20', bg2: '#070510',
      dome0: '#081230', dome1: '#23204a', dome2: '#6e425c',
      borderOuter: 'rgba(255, 208, 184, 0.44)', borderInner: 'rgba(255, 184, 152, 0.20)',
      ringMain: 'rgba(255, 212, 188, 0.60)', ringSub: 'rgba(255, 186, 160, 0.24)',
      domeRim: 'rgba(255, 214, 188, 0.84)',
      accentText: 'rgba(255, 214, 182, 0.92)', compassText: '#ffe2cc',
      lineColor: 'rgba(238, 212, 224, 0.42)', conLabel: 'rgba(242, 212, 224, 0.80)',
      starLabel: 'rgba(255, 244, 238, 0.90)', planetLabel: '#ffd09c',
      mw0: 'rgba(202, 188, 232, 0.09)', mw1: 'rgba(228, 156, 158, 0.05)',
      airglowRim: 'rgba(242, 156, 122, 0.34)', prismatic: false
    },
    mirrorLake: {
      bg0: '#0e203c', bg1: '#071226', bg2: '#030814',
      dome0: '#051026', dome1: '#0b1e3e', dome2: '#1a355c',
      borderOuter: 'rgba(214, 234, 255, 0.42)', borderInner: 'rgba(186, 218, 248, 0.20)',
      ringMain: 'rgba(216, 236, 255, 0.60)', ringSub: 'rgba(176, 212, 248, 0.25)',
      domeRim: 'rgba(226, 242, 255, 0.88)',
      accentText: 'rgba(204, 230, 255, 0.90)', compassText: '#e6f4ff',
      lineColor: 'rgba(208, 228, 250, 0.40)', conLabel: 'rgba(204, 228, 250, 0.80)',
      starLabel: 'rgba(240, 248, 255, 0.90)', planetLabel: '#cce8ff',
      mw0: 'rgba(156, 204, 246, 0.09)', mw1: 'rgba(118, 170, 228, 0.04)',
      airglowRim: null, prismatic: false
    }
  };
  const pal = palettes[theme] || palettes.liquidGlass;

  const W = 1200;
  const H = 1520;
  const cx = W / 2;
  const cy = 670;
  const domeR = 470;

  const off = document.createElement('canvas');
  off.width = W;
  off.height = H;
  const ctx = off.getContext('2d');

  // Poster background
  const bg = ctx.createRadialGradient(cx, cy, 120, cx, cy, 980);
  bg.addColorStop(0, pal.bg0);
  bg.addColorStop(0.55, pal.bg1);
  bg.addColorStop(1, pal.bg2);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Decorative double poster border
  ctx.strokeStyle = pal.borderOuter;
  ctx.lineWidth = 2;
  ctx.strokeRect(36, 36, W - 72, H - 72);
  ctx.strokeStyle = pal.borderInner;
  ctx.lineWidth = 1;
  ctx.strokeRect(48, 48, W - 96, H - 96);

  // Outer planisphere rings
  ctx.strokeStyle = pal.ringMain;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(cx, cy, domeR + 18, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = pal.ringSub;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, domeR + 28, 0, Math.PI * 2);
  ctx.stroke();

  // Header caption
  ctx.textAlign = 'center';
  ctx.fillStyle = pal.accentText;
  ctx.font = '600 22px "Hiragino Sans", system-ui, sans-serif';
  ctx.fillText('STARRY SKY MEMORY CARD', cx, 108);

  // Clip sky dome interior
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, domeR, 0, Math.PI * 2);
  ctx.clip();

  const domeBg = ctx.createRadialGradient(cx, cy, 40, cx, cy, domeR);
  domeBg.addColorStop(0, pal.dome0);
  domeBg.addColorStop(0.72, pal.dome1);
  domeBg.addColorStop(1, pal.dome2);
  ctx.fillStyle = domeBg;
  ctx.fillRect(cx - domeR, cy - domeR, domeR * 2, domeR * 2);

  if (pal.airglowRim) {
    const rimGlow = ctx.createRadialGradient(cx, cy, domeR * 0.62, cx, cy, domeR);
    rimGlow.addColorStop(0, 'rgba(0,0,0,0)');
    rimGlow.addColorStop(1, pal.airglowRim);
    ctx.fillStyle = rimGlow;
    ctx.fillRect(cx - domeR, cy - domeR, domeR * 2, domeR * 2);
  }

  // Milky Way soft multi-layer band
  if (layers.milkyWay !== false) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < 88; i++) {
      const l = (i / 88) * 360;
      const eq = galacticToEquatorial(l, Math.sin(l * DEG2RAD * 3) * 2.1);
      const v = eqToVec(eq.ra, eq.dec);
      const pv = applyMat3(precMat, v.x, v.y, v.z);
      const peq = vecToEq(pv.x, pv.y, pv.z);
      const h = equatorialToHorizontal(peq.ra, peq.dec, lst, observer.lat);
      const p = projectPlanisphere(h.alt, h.az, cx, cy, domeR);
      if (!p) continue;
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 64);
      g.addColorStop(0, i % 2 === 0 ? pal.mw0 : pal.mw1);
      g.addColorStop(1, 'rgba(80, 110, 180, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 64, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Hubble-tinted translucent nebulae (matches live sky canvas)
  if (layers.nebulae !== false) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < DEEP_SKY_NEBULAE_DATA.length; i++) {
      const neb = DEEP_SKY_NEBULAE_DATA[i];
      const pv = applyMat3(precMat, neb.x0, neb.y0, neb.z0);
      const eq = vecToEq(pv.x, pv.y, pv.z);
      const h = equatorialToHorizontal(eq.ra, eq.dec, lst, observer.lat);
      if (h.alt < 3) continue;
      const p = projectPlanisphere(h.alt, h.az, cx, cy, domeR);
      if (!p) continue;
      const rMajor = clamp(neb.angDeg * 8.5, 22, 68);
      drawNebulaMistyCloud(ctx, p.x, p.y, rMajor, neb, 1.0, false);
    }
    ctx.restore();
  }

  // Subtle decorative background stardust
  let seed = 918273;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 420; i++) {
    const rad = Math.sqrt(rand()) * (domeR - 4);
    const th = rand() * Math.PI * 2;
    const sz = 0.8 + Math.pow(rand(), 2.2) * 1.3;
    const al = 0.16 + Math.pow(rand(), 1.8) * 0.48;
    ctx.fillStyle = `rgba(232, 242, 255, ${al.toFixed(3)})`;
    ctx.fillRect(cx + Math.cos(th) * rad, cy + Math.sin(th) * rad, sz, sz);
  }

  // Altitude guide rings (30°, 60°)
  ctx.strokeStyle = 'rgba(180, 208, 248, 0.13)';
  ctx.lineWidth = 1;
  for (const a of [30, 60]) {
    ctx.beginPath();
    ctx.arc(cx, cy, domeR * ((90 - a) / 90), 0, Math.PI * 2);
    ctx.stroke();
  }

  // Subtle shooting star accent on airglow theme
  if (theme === 'airglow' && layers.shootingStars !== false) {
    const sx1 = cx - 220;
    const sy1 = cy - 235;
    const sx2 = cx - 125;
    const sy2 = cy - 178;
    const sg = ctx.createLinearGradient(sx1, sy1, sx2, sy2);
    sg.addColorStop(0, 'rgba(180, 214, 255, 0)');
    sg.addColorStop(0.6, 'rgba(255, 224, 204, 0.45)');
    sg.addColorStop(1, 'rgba(255, 252, 244, 0.92)');
    ctx.strokeStyle = sg;
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sx1, sy1);
    ctx.lineTo(sx2, sy2);
    ctx.stroke();
  }

  // Project all stars
  const projMap = new Map();
  for (const s of catalog.stars) {
    const pv = applyMat3(precMat, s.x0, s.y0, s.z0);
    const eq = vecToEq(pv.x, pv.y, pv.z);
    const h = equatorialToHorizontal(eq.ra, eq.dec, lst, observer.lat);
    const p = projectPlanisphere(h.alt, h.az, cx, cy, domeR);
    if (p) projMap.set(s.id, { star: s, horiz: h, p });
  }

  // Constellation lines (trimmed slightly near endpoints)
  if (showConstellationLines) {
    ctx.strokeStyle = pal.lineColor;
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    for (const con of catalog.constellations) {
      for (const [a, b] of con.resolvedLines) {
        const ea = projMap.get(a.id);
        const eb = projMap.get(b.id);
        if (!ea || !eb) continue;
        const segLen = Math.hypot(eb.p.x - ea.p.x, eb.p.y - ea.p.y);
        if (segLen < 8) continue;
        const trim = Math.min(5, segLen * 0.14) / segLen;
        ctx.moveTo(ea.p.x + (eb.p.x - ea.p.x) * trim, ea.p.y + (eb.p.y - ea.p.y) * trim);
        ctx.lineTo(eb.p.x - (eb.p.x - ea.p.x) * trim, eb.p.y - (eb.p.y - ea.p.y) * trim);
      }
    }
    ctx.stroke();
  }

  // Stars (with prismatic cross-flares on Liquid Glass theme)
  for (const { star, p } of projMap.values()) {
    const sizeBase = theme === 'mirrorLake' ? 3.8 - star.mag * 0.62 : 4.5 - star.mag * 0.72;
    const r = clamp(sizeBase, 1.0, 6.2);
    const [cr, cg, cb] = star.colorRgb;
    if (star.mag <= 1.9) {
      const halo = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * (pal.prismatic ? 5.2 : 4.2));
      halo.addColorStop(0, `rgba(${cr},${cg},${cb},0.82)`);
      halo.addColorStop(0.35, `rgba(${cr},${cg},${cb},0.26)`);
      halo.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * (pal.prismatic ? 5.2 : 4.2), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = `rgb(${Math.min(255, cr + 32)},${Math.min(255, cg + 32)},${Math.min(255, cb + 32)})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();

    if (star.mag <= (pal.prismatic ? 1.25 : 0.65)) {
      const fLen = (pal.prismatic ? 20 : 14) + (1.4 - star.mag) * 9;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const fg = ctx.createLinearGradient(p.x, p.y, p.x + dx * fLen, p.y + dy * fLen);
        if (pal.prismatic) {
          fg.addColorStop(0.0, 'rgba(255, 254, 250, 0.90)');
          fg.addColorStop(0.34, 'rgba(132, 224, 255, 0.62)');
          fg.addColorStop(0.68, 'rgba(212, 158, 255, 0.40)');
          fg.addColorStop(1.0, 'rgba(255, 212, 146, 0)');
        } else {
          fg.addColorStop(0.0, `rgba(${cr},${cg},${cb},0.55)`);
          fg.addColorStop(1.0, `rgba(${cr},${cg},${cb},0)`);
        }
        ctx.strokeStyle = fg;
        ctx.lineWidth = pal.prismatic ? 1.25 : 0.95;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + dx * fLen, p.y + dy * fLen);
        ctx.stroke();
      }
    }
  }

  // Collision-avoidance label box tracker
  const placedBoxes = [];
  function overlapsExisting(box, pad = 4) {
    return placedBoxes.some(
      (b) => !(box.x2 + pad < b.x1 || box.x1 - pad > b.x2 || box.y2 + pad < b.y1 || box.y1 - pad > b.y2)
    );
  }

  // Moon & visible planets
  if (showSolarSystem) {
    const moonP = projectPlanisphere(moon.alt, moon.az, cx, cy, domeR);
    if (moonP) {
      drawMoonPhaseDisc(ctx, moonP.x, moonP.y, 12, moon.elongDeg, moon.waxing ? 0 : Math.PI, false);
      placedBoxes.push({ x1: moonP.x - 14, y1: moonP.y - 14, x2: moonP.x + 14, y2: moonP.y + 14 });
    }

    for (const pl of planets) {
      const pp = projectPlanisphere(pl.alt, pl.az, cx, cy, domeR);
      if (!pp) continue;
      ctx.fillStyle = pl.colorHex;
      ctx.beginPath();
      ctx.arc(pp.x, pp.y, 4.6, 0, Math.PI * 2);
      ctx.fill();
      if (pl.hasRings) {
        ctx.save();
        ctx.translate(pp.x, pp.y);
        ctx.rotate(-0.42);
        ctx.strokeStyle = pl.colorHex;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.ellipse(0, 0, 9.5, 3.2, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      ctx.font = 'bold 14px "Hiragino Sans", system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const tw = ctx.measureText(pl.nameJa).width;
      const box = { x1: pp.x + 8, y1: pp.y - 8, x2: pp.x + 8 + tw, y2: pp.y + 8 };
      if (!overlapsExisting(box, 3)) {
        placedBoxes.push(box);
        ctx.fillStyle = pal.planetLabel;
        ctx.fillText(pl.nameJa, box.x1, pp.y);
      }
    }
  }

  // Bright star names
  if (showStarNames) {
    ctx.font = '13px "Hiragino Sans", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = pal.starLabel;
    for (const { star, horiz, p } of projMap.values()) {
      if (!star.nameJa || star.mag > 1.45 || horiz.alt < 6) continue;
      const tw = ctx.measureText(star.nameJa).width;
      const box = { x1: p.x + 7, y1: p.y - 7, x2: p.x + 7 + tw, y2: p.y + 7 };
      if (overlapsExisting(box, 3)) continue;
      placedBoxes.push(box);
      ctx.fillText(star.nameJa, box.x1, p.y);
    }
  }

  // Constellation names
  if (showConstellationNames) {
    ctx.font = '13.5px "Hiragino Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = pal.conLabel;
    const sortedCons = catalog.constellations.slice().sort((a, b) => a.brightestMag - b.brightestMag);
    for (const con of sortedCons) {
      const pv = applyMat3(precMat, con.x0, con.y0, con.z0);
      const eq = vecToEq(pv.x, pv.y, pv.z);
      const h = equatorialToHorizontal(eq.ra, eq.dec, lst, observer.lat);
      if (h.alt < 10) continue;
      const p = projectPlanisphere(h.alt, h.az, cx, cy, domeR);
      if (!p) continue;
      const tw = ctx.measureText(con.nameJa).width;
      const box = { x1: p.x - tw * 0.5, y1: p.y - 8, x2: p.x + tw * 0.5, y2: p.y + 8 };
      if (overlapsExisting(box, 5)) continue;
      placedBoxes.push(box);
      ctx.fillText(con.nameJa, p.x, p.y);
    }
  }

  ctx.restore(); // end circular clip

  // Horizon border ring
  ctx.strokeStyle = pal.domeRim;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(cx, cy, domeR, 0, Math.PI * 2);
  ctx.stroke();

  // Cardinal compass markers outside ring
  const dirs = [
    { az: 0, label: 'N  北' },
    { az: 90, label: 'E  東' },
    { az: 180, label: 'S  南' },
    { az: 270, label: 'W  西' }
  ];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 20px "Hiragino Sans", system-ui, sans-serif';
  ctx.fillStyle = pal.compassText;
  for (const d of dirs) {
    const rad = d.az * DEG2RAD;
    ctx.fillText(d.label, cx - (domeR + 50) * Math.sin(rad), cy - (domeR + 50) * Math.cos(rad));
  }

  // Footer: Message, Date, Location, Moon age
  const msg = (customMessage || '').trim() || 'あの日、見上げた夜空';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#f7f9ff';
  ctx.font = '700 42px "Hiragino Sans", system-ui, sans-serif';
  ctx.fillText(msg.slice(0, 26), cx, 1256);

  ctx.strokeStyle = pal.borderOuter;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx - 190, 1298);
  ctx.lineTo(cx + 190, 1298);
  ctx.stroke();

  ctx.fillStyle = '#d4e2fa';
  ctx.font = '600 28px "Hiragino Sans", system-ui, sans-serif';
  ctx.fillText(`${local.year}年${local.month}月${local.day}日  ${pad2Card(local.hour)}:${pad2Card(local.minute)}`, cx, 1348);

  const latLabel = `${Math.abs(observer.lat).toFixed(2)}°${observer.lat >= 0 ? 'N' : 'S'}`;
  const lonLabel = `${Math.abs(observer.lon).toFixed(2)}°${observer.lon >= 0 ? 'E' : 'W'}`;
  ctx.fillStyle = '#a6bce2';
  ctx.font = '22px "Hiragino Sans", system-ui, sans-serif';
  ctx.fillText(`${observer.name}（${latLabel}, ${lonLabel}）`, cx, 1396);

  ctx.fillStyle = pal.accentText;
  ctx.font = '19px "Hiragino Sans", system-ui, sans-serif';
  ctx.fillText(`月齢 ${moon.moonAge.toFixed(1)}日（${moon.phaseNameJa}） · Stellar 星空シミュレータ`, cx, 1442);

  const fileName = `stellar-card-${local.year}${pad2Card(local.month)}${pad2Card(local.day)}-${pad2Card(local.hour)}${pad2Card(local.minute)}.png`;
  const link = document.createElement('a');
  link.download = fileName;
  link.href = off.toDataURL('image/png');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  return fileName;
}
