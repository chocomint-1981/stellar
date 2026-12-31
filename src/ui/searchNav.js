/**
 * Celestial search & live AR/Gyro Star Finder navigation controller.
 * Searches across Sun, Moon, 5 major planets, 12 nebulae, 88 constellations, and 220 named stars.
 * In normal mode, smoothly glides the camera to the target; in AR/Gyro mode, shows a live
 * directional arrow + target reticle + guidance pill.
 */

import { clamp, azimuthToCompassJa } from '../astro/coords.js';
import { DEEP_SKY_NEBULAE_DATA, resolveTargetHorizontal } from '../render/skyCanvas.js?v=ar15';

const PLANET_SEARCH_META = [
  { id: 'mercury', nameJa: '水星', nameEn: 'Mercury', keywords: 'すいせい' },
  { id: 'venus',   nameJa: '金星', nameEn: 'Venus',   keywords: 'きんせい あけのみょうじょう よいのみょうじょう' },
  { id: 'mars',    nameJa: '火星', nameEn: 'Mars',    keywords: 'かせい' },
  { id: 'jupiter', nameJa: '木星', nameEn: 'Jupiter', keywords: 'もくせい' },
  { id: 'saturn',  nameJa: '土星', nameEn: 'Saturn',  keywords: 'どせい' }
];

const NEBULA_EXTRA_KEYWORDS = {
  M42: 'おりおんだいせいうん おりおんせいうん',
  M31: 'あんどろめだぎんが あんどろめだ',
  M45: 'すばる ぷれあです プレアデス',
  M8: 'ひがたせいうん',
  M20: 'さんれつせいうん',
  M16: 'わしせいうん そうぞうのはしら',
  NGC7000: 'きたあめりかせいうん',
  NGC6992: 'あみじょうせいうん',
  NGC3372: 'かりーなせいうん',
  NGC2237: 'ばらせいうん',
  LMC: 'だいまぜらんうん',
  SMC: 'しょうまぜらんうん'
};

const SEARCH_QUICK_PICKS = [
  { type: 'moon', id: 'moon', label: '月' },
  { type: 'planet', id: 'saturn', label: '土星' },
  { type: 'planet', id: 'jupiter', label: '木星' },
  { type: 'constellation', id: 'Ori', label: 'オリオン座' },
  { type: 'star', id: 'CMa_alp', label: 'シリウス' },
  { type: 'star', id: 'Lyr_alp', label: 'ベガ' },
  { type: 'nebula', id: 'M42', label: 'オリオン大星雲' },
  { type: 'nebula', id: 'M31', label: 'アンドロメダ銀河' },
  { type: 'nebula', id: 'M45', label: 'すばる' }
];

function normSearchQuery(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[\u30a1-\u30f6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60))
    .replace(/[\s・\-_（）()]/g, '');
}

export function initSearchNav(store, catalog, renderer, showToast) {
  const openBtn = document.getElementById('hud-search-btn');
  const overlay = document.getElementById('search-overlay');
  const closeBtn = document.getElementById('close-search-btn');
  const input = document.getElementById('search-input');
  const chipsEl = document.getElementById('search-chips');
  const resultsEl = document.getElementById('search-results');

  const pill = document.getElementById('nav-guide-pill');
  const pillText = document.getElementById('nav-guide-text');
  const pillDetailBtn = document.getElementById('nav-guide-detail');
  const pillStopBtn = document.getElementById('nav-guide-stop');

  // Build normalized search index once
  const index = [];
  index.push({
    type: 'sun', id: 'sun', kindJa: '恒星', label: '太陽', sub: 'Sun',
    q: normSearchQuery('太陽 たいよう sun'), priority: 100
  });
  index.push({
    type: 'moon', id: 'moon', kindJa: '衛星', label: '月', sub: 'Moon',
    q: normSearchQuery('月 つき moon'), priority: 99
  });
  for (const pl of PLANET_SEARCH_META) {
    index.push({
      type: 'planet', id: pl.id, kindJa: '惑星', label: pl.nameJa, sub: pl.nameEn,
      q: normSearchQuery(`${pl.nameJa} ${pl.nameEn} ${pl.keywords}`), priority: 95
    });
  }
  for (const n of DEEP_SKY_NEBULAE_DATA) {
    index.push({
      type: 'nebula', id: n.id, kindJa: n.kindJa, label: n.nameJa, sub: `${n.catalogCode} · ${n.nameEn}`,
      q: normSearchQuery(`${n.nameJa} ${n.nameEn} ${n.catalogCode} ${n.id} ${NEBULA_EXTRA_KEYWORDS[n.id] || ''}`),
      priority: 85
    });
  }
  for (const c of catalog.constellations) {
    index.push({
      type: 'constellation', id: c.id, kindJa: '星座', label: c.nameJa, sub: `${c.nameEn}（${c.season}）`,
      q: normSearchQuery(`${c.nameJa} ${c.nameEn} ${c.id}`), priority: 80
    });
  }
  for (const s of catalog.stars) {
    if (!s.nameJa && !s.nameEn) continue;
    const con = catalog.constellationById.get(s.con);
    const conName = con ? con.nameJa : '';
    const display = s.nameJa || s.nameEn;
    index.push({
      type: 'star', id: s.id, kindJa: '恒星', label: display,
      sub: `${conName}${s.nameEn ? ' · ' + s.nameEn : ''} (${s.mag.toFixed(1)}等)`,
      q: normSearchQuery(`${s.nameJa} ${s.nameEn} ${s.bayer} ${conName} ${s.id}`),
      priority: 72 - Math.max(-2, s.mag) * 4
    });
  }

  function isOpen() {
    return Boolean(overlay && !overlay.classList.contains('hidden'));
  }

  function close() {
    if (overlay) overlay.classList.add('hidden');
  }

  function open() {
    if (!overlay) return;
    overlay.classList.remove('hidden');
    renderResults(input ? input.value : '');
    if (input) {
      setTimeout(() => {
        try {
          input.focus();
          input.select();
        } catch {
          // ignore
        }
      }, 30);
    }
  }

  function navigateToTarget(target) {
    if (!target) return;
    const state = store.getState();

    // Ensure required layer is visible so user immediately sees what they navigate to
    if ((target.type === 'planet' || target.type === 'moon' || target.type === 'sun') && !state.layers.planets) {
      store.setLayer('planets', true);
    } else if (target.type === 'nebula' && !state.layers.nebulae) {
      store.setLayer('nebulae', true);
    } else if (target.type === 'constellation' && !state.layers.constellationLines) {
      store.setLayer('constellationLines', true);
    }

    const h = resolveTargetHorizontal(target, store.getState(), catalog);
    if (!h) return;

    const navObj = { type: target.type, id: target.id, label: target.label || h.label };
    store.setNavTarget(navObj);
    close();

    const cur = store.getState();
    const sensorMode = Boolean(cur.gyroEnabled || (cur.ar && cur.ar.active));
    if (sensorMode) {
      if (showToast) {
        showToast(`🧭 「${navObj.label}」へ案内します。矢印の方向へ端末を向けてください`, 3400);
      }
    } else {
      if (renderer && renderer.flyTo) {
        renderer.flyTo(h.az, clamp(h.alt, 6, 84), h.targetFov || 54, 750);
      } else {
        store.setCamera({ az: h.az, alt: clamp(h.alt, 6, 84), fov: h.targetFov || 54 });
      }
      store.setSelection({ type: navObj.type, id: navObj.id });
      if (h.alt < 0 && showToast) {
        showToast(`「${navObj.label}」は現在地平線下（高度 ${Math.round(h.alt)}°）です。方角へ移動しました`, 3600);
      }
    }
    updateGuideHUD();
  }

  function renderResults(rawQuery) {
    if (!resultsEl) return;
    const q = normSearchQuery(rawQuery);
    const state = store.getState();

    let list;
    if (!q) {
      list = index.slice(0, 16);
    } else {
      list = index
        .filter((item) => item.q.includes(q))
        .map((item) => {
          const startsBonus = normSearchQuery(item.label).startsWith(q) ? 50 : 0;
          return { item, score: item.priority + startsBonus };
        })
        .sort((a, b) => b.score - a.score)
        .slice(0, 24)
        .map((x) => x.item);
    }

    resultsEl.innerHTML = '';
    if (!list.length) {
      const empty = document.createElement('div');
      empty.className = 'search-empty';
      empty.textContent = '該当する天体が見つかりませんでした';
      resultsEl.appendChild(empty);
      return;
    }

    for (const item of list) {
      const h = resolveTargetHorizontal(item, state, catalog);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'search-item';

      const main = document.createElement('div');
      main.className = 'search-item-main';
      const titleRow = document.createElement('div');
      titleRow.className = 'search-item-title-row';
      const kind = document.createElement('span');
      kind.className = 'search-item-kind';
      kind.textContent = item.kindJa;
      const name = document.createElement('span');
      name.className = 'search-item-name';
      name.textContent = item.label;
      titleRow.appendChild(kind);
      titleRow.appendChild(name);

      const sub = document.createElement('div');
      sub.className = 'search-item-sub';
      sub.textContent = item.sub;
      main.appendChild(titleRow);
      main.appendChild(sub);

      const meta = document.createElement('span');
      if (h) {
        const isUp = h.alt >= 0;
        meta.className = `search-item-alt ${isUp ? 'is-up' : 'is-down'}`;
        meta.textContent = isUp
          ? `${azimuthToCompassJa(h.az)} ${Math.round(h.alt)}°`
          : `地平線下 ${Math.round(h.alt)}°`;
      }

      btn.appendChild(main);
      btn.appendChild(meta);
      btn.addEventListener('click', () => navigateToTarget(item));
      resultsEl.appendChild(btn);
    }
  }

  function updateGuideHUD() {
    if (!pill || !pillText) return;
    const state = store.getState();
    const tgt = state.navTarget;
    if (!tgt) {
      pill.classList.add('hidden');
      pill.classList.remove('locked');
      return;
    }

    const h = resolveTargetHorizontal(tgt, state, catalog);
    if (!h) {
      pill.classList.add('hidden');
      return;
    }

    pill.classList.remove('hidden');
    const dAz = ((h.az - state.camera.az + 540) % 360) - 180;
    const dAlt = h.alt - state.camera.alt;
    const rad = Math.PI / 180;
    const dotF = clamp(
      Math.cos(h.alt * rad) * Math.cos(state.camera.alt * rad) * Math.cos(dAz * rad) +
      Math.sin(h.alt * rad) * Math.sin(state.camera.alt * rad),
      -1,
      1
    );
    const sep = Math.acos(dotF) * (180 / Math.PI);

    if (sep <= 12 && h.alt >= -2) {
      pill.classList.add('locked');
      pillText.textContent = `✨ ${tgt.label} を正面にとらえました！`;
    } else {
      pill.classList.remove('locked');
      const parts = [];
      if (Math.abs(dAz) >= 5) parts.push(`${dAz > 0 ? '右' : '左'}へ ${Math.round(Math.abs(dAz))}°`);
      if (Math.abs(dAlt) >= 5) parts.push(`${dAlt > 0 ? '上' : '下'}へ ${Math.round(Math.abs(dAlt))}°`);
      const dir = parts.length ? parts.join(' / ') : 'ほぼ正面';
      const below = h.alt < 0 ? '（地平線下）' : '';
      pillText.textContent = `🎯 ${tgt.label} · ${dir}${below}`;
    }
  }

  // Populate quick chips
  if (chipsEl) {
    for (const pick of SEARCH_QUICK_PICKS) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'search-chip';
      chip.textContent = pick.label;
      chip.addEventListener('click', () => navigateToTarget(pick));
      chipsEl.appendChild(chip);
    }
  }

  if (openBtn) {
    openBtn.addEventListener('click', () => {
      if (isOpen()) close();
      else open();
    });
  }
  if (closeBtn) closeBtn.addEventListener('click', close);
  if (input) input.addEventListener('input', () => renderResults(input.value));

  if (pillDetailBtn) {
    pillDetailBtn.addEventListener('click', () => {
      const tgt = store.getState().navTarget;
      if (tgt) store.setSelection({ type: tgt.type, id: tgt.id });
    });
  }
  if (pillStopBtn) {
    pillStopBtn.addEventListener('click', () => {
      store.setNavTarget(null);
      updateGuideHUD();
    });
  }

  // Click outside closes popover
  document.addEventListener('pointerdown', (e) => {
    if (!isOpen()) return;
    if (overlay && overlay.contains(e.target)) return;
    if (openBtn && openBtn.contains(e.target)) return;
    close();
  });

  // '/' keyboard shortcut opens search
  window.addEventListener('keydown', (e) => {
    const tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
    if (e.key === '/') {
      e.preventDefault();
      open();
    }
  });

  store.subscribe((_state, reason) => {
    if (reason === 'nav') updateGuideHUD();
  });

  return {
    open,
    close,
    isOpen,
    navigateToTarget,
    updateGuideHUD
  };
}
