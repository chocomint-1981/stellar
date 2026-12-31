/**
 * Interactive 2D top-down / 3D orbital perspective Solar System Orrery modal.
 * Includes:
 *  - Mercury through Pluto + 1P/Halley's Comet (with glowing anti-solar tail)
 *  - Real-time orbiting moons for Earth, Mars (Phobos/Deimos), Jupiter (4 Galilean), Saturn (4 incl. Titan)
 *  - Follow-Lock camera tracking any selected planet up to 20x zoom
 *  - Deep-space spacecraft probes (Voyager 1/2, New Horizons, Hayabusa2)
 *  - "Sky From This Planet" space-travel jump into the main planetarium view
 */

import { clamp, jdToLocalCivil, localCivilToJD } from '../astro/coords.js';
import {
  getSolarSystemHeliocentric,
  samplePlanetOrbitPoints,
  getPlanetMoons,
  getISSOrbitState,
  VIEW_PLANET_META
} from '../astro/solarSystem.js';
import { resolveTargetHorizontal } from '../render/skyCanvas.js?v=ar15';
import { SPEED_PRESETS } from '../state/store.js?v=ar15';

function pad2Orrery(n) {
  return String(Math.floor(n)).padStart(2, '0');
}

const ORRERY_DEG2RAD = Math.PI / 180;
const VISITABLE_WORLDS = new Set(['earth', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto', 'iss']);

export function initOrreryModal(store, showToast, renderer, catalog) {
  const modal = document.getElementById('orrery-modal');
  const closeBtn = document.getElementById('close-orrery-btn');
  const canvas = document.getElementById('orrery-canvas');
  const dateEl = document.getElementById('orrery-date');
  const infoEl = document.getElementById('orrery-info');
  const dimBtns = modal ? modal.querySelectorAll('[data-orrery-dim]') : [];
  const scaleBtns = modal ? modal.querySelectorAll('[data-orrery-scale]') : [];

  const followBtn = document.getElementById('orrery-follow-btn');
  const visitBtn = document.getElementById('orrery-visit-btn');
  const revBtn = document.getElementById('orrery-rev');
  const playBtn = document.getElementById('orrery-play');
  const fwdBtn = document.getElementById('orrery-fwd');
  const speedSelect = document.getElementById('orrery-speed');
  const nowBtn = document.getElementById('orrery-now');
  const conjBtn = document.getElementById('orrery-conj2020');
  const paradeBtn = document.getElementById('orrery-parade2040');
  const halleyBtn = document.getElementById('orrery-halley2061');
  const issBtn = document.getElementById('orrery-iss');
  const zoomInBtn = document.getElementById('orrery-zoom-in');
  const zoomOutBtn = document.getElementById('orrery-zoom-out');
  const zoomResetBtn = document.getElementById('orrery-zoom-reset');

  let viewDim = '2d';
  let scaleMode = 'compressed';
  let selectedId = 'earth';
  let followLocked = false;
  let playing = false;
  let direction = 1;
  let rafId = null;
  let lastFrameMs = 0;
  let renderedHits = [];

  const MIN_ZOOM = 0.45;
  const MAX_ZOOM = 20.0;
  let yawDeg = 0;
  let pitchDeg = 90;
  let zoom3d = 1.0;
  let panX = 0;
  let panY = 0;
  let savedYaw3d = 32;
  let savedPitch3d = 28;
  let tiltAnim = null;

  // Center offset in mapped plot coordinates (used for Follow-Lock)
  let focusOffset = { sx: 0, sy: 0, sz: 0 };

  function isOpen() {
    return Boolean(modal && !modal.classList.contains('hidden'));
  }

  function syncZoomLabel() {
    if (zoomResetBtn) {
      zoomResetBtn.textContent = `${zoom3d >= 10 ? zoom3d.toFixed(0) : zoom3d.toFixed(1)}×`;
    }
  }

  function syncActionButtons() {
    if (followBtn) {
      followBtn.classList.toggle('active', followLocked);
      followBtn.textContent = followLocked ? '🎯 追従ロック: ON' : '🎯 追従ロック: OFF';
    }
    if (visitBtn) {
      const canVisit = VISITABLE_WORLDS.has(selectedId);
      visitBtn.disabled = !canVisit;
      if (selectedId === 'earth') {
        visitBtn.textContent = '🌍 地球の空を見る';
      } else if (selectedId === 'iss') {
        visitBtn.textContent = '🛰 ISSから空を見る';
      } else if (canVisit) {
        const m = VIEW_PLANET_META[selectedId];
        visitBtn.textContent = `🚀 ${m ? m.nameJa : ''}から空を見る`;
      } else {
        visitBtn.textContent = '🚀 惑星を選ぶと移動可';
      }
    }
  }

  function mapRadius(rAU, maxPlotR) {
    if (scaleMode === 'inner') return (rAU / 1.85) * maxPlotR;
    if (scaleMode === 'true') return (rAU / 45.0) * maxPlotR;
    return (Math.pow(Math.max(0, rAU), 0.36) / Math.pow(44.0, 0.36)) * maxPlotR;
  }

  function toMappedVec(xAU, yAU, zAU, maxPlotR) {
    const r = Math.hypot(xAU, yAU, zAU);
    if (r < 1e-6) return { sx: 0, sy: 0, sz: 0 };
    const mr = mapRadius(r, maxPlotR);
    const k = mr / r;
    const zBoost = scaleMode === 'compressed' ? 1.9 : 1.0;
    return { sx: xAU * k, sy: yAU * k, sz: zAU * k * zBoost };
  }

  function projectMapped(sx, sy, sz, cx, cy, maxPlotR) {
    const dx = sx - focusOffset.sx;
    const dy = sy - focusOffset.sy;
    const dz = sz - focusOffset.sz;

    const yRad = yawDeg * ORRERY_DEG2RAD;
    const cyaw = Math.cos(yRad);
    const syaw = Math.sin(yRad);
    const rx = dx * cyaw - dy * syaw;
    const ry = dx * syaw + dy * cyaw;
    const rz = dz;

    const pRad = pitchDeg * ORRERY_DEG2RAD;
    const sinP = Math.sin(pRad);
    const cosP = Math.cos(pRad);
    const upY = ry * sinP + rz * cosP;
    const depth = -ry * cosP + rz * sinP;

    const tiltFactor = clamp((90 - Math.abs(pitchDeg)) / 45, 0, 1);
    const camDist = maxPlotR * 3.1;
    const rawPersp = camDist / Math.max(camDist * 0.25, camDist - depth);
    const persp = 1 + (rawPersp - 1) * tiltFactor;
    const effScale = persp * zoom3d;

    return {
      x: cx + panX + rx * effScale,
      y: cy + panY - upY * effScale,
      depth,
      scale: effScale
    };
  }

  function projectPoint(xAU, yAU, zAU, cx, cy, maxPlotR) {
    const v = toMappedVec(xAU, yAU, zAU, maxPlotR);
    return projectMapped(v.sx, v.sy, v.sz, cx, cy, maxPlotR);
  }

  function startTiltTransition(targetDim) {
    if (targetDim === '3d') {
      tiltAnim = {
        startMs: performance.now(),
        durMs: 520,
        fromYaw: yawDeg,
        toYaw: savedYaw3d,
        fromPitch: pitchDeg,
        toPitch: savedPitch3d,
        fromZoom: zoom3d,
        toZoom: Math.max(1.06, Math.min(zoom3d, 3.0)),
        fromPanX: panX,
        fromPanY: panY
      };
    } else {
      if (Math.abs(pitchDeg) < 84) {
        savedYaw3d = yawDeg;
        savedPitch3d = pitchDeg;
      }
      tiltAnim = {
        startMs: performance.now(),
        durMs: 460,
        fromYaw: yawDeg,
        toYaw: 0,
        fromPitch: pitchDeg,
        toPitch: 90,
        fromZoom: zoom3d,
        toZoom: Math.min(zoom3d, 3.0),
        fromPanX: panX,
        fromPanY: panY
      };
    }
  }

  function drawRingArc(ctx, rAU, cx, cy, maxPlotR, strokeStyle, lineWidth, dashed) {
    ctx.save();
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    if (dashed) ctx.setLineDash([3, 4]);
    ctx.beginPath();
    const segs = 72;
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const p = projectPoint(Math.cos(a) * rAU, Math.sin(a) * rAU, 0, cx, cy, maxPlotR);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawSaturnRingHalf(ctx, cx, cy, rx, ry, rotAngle, isFront, nightVision, alpha = 0.85) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rotAngle);
    ctx.beginPath();
    if (isFront) ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI);
    else ctx.ellipse(0, 0, rx, ry, 0, Math.PI, Math.PI * 2);
    ctx.strokeStyle = nightVision
      ? `rgba(255,124,108,${(alpha * 0.85).toFixed(3)})`
      : `rgba(244,222,172,${alpha.toFixed(3)})`;
    ctx.lineWidth = Math.max(1.4, rx * 0.16);
    ctx.stroke();
    ctx.beginPath();
    if (isFront) ctx.ellipse(0, 0, rx * 1.24, ry * 1.24, 0, 0, Math.PI);
    else ctx.ellipse(0, 0, rx * 1.24, ry * 1.24, 0, Math.PI, Math.PI * 2);
    ctx.strokeStyle = nightVision
      ? `rgba(255,112,96,${(alpha * 0.35).toFixed(3)})`
      : `rgba(218,196,154,${(alpha * 0.4).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.8, rx * 0.08);
    ctx.stroke();
    ctx.restore();
  }

  function renderOrrery(nowMs = performance.now()) {
    if (!canvas || !isOpen()) return;

    if (tiltAnim) {
      const u = clamp((nowMs - tiltAnim.startMs) / tiltAnim.durMs, 0, 1);
      const ease = 1 - Math.pow(1 - u, 3);
      yawDeg = tiltAnim.fromYaw + (tiltAnim.toYaw - tiltAnim.fromYaw) * ease;
      pitchDeg = tiltAnim.fromPitch + (tiltAnim.toPitch - tiltAnim.fromPitch) * ease;
      zoom3d = tiltAnim.fromZoom + (tiltAnim.toZoom - tiltAnim.fromZoom) * ease;
      panX = (tiltAnim.fromPanX || 0) * (1 - ease);
      panY = (tiltAnim.fromPanY || 0) * (1 - ease);
      if (u >= 1) tiltAnim = null;
    }
    syncZoomLabel();

    const state = store.getState();
    const nightVision = Boolean(state.environment.nightVision);
    const local = jdToLocalCivil(state.jd, state.tzOffset);
    if (dateEl) {
      const showSec = speedSelect && (speedSelect.value === 'realtime' || speedSelect.value === 'sec10');
      const secPart = showSec ? `:${pad2Orrery(local.second)}` : '';
      dateEl.textContent = `${local.year}/${pad2Orrery(local.month)}/${pad2Orrery(local.day)} ${pad2Orrery(local.hour)}:${pad2Orrery(local.minute)}${secPart}`;
    }

    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(240, rect.width || 400);
    const cssH = Math.max(240, rect.height || 340);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = cssW * 0.5;
    const cy = cssH * 0.5;
    const maxPlotR = Math.min(cssW, cssH) * 0.44;
    const isTilted3D = Math.abs(pitchDeg) < 84;

    const sys = getSolarSystemHeliocentric(state.jd);
    const allBodies = [
      { ...sys.earth, id: 'earth', colorHex: '#6cbcff', colorRgb: [108, 188, 255], nameJa: '地球', isEarth: true },
      ...sys.planets,
      ...sys.outerPlanets
    ];

    // Update Follow-Lock center offset in mapped plot coordinates
    const issState = getISSOrbitState(state.jd);
    if (followLocked && selectedId !== 'sun') {
      const targetBody = selectedId === 'iss'
        ? sys.earth
        : (allBodies.find((b) => b.id === selectedId)
          || sys.spacecraft.find((sc) => sc.id === selectedId));
      if (targetBody && !targetBody.escaped) {
        focusOffset = toMappedVec(targetBody.x, targetBody.y, targetBody.z || 0, maxPlotR);
      } else {
        focusOffset = { sx: 0, sy: 0, sz: 0 };
      }
    } else {
      focusOffset = { sx: 0, sy: 0, sz: 0 };
    }

    // Deep space background
    const bg = ctx.createRadialGradient(cx, cy, 8, cx, cy, maxPlotR * 1.6);
    if (nightVision) {
      bg.addColorStop(0, '#240606');
      bg.addColorStop(1, '#080101');
    } else {
      bg.addColorStop(0, '#11204a');
      bg.addColorStop(0.55, '#060c22');
      bg.addColorStop(1, '#020510');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cssW, cssH);

    // Subtle background starfield
    for (let i = 0; i < 42; i++) {
      const sx = ((i * 97 + 23) % Math.max(10, Math.round(cssW)));
      const sy = ((i * 61 + 17) % Math.max(10, Math.round(cssH)));
      const sr = (i % 4 === 0) ? 1.15 : 0.65;
      ctx.fillStyle = nightVision ? 'rgba(255,95,80,0.22)' : 'rgba(220,236,255,0.24)';
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Ecliptic reference rings
    const refAUs = scaleMode === 'inner' ? [0.5, 1.0, 1.5] : [1.0, 10.0, 30.0];
    ctx.font = '9.5px monospace';
    ctx.fillStyle = nightVision ? 'rgba(255,140,128,0.45)' : 'rgba(155,190,240,0.45)';
    for (const au of refAUs) {
      drawRingArc(
        ctx, au, cx, cy, maxPlotR,
        nightVision ? 'rgba(255,90,75,0.12)' : 'rgba(130,175,255,0.12)',
        0.8, true
      );
      const lp = projectPoint(au, 0, 0, cx, cy, maxPlotR);
      if (lp.x > 0 && lp.x < cssW - 28 && lp.y > 0 && lp.y < cssH) {
        ctx.fillText(`${au}AU`, lp.x + 3, lp.y - 3);
      }
    }

    // Draw true 3D Keplerian orbit ellipses (incl. Pluto 17° & Halley eccentric retrograde)
    for (const b of allBodies) {
      if (scaleMode === 'inner' && b.r > 2.2 && !b.isComet) continue;
      if (scaleMode === 'inner' && (b.id === 'jupiter' || b.id === 'saturn' || b.id === 'uranus' || b.id === 'neptune' || b.id === 'pluto')) continue;
      const pts = samplePlanetOrbitPoints(b.el, b.isComet ? 128 : 96, sys.T);
      const isSel = b.id === selectedId;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const p = projectPoint(pts[i].x, pts[i].y, pts[i].z || 0, cx, cy, maxPlotR);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      if (b.isComet) {
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = isSel
          ? (nightVision ? 'rgba(255,130,115,0.85)' : 'rgba(170,242,255,0.82)')
          : (nightVision ? 'rgba(220,76,66,0.32)' : 'rgba(132,226,255,0.28)');
        ctx.lineWidth = isSel ? 1.5 : 0.9;
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.strokeStyle = isSel
          ? (nightVision ? 'rgba(255,120,104,0.82)' : `rgba(${b.colorRgb[0]},${b.colorRgb[1]},${b.colorRgb[2]},0.78)`)
          : (nightVision ? 'rgba(220,76,66,0.24)' : 'rgba(160,198,255,0.22)');
        ctx.lineWidth = isSel ? 1.65 : 0.9;
        ctx.stroke();
      }
    }

    // Sightline ray from Earth to selected planet
    const earthProj = projectPoint(sys.earth.x, sys.earth.y, sys.earth.z, cx, cy, maxPlotR);
    const selBody = allBodies.find((p) => p.id === selectedId);
    if (selBody && selBody.id !== 'earth') {
      const sp = projectPoint(selBody.x, selBody.y, selBody.z, cx, cy, maxPlotR);
      ctx.save();
      ctx.strokeStyle = nightVision ? 'rgba(255,112,98,0.45)' : 'rgba(124,220,255,0.44)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(earthProj.x, earthProj.y);
      ctx.lineTo(sp.x, sp.y);
      ctx.stroke();
      ctx.restore();
    }

    // Build depth-sorted draw list (Sun + planets + Halley)
    const sunProj = projectPoint(0, 0, 0, cx, cy, maxPlotR);
    const drawList = [{ kind: 'sun', id: 'sun', proj: sunProj }];
    for (const b of allBodies) {
      if (scaleMode === 'inner' && (b.id === 'jupiter' || b.id === 'saturn' || b.id === 'uranus' || b.id === 'neptune' || b.id === 'pluto')) continue;
      const proj = projectPoint(b.x, b.y, b.z, cx, cy, maxPlotR);
      const footProj = isTilted3D ? projectPoint(b.x, b.y, 0, cx, cy, maxPlotR) : null;
      drawList.push({ kind: 'planet', id: b.id, body: b, proj, footProj });
    }
    drawList.sort((a, b) => a.proj.depth - b.proj.depth);

    renderedHits = [];

    for (const item of drawList) {
      if (item.kind === 'sun') {
        const sp = item.proj;
        const rBase = 6.2 * clamp(Math.pow(sp.scale, 0.5), 0.7, 2.1);
        const haloR = rBase * 3.8;
        const sunHalo = ctx.createRadialGradient(sp.x, sp.y, rBase * 0.25, sp.x, sp.y, haloR);
        if (nightVision) {
          sunHalo.addColorStop(0, 'rgba(255,115,100,0.96)');
          sunHalo.addColorStop(1, 'rgba(180,22,16,0)');
        } else {
          sunHalo.addColorStop(0, 'rgba(255,248,205,0.98)');
          sunHalo.addColorStop(0.32, 'rgba(255,202,96,0.72)');
          sunHalo.addColorStop(1, 'rgba(255,140,42,0)');
        }
        ctx.fillStyle = sunHalo;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, haloR, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = nightVision ? '#ffb0a4' : '#fff8dc';
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, rBase, 0, Math.PI * 2);
        ctx.fill();
        renderedHits.push({ id: 'sun', x: sp.x, y: sp.y, r: Math.max(16, rBase + 10) });
        continue;
      }

      const b = item.body;
      const p = item.proj;
      const isSel = b.id === selectedId;
      const baseR = b.id === 'jupiter' ? 6.8 : b.id === 'saturn' ? 5.8 : b.isEarth ? 5.2 : b.id === 'uranus' || b.id === 'neptune' ? 4.8 : b.id === 'venus' ? 4.5 : b.id === 'mars' ? 4.0 : b.isComet ? 3.2 : 3.3;
      const dotR = baseR * clamp(Math.pow(p.scale, 0.45), 0.65, 2.25);

      // Ecliptic plane drop-line in 3D mode (highlights Pluto 17° / Halley / Mercury tilts)
      if (isTilted3D && item.footProj && Math.hypot(p.x - item.footProj.x, p.y - item.footProj.y) > 2) {
        ctx.save();
        ctx.strokeStyle = nightVision ? 'rgba(255,100,85,0.28)' : `rgba(${b.colorRgb[0]},${b.colorRgb[1]},${b.colorRgb[2]},0.34)`;
        ctx.setLineDash([2, 2]);
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(item.footProj.x, item.footProj.y);
        ctx.stroke();
        ctx.fillStyle = nightVision ? 'rgba(255,100,85,0.42)' : `rgba(${b.colorRgb[0]},${b.colorRgb[1]},${b.colorRgb[2]},0.45)`;
        ctx.beginPath();
        ctx.arc(item.footProj.x, item.footProj.y, 1.7, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Comet glowing anti-solar tail!
      if (b.isComet) {
        const awayX = p.x - sunProj.x;
        const awayY = p.y - sunProj.y;
        const awayLen = Math.max(1, Math.hypot(awayX, awayY));
        const tailLen = clamp(42 / Math.sqrt(Math.max(0.5, b.r)), 14, 58) * clamp(p.scale, 0.6, 1.8);
        const tx = p.x + (awayX / awayLen) * tailLen;
        const ty = p.y + (awayY / awayLen) * tailLen;
        const tg = ctx.createLinearGradient(p.x, p.y, tx, ty);
        tg.addColorStop(0, nightVision ? 'rgba(255,120,104,0.85)' : 'rgba(176,244,255,0.85)');
        tg.addColorStop(1, 'rgba(130,210,255,0)');
        ctx.save();
        ctx.strokeStyle = tg;
        ctx.lineWidth = Math.max(2.2, dotR * 1.4);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(tx, ty);
        ctx.stroke();
        ctx.restore();
      }

      // Saturn ring back half
      const ringRyRatio = clamp(Math.abs(Math.sin((pitchDeg - 18) * ORRERY_DEG2RAD)), 0.16, 0.72);
      const ringRx = dotR * 2.15;
      const ringRy = ringRx * ringRyRatio;
      const ringAngle = -0.32;
      if (b.hasRings) {
        drawSaturnRingHalf(ctx, p.x, p.y, ringRx, ringRy, ringAngle, false, nightVision, 0.75);
      }

      // Show orbiting moons around Earth, Mars, Jupiter, Saturn when zoomed or follow-locked!
      const showMoons = (followLocked && isSel) || zoom3d >= 2.6;
      const planetMoons = showMoons ? getPlanetMoons(b.id, state.jd) : [];
      if (planetMoons.length) {
        const tiltRad = (b.id === 'saturn' ? 26.7 : 0) * ORRERY_DEG2RAD;
        for (const m of planetMoons) {
          const mRpx = dotR * (1.2 + m.rAU * 11.5);
          const aRad = m.angleDeg * ORRERY_DEG2RAD;
          // Draw moon orbit ring
          ctx.save();
          ctx.translate(p.x, p.y);
          if (b.id === 'saturn') ctx.rotate(ringAngle);
          const yScale = isTilted3D ? clamp(Math.abs(Math.sin((pitchDeg - (b.id === 'saturn' ? 18 : 0)) * ORRERY_DEG2RAD)), 0.22, 0.95) : 1.0;
          ctx.strokeStyle = nightVision ? 'rgba(255,110,96,0.25)' : 'rgba(180,218,255,0.24)';
          ctx.lineWidth = 0.75;
          ctx.beginPath();
          ctx.ellipse(0, 0, mRpx, mRpx * yScale, 0, 0, Math.PI * 2);
          ctx.stroke();

          const mx = Math.cos(aRad + tiltRad * 0.2) * mRpx;
          const my = -Math.sin(aRad + tiltRad * 0.2) * mRpx * yScale;
          ctx.fillStyle = nightVision ? '#ffb8ae' : m.color;
          ctx.beginPath();
          ctx.arc(mx, my, 2.3, 0, Math.PI * 2);
          ctx.fill();
          if (followLocked && isSel || zoom3d >= 4.2) {
            ctx.font = '9px "Hiragino Sans", sans-serif';
            ctx.fillStyle = nightVision ? '#ffb0a4' : 'rgba(225,240,255,0.88)';
            ctx.textAlign = 'left';
            ctx.fillText(m.nameJa, mx + 4, my + 3);
          }
          ctx.restore();
        }
      }

      // Selection ring
      if (isSel) {
        ctx.strokeStyle = nightVision ? '#ff8a7c' : '#7cdfff';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(p.x, p.y, dotR + 5, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Sun-lit 3D sphere shading
      const toSunX = sunProj.x - p.x;
      const toSunY = sunProj.y - p.y;
      const sunDist = Math.max(1, Math.hypot(toSunX, toSunY));
      const litX = p.x + (toSunX / sunDist) * dotR * 0.42;
      const litY = p.y + (toSunY / sunDist) * dotR * 0.42;
      const sphereGrad = ctx.createRadialGradient(litX, litY, dotR * 0.1, p.x, p.y, dotR);
      if (nightVision) {
        sphereGrad.addColorStop(0, '#ffc0b6');
        sphereGrad.addColorStop(0.6, '#d4463c');
        sphereGrad.addColorStop(1, '#3b0a08');
      } else {
        sphereGrad.addColorStop(0, '#ffffff');
        sphereGrad.addColorStop(0.32, b.colorHex);
        sphereGrad.addColorStop(1, `rgb(${Math.round(b.colorRgb[0] * 0.32)},${Math.round(b.colorRgb[1] * 0.34)},${Math.round(b.colorRgb[2] * 0.42)})`);
      }
      ctx.fillStyle = sphereGrad;
      ctx.beginPath();
      ctx.arc(p.x, p.y, dotR, 0, Math.PI * 2);
      ctx.fill();

      // Saturn ring front half
      if (b.hasRings) {
        drawSaturnRingHalf(ctx, p.x, p.y, ringRx, ringRy, ringAngle, true, nightVision, 0.88);
      }

      // Earth's orbiting Moon
      if (b.isEarth) {
        const mrAU = scaleMode === 'inner' ? 0.11 : scaleMode === 'true' ? 0.85 : 0.22;
        const mRad = sys.moon.eclLon * ORRERY_DEG2RAD;
        const mPos = projectPoint(b.x + Math.cos(mRad) * mrAU, b.y + Math.sin(mRad) * mrAU, b.z, cx, cy, maxPlotR);
        ctx.strokeStyle = nightVision ? 'rgba(255,110,95,0.28)' : 'rgba(210,230,255,0.28)';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        for (let k = 0; k <= 24; k++) {
          const ka = (k / 24) * Math.PI * 2;
          const kp = projectPoint(b.x + Math.cos(ka) * mrAU, b.y + Math.sin(ka) * mrAU, b.z, cx, cy, maxPlotR);
          if (k === 0) ctx.moveTo(kp.x, kp.y);
          else ctx.lineTo(kp.x, kp.y);
        }
        ctx.stroke();
        ctx.fillStyle = nightVision ? '#ffb8ae' : '#f4f7ff';
        ctx.beginPath();
        ctx.arc(mPos.x, mPos.y, Math.max(2.0, 2.2 * clamp(p.scale, 0.7, 1.5)), 0, Math.PI * 2);
        ctx.fill();
        if (showMoons) {
          ctx.font = '9px "Hiragino Sans", sans-serif';
          ctx.fillStyle = nightVision ? '#ffb0a4' : 'rgba(235,245,255,0.88)';
          ctx.fillText('月', mPos.x + 4, mPos.y + 3);
        }

        // International Space Station (ISS) tilted 51.64° LEO ring inside Moon's orbit
        const issR = mrAU * (scaleMode === 'inner' ? 0.52 : scaleMode === 'true' ? 0.48 : 0.50);
        const incRad = issState.incDeg * ORRERY_DEG2RAD;
        const raanRad = issState.raanDeg * ORRERY_DEG2RAD;
        const issPt = (phaseDeg) => {
          const pr = phaseDeg * ORRERY_DEG2RAD;
          const x0 = Math.cos(pr) * issR;
          const y0 = Math.sin(pr) * issR * Math.cos(incRad);
          const z0 = Math.sin(pr) * issR * Math.sin(incRad);
          const cR = Math.cos(raanRad);
          const sR = Math.sin(raanRad);
          return projectPoint(b.x + x0 * cR - y0 * sR, b.y + x0 * sR + y0 * cR, b.z + z0, cx, cy, maxPlotR);
        };
        const isIssSel = selectedId === 'iss';
        ctx.save();
        ctx.strokeStyle = isIssSel
          ? (nightVision ? 'rgba(255,130,115,0.78)' : 'rgba(158,232,255,0.78)')
          : (nightVision ? 'rgba(255,112,96,0.34)' : 'rgba(158,232,255,0.38)');
        ctx.lineWidth = isIssSel ? 1.25 : 0.85;
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        for (let k = 0; k <= 36; k++) {
          const kp = issPt((k / 36) * 360);
          if (k === 0) ctx.moveTo(kp.x, kp.y);
          else ctx.lineTo(kp.x, kp.y);
        }
        ctx.stroke();
        ctx.restore();

        const issPos = issPt(issState.phaseDeg);
        const issNext = issPt(issState.phaseDeg + 5);
        const issAngle = Math.atan2(issNext.y - issPos.y, issNext.x - issPos.x);
        if (isIssSel) {
          ctx.save();
          ctx.strokeStyle = nightVision ? '#ff8a7c' : '#9ee8ff';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(issPos.x, issPos.y, 9.5, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
        // Crisp miniature H-shaped solar-panel silhouette
        ctx.save();
        ctx.translate(issPos.x, issPos.y);
        ctx.rotate(issAngle);
        const wingCol = nightVision ? '#ff9c90' : '#ffd882';
        ctx.fillStyle = wingCol;
        ctx.fillRect(-5.2, -4.6, 2.1, 3.6);
        ctx.fillRect(-5.2, 1.0, 2.1, 3.6);
        ctx.fillRect(3.1, -4.6, 2.1, 3.6);
        ctx.fillRect(3.1, 1.0, 2.1, 3.6);
        ctx.strokeStyle = nightVision ? '#ffc4ba' : '#ffffff';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(-5.8, 0);
        ctx.lineTo(5.8, 0);
        ctx.stroke();
        ctx.fillStyle = nightVision ? '#ffe0da' : '#e8f6ff';
        ctx.fillRect(-1.4, -1.6, 2.8, 3.2);
        ctx.restore();

        if (zoom3d >= 2.0 || isIssSel || followLocked) {
          ctx.font = isIssSel ? '700 10px "Hiragino Sans", sans-serif' : '600 9px "Hiragino Sans", sans-serif';
          ctx.fillStyle = nightVision ? '#ffb8ae' : '#9ee8ff';
          ctx.textAlign = 'left';
          ctx.fillText('🛰 ISS', issPos.x + 8, issPos.y - 6);
        }
        renderedHits.push({ id: 'iss', x: issPos.x, y: issPos.y, r: 16 });
      }

      ctx.font = isSel ? '700 11px "Hiragino Sans", sans-serif' : '600 10px "Hiragino Sans", sans-serif';
      ctx.fillStyle = nightVision ? '#ffb0a4' : (isSel ? '#ffffff' : 'rgba(220,236,255,0.88)');
      ctx.textAlign = 'left';
      ctx.fillText(b.nameJa, p.x + dotR + 6, p.y + 4);
      renderedHits.push({ id: b.id, x: p.x, y: p.y, r: Math.max(16, dotR + 8) });
    }

    // Plot 4 deep-space spacecraft probes (Voyager 1/2, New Horizons, Hayabusa2)
    for (const sc of sys.spacecraft) {
      let sxAU = sc.x, syAU = sc.y, szAU = sc.z;
      if (sc.escaped) {
        // Clamp escaped interstellar probes onto an outer showcase rim so their real 3D vector is visible
        const rimAU = scaleMode === 'inner' ? 1.72 : 43.0;
        const k = rimAU / Math.max(1e-6, sc.r);
        sxAU *= k; syAU *= k; szAU *= k;
      } else if (scaleMode === 'true') {
        // Hayabusa2 is very close to 1AU in 45AU true mode — still plot clearly
      }
      const sp = projectPoint(sxAU, syAU, szAU, cx, cy, maxPlotR);
      if (sp.x < -30 || sp.x > cssW + 30 || sp.y < -30 || sp.y > cssH + 30) continue;

      if (sc.escaped) {
        ctx.save();
        ctx.strokeStyle = nightVision ? 'rgba(255,112,96,0.22)' : 'rgba(99,255,212,0.22)';
        ctx.setLineDash([2, 4]);
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(sunProj.x, sunProj.y);
        ctx.lineTo(sp.x, sp.y);
        ctx.stroke();
        ctx.restore();
      }

      const isSel = sc.id === selectedId;
      const dSize = isSel ? 5.5 : 4.2;
      ctx.save();
      ctx.translate(sp.x, sp.y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = nightVision ? '#ff9c90' : sc.colorHex;
      ctx.strokeStyle = isSel ? '#ffffff' : 'rgba(6,16,36,0.85)';
      ctx.lineWidth = isSel ? 1.6 : 0.9;
      ctx.fillRect(-dSize * 0.5, -dSize * 0.5, dSize, dSize);
      ctx.strokeRect(-dSize * 0.5, -dSize * 0.5, dSize, dSize);
      ctx.restore();

      ctx.font = isSel ? '700 10px "Hiragino Sans", sans-serif' : '600 9.5px "Hiragino Sans", sans-serif';
      ctx.fillStyle = nightVision ? '#ffaaa0' : sc.colorHex;
      ctx.textAlign = 'left';
      const label = sc.escaped ? `${sc.nameJa} (${Math.round(sc.r)}AU)` : sc.nameJa;
      ctx.fillText(label, sp.x + 7, sp.y + 3);
      renderedHits.push({ id: sc.id, x: sp.x, y: sp.y, r: 16 });
    }

    // Subtle gesture hint
    ctx.font = '10px "Hiragino Sans", sans-serif';
    ctx.fillStyle = nightVision ? 'rgba(255,148,136,0.6)' : 'rgba(182,210,248,0.62)';
    ctx.textAlign = 'left';
    ctx.fillText(
      viewDim === '3d'
        ? 'ドラッグで3D回転 · ピンチ／＋－で最大20倍拡大'
        : 'ドラッグで移動 · ピンチ／＋－で最大20倍拡大',
      12, cssH - 10
    );

    // Update info telemetry strip
    if (infoEl) {
      const selSC = sys.spacecraft.find((s) => s.id === selectedId);
      if (selectedId === 'sun') {
        infoEl.textContent = `☀ 太陽 · 地球との距離 ${sys.earth.r.toFixed(3)} AU`;
      } else if (selectedId === 'earth') {
        infoEl.textContent = `🌍 地球 · 太陽から ${sys.earth.r.toFixed(3)} AU / 月齢 ${sys.moon.moonAge.toFixed(1)}日`;
      } else if (selectedId === 'iss') {
        const latStr = `${Math.abs(issState.lat).toFixed(1)}°${issState.lat >= 0 ? 'N' : 'S'}`;
        const lonStr = `${Math.abs(issState.lon).toFixed(1)}°${issState.lon >= 0 ? 'E' : 'W'}`;
        infoEl.textContent = `🛰 ISS（国際宇宙ステーション） · 高度 408km / 7.66km/s / 92.7分周期 · 直下 ${latStr} ${lonStr}`;
      } else if (selSC) {
        infoEl.textContent = `◈ ${selSC.nameJa} · 太陽から ${selSC.r.toFixed(1)} AU（光で約${selSC.lightHours.toFixed(1)}時間）— ${selSC.note}`;
      } else if (selBody) {
        infoEl.textContent = `${selBody.symbol} ${selBody.nameJa} · 地球から ${selBody.distEarthAU.toFixed(2)} AU / 太陽から ${selBody.r.toFixed(2)} AU / 離角 ${Math.round(selBody.elongDeg)}°`;
      }
    }
    syncActionButtons();
  }

  function loop(nowMs) {
    if (!isOpen()) {
      rafId = null;
      return;
    }
    const dtSec = lastFrameMs ? clamp((nowMs - lastFrameMs) / 1000, 0, 0.25) : 0;
    lastFrameMs = nowMs;

    if (playing && dtSec > 0) {
      const speedKey = speedSelect ? speedSelect.value : 'month';
      const preset = SPEED_PRESETS[speedKey] || SPEED_PRESETS.month;
      const dps = preset.daysPerSec;
      store.setJD(store.getState().jd + direction * dps * dtSec, 'orrery-tick');
    }
    renderOrrery(nowMs);
    rafId = requestAnimationFrame(loop);
  }

  function updatePlayButtons() {
    if (playBtn) {
      playBtn.textContent = playing ? '⏸ 一時停止' : '▶ 再生';
      playBtn.classList.toggle('active', playing);
    }
    if (revBtn) revBtn.classList.toggle('active', playing && direction < 0);
    if (fwdBtn) fwdBtn.classList.toggle('active', playing && direction > 0);
  }

  function open(initialPlanetId) {
    if (!modal) return;
    if (initialPlanetId) selectedId = initialPlanetId;
    modal.classList.remove('hidden');
    lastFrameMs = 0;
    syncActionButtons();
    renderOrrery(performance.now());
    if (!rafId) rafId = requestAnimationFrame(loop);
  }

  function close() {
    playing = false;
    tiltAnim = null;
    updatePlayButtons();
    if (modal) modal.classList.add('hidden');
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  if (closeBtn) closeBtn.addEventListener('click', close);
  if (modal) {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) close();
    });
  }

  if (followBtn) {
    followBtn.addEventListener('click', () => {
      followLocked = !followLocked;
      panX = 0;
      panY = 0;
      if (followLocked && selectedId !== 'sun' && zoom3d < 2.6) {
        zoom3d = 4.6;
        syncZoomLabel();
      }
      syncActionButtons();
      renderOrrery(performance.now());
    });
  }

  if (visitBtn) {
    visitBtn.addEventListener('click', () => {
      if (!VISITABLE_WORLDS.has(selectedId)) return;
      store.setLayer('planets', true);
      store.setViewPlanet(selectedId);
      const m = VIEW_PLANET_META[selectedId];
      close();
      if (selectedId === 'earth') {
        if (renderer && renderer.flyTo) renderer.flyTo(180, 35, 78, 700);
        if (showToast) showToast('🌍 地球の観測地へ戻りました');
      } else if (selectedId === 'iss') {
        store.setLayer('horizon', true);
        if (renderer && renderer.flyTo) renderer.flyTo(180, 10, 78, 750);
        if (showToast) showToast('🛰 国際宇宙ステーション（高度408km）の窓から宇宙を眺めています（再生すると地球を周回します）', 4500);
      } else {
        if (catalog && renderer && renderer.flyTo) {
          const eh = resolveTargetHorizontal({ type: 'planet', id: 'earth' }, store.getState(), catalog);
          if (eh) renderer.flyTo(eh.az, clamp(eh.alt, 10, 80), 62, 850);
          store.setSelection({ type: 'planet', id: 'earth' });
        }
        if (showToast) showToast(`🚀 ${m ? m.nameJa : ''}の空へワープしました！青く輝く「地球」を探してみてください`, 4200);
      }
    });
  }

  for (const btn of dimBtns) {
    btn.addEventListener('click', () => {
      const next = btn.dataset.orreryDim === '3d' ? '3d' : '2d';
      if (next === viewDim) return;
      viewDim = next;
      for (const b of dimBtns) b.classList.toggle('active', b === btn);
      startTiltTransition(next);
    });
  }

  for (const btn of scaleBtns) {
    btn.addEventListener('click', () => {
      scaleMode = btn.dataset.orreryScale || 'compressed';
      panX = 0;
      panY = 0;
      for (const b of scaleBtns) b.classList.toggle('active', b === btn);
      renderOrrery(performance.now());
    });
  }

  if (zoomInBtn) {
    zoomInBtn.addEventListener('click', () => {
      tiltAnim = null;
      zoom3d = clamp(zoom3d * 1.42, MIN_ZOOM, MAX_ZOOM);
      syncZoomLabel();
      renderOrrery(performance.now());
    });
  }
  if (zoomOutBtn) {
    zoomOutBtn.addEventListener('click', () => {
      tiltAnim = null;
      zoom3d = clamp(zoom3d / 1.42, MIN_ZOOM, MAX_ZOOM);
      syncZoomLabel();
      renderOrrery(performance.now());
    });
  }
  if (zoomResetBtn) {
    zoomResetBtn.addEventListener('click', () => {
      tiltAnim = null;
      followLocked = false;
      zoom3d = viewDim === '3d' ? 1.06 : 1.0;
      panX = 0;
      panY = 0;
      if (viewDim === '3d') {
        yawDeg = 32;
        pitchDeg = 28;
        savedYaw3d = 32;
        savedPitch3d = 28;
      }
      syncZoomLabel();
      syncActionButtons();
      renderOrrery(performance.now());
    });
  }

  const oPointers = new Map();
  let oDragStart = null;
  let oDidDrag = false;
  let oLastPinch = null;

  if (canvas) {
    canvas.addEventListener('pointerdown', (e) => {
      tiltAnim = null;
      canvas.setPointerCapture(e.pointerId);
      oPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (oPointers.size === 1) {
        oDragStart = { x: e.clientX, y: e.clientY };
        oDidDrag = false;
        if (viewDim === '3d') canvas.classList.add('dragging');
      } else if (oPointers.size === 2) {
        const pts = Array.from(oPointers.values());
        oLastPinch = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        oDidDrag = true;
      }
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!oPointers.has(e.pointerId)) return;
      const prev = oPointers.get(e.pointerId);
      const cur = { x: e.clientX, y: e.clientY };
      oPointers.set(e.pointerId, cur);

      if (oPointers.size === 1) {
        const dx = cur.x - prev.x;
        const dy = cur.y - prev.y;
        if (oDragStart && Math.hypot(cur.x - oDragStart.x, cur.y - oDragStart.y) > 6) {
          oDidDrag = true;
        }
        if (oDidDrag) {
          if (viewDim === '3d') {
            yawDeg += dx * 0.45;
            pitchDeg = clamp(pitchDeg + dy * 0.42, -85, 85);
            savedYaw3d = yawDeg;
            savedPitch3d = pitchDeg;
          } else {
            const maxPan = 260 * Math.max(1, zoom3d);
            panX = clamp(panX + dx, -maxPan, maxPan);
            panY = clamp(panY + dy, -maxPan, maxPan);
          }
        }
      } else if (oPointers.size === 2) {
        const pts = Array.from(oPointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (oLastPinch && dist > 10) {
          zoom3d = clamp(zoom3d * (dist / oLastPinch), MIN_ZOOM, MAX_ZOOM);
          syncZoomLabel();
        }
        oLastPinch = dist;
      }
    });

    const endPtr = (e) => {
      if (!oPointers.has(e.pointerId)) return;
      oPointers.delete(e.pointerId);
      if (oPointers.size < 2) oLastPinch = null;
      if (oPointers.size === 0) {
        canvas.classList.remove('dragging');
        if (!oDidDrag) {
          const r = canvas.getBoundingClientRect();
          const px = e.clientX - r.left;
          const py = e.clientY - r.top;
          let best = null;
          let bestD = Infinity;
          for (const h of renderedHits) {
            const d = Math.hypot(px - h.x, py - h.y);
            if (d <= h.r && d < bestD) {
              bestD = d;
              best = h;
            }
          }
          if (best) {
            selectedId = best.id;
            if (followLocked) {
              panX = 0;
              panY = 0;
            }
            syncActionButtons();
          }
        }
        oDragStart = null;
        oDidDrag = false;
      }
    };

    canvas.addEventListener('pointerup', endPtr);
    canvas.addEventListener('pointercancel', endPtr);
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      tiltAnim = null;
      zoom3d = clamp(zoom3d * (e.deltaY > 0 ? 0.86 : 1.16), MIN_ZOOM, MAX_ZOOM);
      syncZoomLabel();
    }, { passive: false });
  }

  if (playBtn) playBtn.addEventListener('click', () => { playing = !playing; updatePlayButtons(); });
  if (revBtn) revBtn.addEventListener('click', () => { direction = -1; playing = true; updatePlayButtons(); });
  if (fwdBtn) fwdBtn.addEventListener('click', () => { direction = 1; playing = true; updatePlayButtons(); });

  if (nowBtn) {
    nowBtn.addEventListener('click', () => {
      playing = false; updatePlayButtons();
      store.setJD(Date.now() / 86400000 + 2440587.5);
      renderOrrery(performance.now());
    });
  }
  if (conjBtn) {
    conjBtn.addEventListener('click', () => {
      playing = false; updatePlayButtons();
      selectedId = 'jupiter';
      store.setJD(localCivilToJD({ year: 2020, month: 12, day: 21, hour: 17, minute: 45, second: 0 }, 540));
      if (showToast) showToast('2020/12/21 木星・土星が一直線に重なった配置へ移動しました');
      renderOrrery(performance.now());
    });
  }
  if (paradeBtn) {
    paradeBtn.addEventListener('click', () => {
      playing = false; updatePlayButtons();
      selectedId = 'venus';
      store.setJD(localCivilToJD({ year: 2040, month: 9, day: 8, hour: 18, minute: 35, second: 0 }, 540));
      if (showToast) showToast('2040/9/8 5大惑星が同じ方角に集まった配置へ移動しました');
      renderOrrery(performance.now());
    });
  }
  if (halleyBtn) {
    halleyBtn.addEventListener('click', () => {
      playing = false; updatePlayButtons();
      selectedId = 'halley';
      followLocked = false;
      scaleMode = 'inner';
      for (const b of scaleBtns) b.classList.toggle('active', b.dataset.orreryScale === 'inner');
      panX = 0; panY = 0;
      store.setJD(localCivilToJD({ year: 2061, month: 7, day: 28, hour: 21, minute: 0, second: 0 }, 540));
      if (showToast) showToast('2061/7/28 次回ハレー彗星が太陽に最接近（近日点）する瞬間へ移動しました');
      renderOrrery(performance.now());
    });
  }

  if (issBtn) {
    issBtn.addEventListener('click', () => {
      tiltAnim = null;
      selectedId = 'iss';
      scaleMode = 'inner';
      for (const b of scaleBtns) b.classList.toggle('active', b.dataset.orreryScale === 'inner');
      followLocked = true;
      zoom3d = 6.5;
      panX = 0;
      panY = 0;
      if (speedSelect) {
        const fastForISS = new Set(['day', 'month', 'year', 'century1', 'century5']);
        if (fastForISS.has(speedSelect.value)) speedSelect.value = 'min1';
      }
      syncZoomLabel();
      syncActionButtons();
      if (showToast) showToast('🛰 地球を92.7分で周回する国際宇宙ステーション (ISS) にズームしました');
      renderOrrery(performance.now());
    });
  }

  return { open, close, isOpen };
}
