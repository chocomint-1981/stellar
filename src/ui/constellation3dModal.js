/**
 * Interactive 3D Constellation Depth Warp modal.
 * Shows how a constellation's stars actually sit at wildly different distances
 * in light-years while matching the exact Earth-based view at yaw=0°, pitch=0°.
 */

import { clamp, eqToVec } from '../astro/coords.js';

const CON3D_DEG2RAD = Math.PI / 180;
const CON3D_CAM_DIST = 2.35;
const CON3D_FLOOR_Y = -0.68;

function con3dNormalizeVec(x, y, z) {
  const len = Math.hypot(x, y, z) || 1;
  return { x: x / len, y: y / len, z: z / len };
}

function con3dCross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x
  };
}

function con3dBuildModel(con, catalog) {
  const memberList = catalog.starsByConstellation.get(con.id) || [];
  const starMap = new Map();
  for (const s of memberList) {
    starMap.set(s.id, s);
  }
  const linePairs = [];
  for (const [aStar, bStar] of (con.resolvedLines || [])) {
    if (aStar) starMap.set(aStar.id, aStar);
    if (bStar) starMap.set(bStar.id, bStar);
    if (aStar && bStar) linePairs.push([aStar.id, bStar.id]);
  }
  const stars = Array.from(starMap.values());
  if (!stars.length) return { nodes: [], edges: [], minDist: 0, maxDist: 0 };

  const fVec = eqToVec(con.ra, con.dec);
  const dirF = con3dNormalizeVec(fVec.x, fVec.y, fVec.z);
  const northRef = Math.abs(dirF.z) > 0.96 ? { x: 0, y: 1, z: 0 } : { x: 0, y: 0, z: 1 };
  // East/right tangent aligned cleanly with celestial north up (matching sky chart)
  const rawR = con3dCross(northRef, dirF);
  const dirR = con3dNormalizeVec(rawR.x, rawR.y, rawR.z);
  const rawU = con3dCross(dirF, dirR);
  const dirU = con3dNormalizeVec(rawU.x, rawU.y, rawU.z);

  let maxAng = 0.01;
  let minD = Infinity;
  let maxD = 0;
  const projected = stars.map((s) => {
    const v = eqToVec(s.ra, s.dec);
    const vf = Math.max(0.15, v.x * dirF.x + v.y * dirF.y + v.z * dirF.z);
    const dx = (v.x * dirR.x + v.y * dirR.y + v.z * dirR.z) / vf;
    const dy = (v.x * dirU.x + v.y * dirU.y + v.z * dirU.z) / vf;
    maxAng = Math.max(maxAng, Math.hypot(dx, dy));
    const distLy = Math.max(1, Number(s.distLy) || 100);
    minD = Math.min(minD, distLy);
    maxD = Math.max(maxD, distLy);
    return { star: s, dx, dy, distLy };
  });

  const angScale = 0.62 / maxAng;
  const minP = Math.pow(minD, 0.65);
  const maxP = Math.pow(maxD, 0.65);
  const spanP = Math.max(1e-4, maxP - minP);

  const nodes = projected.map((item) => {
    // Mild power compression keeps relative light-year ordering crystal clear in 3D space
    const t = (Math.pow(item.distLy, 0.65) - minP) / spanP;
    const depthZ = spanP < 0.05 ? 0 : (t * 2 - 1) * 0.72;
    const perspK = (CON3D_CAM_DIST + depthZ) / CON3D_CAM_DIST;
    return {
      id: item.star.id,
      star: item.star,
      distLy: item.distLy,
      depthZ,
      // Exact perspective matching Earth-based sky shape at yaw=0°, pitch=0°
      x: item.dx * angScale * perspK,
      y: item.dy * angScale * perspK,
      z: depthZ
    };
  });

  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const edges = [];
  for (const [idA, idB] of linePairs) {
    const a = nodeById.get(idA);
    const b = nodeById.get(idB);
    if (a && b) edges.push([a, b]);
  }

  return { nodes, edges, minDist: minD, maxDist: maxD };
}

export function initConstellation3dModal(store, catalog, showToast) {
  const modal = document.getElementById('con3d-modal');
  const closeBtn = document.getElementById('close-con3d-btn');
  const selectEl = document.getElementById('con3d-select');
  const canvas = document.getElementById('con3d-canvas');
  const infoEl = document.getElementById('con3d-info');
  const earthBtn = document.getElementById('con3d-earth-btn');
  const sideBtn = document.getElementById('con3d-side-btn');
  const spinBtn = document.getElementById('con3d-spin-btn');
  const chipBtns = modal ? modal.querySelectorAll('[data-con3d-id]') : [];

  let currentConId = 'Ori';
  let currentModel = { nodes: [], edges: [], minDist: 0, maxDist: 0 };
  let selectedStarId = null;

  let yawDeg = 0;
  let pitchDeg = 0;
  let zoom = 1.0;
  let autoSpin = false;
  let viewAnim = null;
  let rafId = null;
  let lastFrameMs = 0;
  let renderedHits = [];

  // Populate all 88 constellations in dropdown
  if (selectEl && catalog && catalog.constellations) {
    const sorted = catalog.constellations.slice().sort((a, b) => a.nameJa.localeCompare(b.nameJa, 'ja'));
    selectEl.innerHTML = '';
    for (const c of sorted) {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = `${c.nameJa}（${c.nameEn}）`;
      selectEl.appendChild(opt);
    }
  }

  function isOpen() {
    return Boolean(modal && !modal.classList.contains('hidden'));
  }

  function syncChipActive() {
    for (const btn of chipBtns) {
      btn.classList.toggle('active', btn.dataset.con3dId === currentConId);
    }
    if (selectEl && selectEl.value !== currentConId) {
      selectEl.value = currentConId;
    }
  }

  function syncSpinButton() {
    if (!spinBtn) return;
    spinBtn.classList.toggle('active', autoSpin);
    spinBtn.textContent = autoSpin ? '⏸ 自動回転中' : '▶ 自動回転';
  }

  function updateInfoStrip() {
    if (!infoEl) return;
    const con = catalog.constellationById.get(currentConId);
    if (!con) return;
    if (selectedStarId) {
      const node = currentModel.nodes.find((n) => n.id === selectedStarId);
      if (node) {
        const s = node.star;
        const name = s.nameJa || s.nameEn || s.bayer || s.id;
        infoEl.textContent = `✦ ${name} · 距離 約${Math.round(node.distLy).toLocaleString()}光年 · ${s.mag.toFixed(1)}等（${s.spectralType || s.spec || '-'}型）`;
        return;
      }
    }
    const minTxt = Math.round(currentModel.minDist).toLocaleString();
    const maxTxt = Math.round(currentModel.maxDist).toLocaleString();
    infoEl.textContent = `${con.nameJa} · 距離差 ${minTxt}〜${maxTxt}光年（ドラッグで横から見られます）`;
  }

  function loadConstellation(conId, animateSide = false) {
    const con = catalog.constellationById.get(conId) || catalog.constellationById.get('Ori') || catalog.constellations[0];
    if (!con) return;
    currentConId = con.id;
    selectedStarId = null;
    currentModel = con3dBuildModel(con, catalog);
    syncChipActive();
    updateInfoStrip();
    if (animateSide) {
      yawDeg = 0;
      pitchDeg = 0;
      zoom = 1.0;
      startViewAnim(68, 12, 1.0, 950);
    }
  }

  function startViewAnim(toYaw, toPitch, toZoom, durMs = 680) {
    viewAnim = {
      startMs: performance.now(),
      durMs,
      fromYaw: yawDeg,
      toYaw,
      fromPitch: pitchDeg,
      toPitch,
      fromZoom: zoom,
      toZoom
    };
  }

  function projectPoint(wx, wy, wz, cx, cy, baseScale) {
    const yr = yawDeg * CON3D_DEG2RAD;
    const pr = pitchDeg * CON3D_DEG2RAD;
    const cyaw = Math.cos(yr), syaw = Math.sin(yr);
    const cp = Math.cos(pr), sp = Math.sin(pr);

    // Rotate around Y (yaw) so side view separates near vs far light-year depths
    const rx = wx * cyaw - wz * syaw;
    const rz1 = wx * syaw + wz * cyaw;
    // Rotate around X (pitch)
    const ry = wy * cp - rz1 * sp;
    const rz = wy * sp + rz1 * cp;

    const k = (CON3D_CAM_DIST * zoom) / Math.max(0.55, CON3D_CAM_DIST + rz);
    return {
      x: cx + rx * baseScale * k,
      y: cy - ry * baseScale * k,
      rz,
      scale: k
    };
  }

  function renderFrame(nowMs = performance.now()) {
    if (!canvas || !isOpen()) return;

    const dtSec = lastFrameMs ? clamp((nowMs - lastFrameMs) / 1000, 0, 0.25) : 0;
    lastFrameMs = nowMs;

    if (viewAnim) {
      const u = clamp((nowMs - viewAnim.startMs) / viewAnim.durMs, 0, 1);
      const ease = 1 - Math.pow(1 - u, 3);
      yawDeg = viewAnim.fromYaw + (viewAnim.toYaw - viewAnim.fromYaw) * ease;
      pitchDeg = viewAnim.fromPitch + (viewAnim.toPitch - viewAnim.fromPitch) * ease;
      zoom = viewAnim.fromZoom + (viewAnim.toZoom - viewAnim.fromZoom) * ease;
      if (u >= 1) viewAnim = null;
    } else if (autoSpin && dtSec > 0) {
      yawDeg = ((yawDeg + 20 * dtSec + 180) % 360) - 180;
    }

    const nightVision = Boolean(store.getState().environment.nightVision);
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(240, rect.width || 400);
    const cssH = Math.max(220, rect.height || 340);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = cssW * 0.5;
    const cy = cssH * 0.5;
    const baseScale = Math.min(cssW, cssH) * 0.50;
    const tiltAmt = Math.hypot(yawDeg, pitchDeg);

    // Deep space background
    const bg = ctx.createRadialGradient(cx, cy, 8, cx, cy, baseScale * 1.65);
    if (nightVision) {
      bg.addColorStop(0, '#240606');
      bg.addColorStop(1, '#080101');
    } else {
      bg.addColorStop(0, '#122048');
      bg.addColorStop(0.6, '#050b1f');
      bg.addColorStop(1, '#02040d');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cssW, cssH);

    // Subtle static starfield backdrop
    for (let i = 0; i < 44; i++) {
      const sx = (i * 89 + 19) % Math.max(10, Math.round(cssW));
      const sy = (i * 53 + 29) % Math.max(10, Math.round(cssH));
      const sr = i % 5 === 0 ? 1.15 : 0.65;
      ctx.fillStyle = nightVision ? 'rgba(255,96,82,0.2)' : 'rgba(220,236,255,0.22)';
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3D depth reference floor grid (visible smoothly as user rotates away from Earth view)
    const gridAlpha = clamp((tiltAmt - 3) / 18, 0, 1);
    if (gridAlpha > 0.02) {
      ctx.save();
      ctx.strokeStyle = nightVision
        ? `rgba(255,96,80,${(0.18 * gridAlpha).toFixed(3)})`
        : `rgba(130,185,255,${(0.18 * gridAlpha).toFixed(3)})`;
      ctx.lineWidth = 0.85;
      for (const zLine of [-0.72, -0.36, 0, 0.36, 0.72]) {
        const p1 = projectPoint(-0.78, CON3D_FLOOR_Y, zLine, cx, cy, baseScale);
        const p2 = projectPoint(0.78, CON3D_FLOOR_Y, zLine, cx, cy, baseScale);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      }
      for (const xLine of [-0.72, -0.36, 0, 0.36, 0.72]) {
        const p1 = projectPoint(xLine, CON3D_FLOOR_Y, -0.78, cx, cy, baseScale);
        const p2 = projectPoint(xLine, CON3D_FLOOR_Y, 0.78, cx, cy, baseScale);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      }

      // Near (Earth) -> Far depth axis labels
      const pNear = projectPoint(0, CON3D_FLOOR_Y, -0.86, cx, cy, baseScale);
      const pFar = projectPoint(0, CON3D_FLOOR_Y, 0.86, cx, cy, baseScale);
      ctx.font = '600 10px "Hiragino Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = nightVision
        ? `rgba(255,156,144,${(0.82 * gridAlpha).toFixed(3)})`
        : `rgba(154,232,255,${(0.88 * gridAlpha).toFixed(3)})`;
      ctx.fillText(`🌍 地球側 (${Math.round(currentModel.minDist)}光年〜)`, pNear.x, pNear.y + 12);
      ctx.fillStyle = nightVision
        ? `rgba(255,132,120,${(0.72 * gridAlpha).toFixed(3)})`
        : `rgba(210,192,255,${(0.78 * gridAlpha).toFixed(3)})`;
      ctx.fillText(`遠方 (${Math.round(currentModel.maxDist)}光年)`, pFar.x, pFar.y + 12);
      ctx.restore();
    }

    // Project nodes
    const projNodes = currentModel.nodes.map((n) => {
      const p = projectPoint(n.x, n.y, n.z, cx, cy, baseScale);
      const fp = gridAlpha > 0.05 ? projectPoint(n.x, CON3D_FLOOR_Y, n.z, cx, cy, baseScale) : null;
      return { node: n, p, fp };
    });
    const projById = new Map(projNodes.map((pn) => [pn.node.id, pn]));

    // Draw 3D constellation edges (fading subtly with depth)
    ctx.save();
    for (const [a, b] of currentModel.edges) {
      const pa = projById.get(a.id);
      const pb = projById.get(b.id);
      if (!pa || !pb) continue;
      const avgRz = (pa.p.rz + pb.p.rz) * 0.5;
      const edgeA = clamp(0.78 - avgRz * 0.25, 0.26, 0.88);
      ctx.strokeStyle = nightVision
        ? `rgba(255,112,96,${edgeA.toFixed(3)})`
        : `rgba(148,214,255,${edgeA.toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(pa.p.x, pa.p.y);
      ctx.lineTo(pb.p.x, pb.p.y);
      ctx.stroke();
    }
    ctx.restore();

    // Depth-sort stars far -> near
    projNodes.sort((a, b) => b.p.rz - a.p.rz);
    renderedHits = [];

    for (const item of projNodes) {
      const { node, p, fp } = item;
      const s = node.star;
      const rgb = s.colorRgb || [220, 236, 255];
      const isSel = s.id === selectedStarId;

      // Dashed vertical drop-line to depth reference floor when tilted
      if (gridAlpha > 0.08 && fp) {
        ctx.save();
        ctx.setLineDash([2, 3]);
        ctx.strokeStyle = nightVision
          ? `rgba(255,104,88,${(0.28 * gridAlpha).toFixed(3)})`
          : `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${(0.30 * gridAlpha).toFixed(3)})`;
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(fp.x, fp.y);
        ctx.stroke();
        ctx.fillStyle = nightVision
          ? `rgba(255,112,96,${(0.45 * gridAlpha).toFixed(3)})`
          : `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${(0.48 * gridAlpha).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(fp.x, fp.y, 1.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      const baseR = clamp(5.8 - s.mag * 0.72, 2.2, 6.2);
      const dotR = baseR * clamp(p.scale, 0.58, 1.75);
      const haloR = dotR * 3.8;
      const halo = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, haloR);
      if (nightVision) {
        halo.addColorStop(0, 'rgba(255,148,132,0.88)');
        halo.addColorStop(1, 'rgba(180,24,18,0)');
      } else {
        halo.addColorStop(0, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.92)`);
        halo.addColorStop(0.35, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.28)`);
        halo.addColorStop(1, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0)`);
      }
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(p.x, p.y, haloR, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = nightVision ? '#ffc4ba' : '#ffffff';
      ctx.beginPath();
      ctx.arc(p.x, p.y, dotR, 0, Math.PI * 2);
      ctx.fill();

      if (isSel) {
        ctx.strokeStyle = nightVision ? '#ff8a7c' : '#ffe096';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(p.x, p.y, dotR + 6, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Label key stars & selected star (including light-year distance when rotated!)
      if (isSel || s.mag <= 2.6 || (s.nameJa && currentModel.nodes.length <= 12)) {
        const name = s.nameJa || s.nameEn || s.bayer || '';
        if (name) {
          const distSuffix = (isSel || tiltAmt > 10) ? ` (${Math.round(node.distLy)}光年)` : '';
          ctx.font = isSel ? '700 11px "Hiragino Sans", sans-serif' : '600 10px "Hiragino Sans", sans-serif';
          ctx.fillStyle = nightVision ? '#ffb4a8' : (isSel ? '#ffe6a6' : 'rgba(232,244,255,0.92)');
          ctx.textAlign = 'left';
          ctx.fillText(name + distSuffix, p.x + dotR + 6, p.y + 3);
        }
      }

      renderedHits.push({ id: s.id, x: p.x, y: p.y, r: Math.max(18, dotR + 10) });
    }

    // Current camera angle badge
    ctx.font = '10px monospace';
    ctx.fillStyle = nightVision ? 'rgba(255,152,140,0.68)' : 'rgba(182,212,248,0.68)';
    ctx.textAlign = 'left';
    const angleLabel = Math.abs(yawDeg) < 6 && Math.abs(pitchDeg) < 6
      ? '🌍 地球からの見た目（0°）'
      : `横回転 ${Math.round(yawDeg)}° / 俯角 ${Math.round(pitchDeg)}°`;
    ctx.fillText(angleLabel, 12, cssH - 10);
  }

  function loop(nowMs) {
    if (!isOpen()) {
      rafId = null;
      return;
    }
    renderFrame(nowMs);
    rafId = requestAnimationFrame(loop);
  }

  function open(conId) {
    if (!modal) return;
    modal.classList.remove('hidden');
    autoSpin = false;
    syncSpinButton();
    loadConstellation(conId || currentConId || 'Ori', true);
    lastFrameMs = 0;
    renderFrame(performance.now());
    if (!rafId) rafId = requestAnimationFrame(loop);
  }

  function close() {
    autoSpin = false;
    viewAnim = null;
    syncSpinButton();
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
  if (selectEl) {
    selectEl.addEventListener('change', () => {
      loadConstellation(selectEl.value, false);
      updateInfoStrip();
    });
  }
  for (const btn of chipBtns) {
    btn.addEventListener('click', () => {
      const id = btn.dataset.con3dId;
      if (id) loadConstellation(id, false);
    });
  }
  if (earthBtn) {
    earthBtn.addEventListener('click', () => {
      autoSpin = false;
      syncSpinButton();
      startViewAnim(0, 0, 1.0, 620);
      if (showToast) showToast('地球から見たいつもの形に戻しました');
    });
  }
  if (sideBtn) {
    sideBtn.addEventListener('click', () => {
      autoSpin = false;
      syncSpinButton();
      startViewAnim(72, 14, 1.0, 720);
      if (showToast) showToast('真横から見た本当の奥行き（光年差）を表示しています');
    });
  }
  if (spinBtn) {
    spinBtn.addEventListener('click', () => {
      viewAnim = null;
      autoSpin = !autoSpin;
      syncSpinButton();
    });
  }

  // Pointer drag-to-orbit, pinch-to-zoom, wheel zoom & star tap inspection
  const ptrs = new Map();
  let dragStart = null;
  let didDrag = false;
  let lastPinch = null;

  if (canvas) {
    canvas.addEventListener('pointerdown', (e) => {
      viewAnim = null;
      autoSpin = false;
      syncSpinButton();
      canvas.setPointerCapture(e.pointerId);
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (ptrs.size === 1) {
        dragStart = { x: e.clientX, y: e.clientY };
        didDrag = false;
        canvas.classList.add('dragging');
      } else if (ptrs.size === 2) {
        const pts = Array.from(ptrs.values());
        lastPinch = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        didDrag = true;
      }
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!ptrs.has(e.pointerId)) return;
      const prev = ptrs.get(e.pointerId);
      const cur = { x: e.clientX, y: e.clientY };
      ptrs.set(e.pointerId, cur);

      if (ptrs.size === 1) {
        const dx = cur.x - prev.x;
        const dy = cur.y - prev.y;
        if (dragStart && Math.hypot(cur.x - dragStart.x, cur.y - dragStart.y) > 6) {
          didDrag = true;
        }
        yawDeg += dx * 0.52;
        pitchDeg = clamp(pitchDeg + dy * 0.48, -75, 75);
      } else if (ptrs.size === 2) {
        const pts = Array.from(ptrs.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (lastPinch && dist > 10) {
          zoom = clamp(zoom * (dist / lastPinch), 0.65, 2.6);
        }
        lastPinch = dist;
      }
    });

    const endPtr = (e) => {
      if (!ptrs.has(e.pointerId)) return;
      ptrs.delete(e.pointerId);
      if (ptrs.size < 2) lastPinch = null;
      if (ptrs.size === 0) {
        canvas.classList.remove('dragging');
        if (!didDrag) {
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
          selectedStarId = best ? best.id : null;
          updateInfoStrip();
        }
        dragStart = null;
        didDrag = false;
      }
    };

    canvas.addEventListener('pointerup', endPtr);
    canvas.addEventListener('pointercancel', endPtr);
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      viewAnim = null;
      zoom = clamp(zoom * (e.deltaY > 0 ? 0.88 : 1.14), 0.65, 2.6);
    }, { passive: false });
  }

  return { open, close, isOpen };
}
