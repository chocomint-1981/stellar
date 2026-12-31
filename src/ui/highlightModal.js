/**
 * Birthday / date highlight modal summarizing zenith 1st-magnitude stars, Moon phase,
 * visible planets, top constellations, and one-click planisphere PNG card export.
 */

import {
  jdToLST,
  jdToLocalCivil,
  precessEquatorial,
  equatorialToHorizontal,
  azimuthToCompassJa
} from '../astro/coords.js';
import {
  getSunHorizontal,
  getMoonHorizontal,
  getPlanetsHorizontal
} from '../astro/solarSystem.js';
import { drawMoonPhaseDisc } from '../render/skyCanvas.js?v=ar15';
import { exportStarCard } from '../render/starCardExport.js?v=ar15';

function pad2Modal(n) {
  return String(Math.floor(n)).padStart(2, '0');
}

function makeModalEl(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

export function initHighlightModal(store, catalog, showToast) {
  const modal = document.getElementById('highlight-modal');
  const body = document.getElementById('highlight-modal-body');
  const closeBtn = document.getElementById('close-highlight-btn');
  const msgInput = document.getElementById('card-message-input');
  const exportBtn = document.getElementById('btn-export-card');
  const optLines = document.getElementById('card-opt-lines');
  const optConNames = document.getElementById('card-opt-con-names');
  const optStarNames = document.getElementById('card-opt-star-names');
  const optSolar = document.getElementById('card-opt-solar');

  function close() {
    modal.classList.add('hidden');
  }

  function open() {
    renderHighlight();
    modal.classList.remove('hidden');
  }

  function renderHighlight() {
    const state = store.getState();
    const { jd, tzOffset, observer, layers, environment } = state;
    const local = jdToLocalCivil(jd, tzOffset);
    const lst = jdToLST(jd, observer.lon);
    const sun = getSunHorizontal(jd, observer.lat, observer.lon);
    const moon = getMoonHorizontal(jd, observer.lat, observer.lon);
    const planets = getPlanetsHorizontal(jd, observer.lat, observer.lon, layers.precession);

    body.innerHTML = '';

    // Summary header
    const meta = makeModalEl('div', 'hl-meta');
    meta.appendChild(
      makeModalEl(
        'div',
        'hl-date',
        `${local.year}年${local.month}月${local.day}日 ${pad2Modal(local.hour)}:${pad2Modal(local.minute)}  ／  ${observer.name}`
      )
    );
    if (sun.alt > -6) {
      const tip = makeModalEl('div', 'hl-tip-row');
      tip.appendChild(makeModalEl('span', 'hl-tip-text', `現在は「${sun.phaseLabel}」のため星が見えにくい時間帯です。`));
      const nightBtn = makeModalEl('button', 'sub-btn', '21:00の夜空にする');
      nightBtn.type = 'button';
      nightBtn.addEventListener('click', () => {
        store.setLocalDateTime({ year: local.year, month: local.month, day: local.day, hour: 21, minute: 0, second: 0 });
        renderHighlight();
      });
      tip.appendChild(nightBtn);
      meta.appendChild(tip);
    }
    body.appendChild(meta);

    // 1. Moon card
    const moonSec = makeModalEl('section', 'hl-section');
    moonSec.appendChild(makeModalEl('h4', 'hl-section-title', 'この日の月'));
    const moonRow = makeModalEl('div', 'hl-moon-row');
    const moonCanvas = document.createElement('canvas');
    moonCanvas.width = 76;
    moonCanvas.height = 76;
    moonCanvas.className = 'hl-moon-canvas';
    const mctx = moonCanvas.getContext('2d');
    drawMoonPhaseDisc(mctx, 38, 38, 28, moon.elongDeg, moon.waxing ? 0 : Math.PI, Boolean(environment.nightVision));
    moonRow.appendChild(moonCanvas);

    const moonText = makeModalEl('div', 'hl-moon-text');
    moonText.appendChild(makeModalEl('div', 'hl-moon-phase', `${moon.phaseNameJa}（月齢 ${moon.moonAge.toFixed(1)}日）`));
    moonText.appendChild(makeModalEl('div', 'hl-moon-sub', `輝面比 ${(moon.illumination * 100).toFixed(0)}% ／ 高度 ${moon.alt.toFixed(1)}°（${moon.alt >= 0 ? azimuthToCompassJa(moon.az) : '地平線下'}）`));
    moonText.appendChild(makeModalEl('div', 'hl-moon-sub', `地球からの距離: 約 ${Math.round(moon.distanceKm).toLocaleString()} km`));
    moonRow.appendChild(moonText);
    moonSec.appendChild(moonRow);
    body.appendChild(moonSec);

    // 2. High 1st-magnitude stars
    const brightStars = catalog.stars
      .filter((s) => s.mag <= 1.55)
      .map((s) => {
        const eq = layers.precession ? precessEquatorial(s.ra, s.dec, jd) : { ra: s.ra, dec: s.dec };
        const h = equatorialToHorizontal(eq.ra, eq.dec, lst, observer.lat);
        return { star: s, horiz: h };
      })
      .filter((x) => x.horiz.alt > 0)
      .sort((a, b) => b.horiz.alt - a.horiz.alt)
      .slice(0, 6);

    const starSec = makeModalEl('section', 'hl-section');
    starSec.appendChild(makeModalEl('h4', 'hl-section-title', '真上近くに見えていた1等星'));
    if (brightStars.length === 0) {
      starSec.appendChild(makeModalEl('p', 'hl-empty', 'この時間帯に地平線上にある1等星はありません。'));
    } else {
      const chips = makeModalEl('div', 'info-chip-list');
      for (const { star, horiz } of brightStars) {
        const btn = makeModalEl(
          'button',
          'info-chip',
          `${star.nameJa || star.nameEn} · ${azimuthToCompassJa(horiz.az)} ${Math.round(horiz.alt)}°`
        );
        btn.type = 'button';
        btn.addEventListener('click', () => {
          store.setCamera({ az: horiz.az, alt: Math.max(8, horiz.alt), fov: 58 });
          store.setSelection({ type: 'star', id: star.id });
          close();
        });
        chips.appendChild(btn);
      }
      starSec.appendChild(chips);
    }
    body.appendChild(starSec);

    // 3. Visible planets
    const visPlanets = planets.filter((p) => p.alt > 0).sort((a, b) => b.alt - a.alt);
    const plSec = makeModalEl('section', 'hl-section');
    plSec.appendChild(makeModalEl('h4', 'hl-section-title', '見えていた惑星（水星〜土星）'));
    if (visPlanets.length === 0) {
      plSec.appendChild(makeModalEl('p', 'hl-empty', '現在、主要5惑星はすべて地平線下にあります。'));
    } else {
      const chips = makeModalEl('div', 'info-chip-list');
      for (const pl of visPlanets) {
        const btn = makeModalEl(
          'button',
          'info-chip',
          `${pl.symbol} ${pl.nameJa}（${pl.mag.toFixed(1)}等）· ${azimuthToCompassJa(pl.az)} ${Math.round(pl.alt)}°`
        );
        btn.type = 'button';
        btn.addEventListener('click', () => {
          store.setCamera({ az: pl.az, alt: Math.max(8, pl.alt), fov: 52 });
          store.setSelection({ type: 'planet', id: pl.id });
          close();
        });
        chips.appendChild(btn);
      }
      plSec.appendChild(chips);
    }
    body.appendChild(plSec);

    // 4. Highest constellations
    const topCons = catalog.constellations
      .map((c) => {
        const eq = layers.precession ? precessEquatorial(c.ra, c.dec, jd) : { ra: c.ra, dec: c.dec };
        const h = equatorialToHorizontal(eq.ra, eq.dec, lst, observer.lat);
        return { con: c, horiz: h };
      })
      .filter((x) => x.horiz.alt > 15)
      .sort((a, b) => b.horiz.alt - a.horiz.alt)
      .slice(0, 4);

    if (topCons.length > 0) {
      const conSec = makeModalEl('section', 'hl-section');
      conSec.appendChild(makeModalEl('h4', 'hl-section-title', '頭上近くの星座'));
      const chips = makeModalEl('div', 'info-chip-list');
      for (const { con, horiz } of topCons) {
        const btn = makeModalEl('button', 'info-chip', `${con.nameJa} · 高度 ${Math.round(horiz.alt)}°`);
        btn.type = 'button';
        btn.addEventListener('click', () => {
          store.setCamera({ az: horiz.az, alt: Math.max(12, horiz.alt), fov: 64 });
          store.setSelection({ type: 'constellation', id: con.id });
          close();
        });
        chips.appendChild(btn);
      }
      conSec.appendChild(chips);
      body.appendChild(conSec);
    }
  }

  closeBtn.addEventListener('click', close);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) close();
  });

  exportBtn.addEventListener('click', () => {
    const options = {
      showConstellationLines: optLines ? optLines.checked : true,
      showConstellationNames: optConNames ? optConNames.checked : true,
      showStarNames: optStarNames ? optStarNames.checked : true,
      showSolarSystem: optSolar ? optSolar.checked : true
    };
    const fileName = exportStarCard(store.getState(), catalog, msgInput.value, options);
    showToast(`星空カード（${fileName}）を保存しました`);
  });

  return { open, close, isOpen: () => !modal.classList.contains('hidden') };
}
