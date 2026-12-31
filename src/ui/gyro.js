/**
 * Mobile 3D device orientation (gyroscope + compass) tracking controller.
 * Uses exact W3C DeviceOrientation Euler rotation matrix for the rear-facing camera vector
 * (0, 0, -1) so looking past the zenith never flips, and supports iOS webkitCompassHeading
 * plus manual AR azimuth calibration offset.
 */

import { DEG2RAD, RAD2DEG, clamp, normalizeDeg } from '../astro/coords.js';

export function initGyroController(store, btnEl, showToast) {
  const hasEvent = typeof window !== 'undefined' && 'DeviceOrientationEvent' in window;
  const isLikelyTouch = typeof navigator !== 'undefined' && (navigator.maxTouchPoints > 0 || 'ontouchstart' in window);
  const supported = hasEvent && isLikelyTouch;

  if (!supported && btnEl) {
    btnEl.classList.add('is-unsupported');
    btnEl.title = 'お使いの端末／ブラウザはジャイロ連動に対応していません（スマホ・タブレット向け）';
    btnEl.textContent = '🧭 ジャイロ連動: OFF';
  }

  let active = false;
  let smoothedAz = null;
  let smoothedAlt = null;
  let noDataTimer = null;

  function circularLerp(prevDeg, targetDeg, alpha) {
    const diff = ((targetDeg - prevDeg + 540) % 360) - 180;
    return normalizeDeg(prevDeg + diff * alpha);
  }

  /**
   * Compute rear-camera world direction (az, alt) from W3C Z-X'-Y'' Euler angles.
   * World frame: East = +X, North = +Y, Up = +Z.
   * Device rear camera looks along local (0, 0, -1).
   */
  function computeRearCameraAzAlt(alphaDeg, betaDeg, gammaDeg, compassHeading) {
    const a = (alphaDeg || 0) * DEG2RAD;
    const b = (betaDeg || 0) * DEG2RAD;
    const g = (gammaDeg || 0) * DEG2RAD;

    const cA = Math.cos(a), sA = Math.sin(a);
    const cB = Math.cos(b), sB = Math.sin(b);
    const cG = Math.cos(g), sG = Math.sin(g);

    // 3rd column of R = Rz(a) * Rx(b) * Ry(g) is local +Z; negate for rear camera (0, 0, -1)
    const vx = -(cA * sG + sA * sB * cG);
    const vy = -(sA * sG - cA * sB * cG);
    const vz = -(cB * cG);

    const alt = Math.asin(clamp(vz, -1, 1)) * RAD2DEG;
    let rawAz;
    if (typeof compassHeading === 'number' && !Number.isNaN(compassHeading) && Math.abs(alt) < 80) {
      rawAz = normalizeDeg(compassHeading);
    } else {
      // ENU azimuth from (vx=East, vy=North)
      rawAz = normalizeDeg(Math.atan2(vx, vy) * RAD2DEG);
    }
    return { az: rawAz, alt };
  }

  function handleOrientation(e) {
    if (!active) return;
    if (e.alpha === null && e.beta === null && e.gamma === null) return;
    if (noDataTimer) {
      clearTimeout(noDataTimer);
      noDataTimer = null;
    }

    const compass = typeof e.webkitCompassHeading === 'number' ? e.webkitCompassHeading : null;
    const res = computeRearCameraAzAlt(e.alpha, e.beta, e.gamma, compass);
    const state = store.getState();
    const azOffset = state.ar && state.ar.active ? (state.ar.azOffsetDeg || 0) : 0;
    const targetAz = normalizeDeg(res.az + azOffset);
    const targetAlt = clamp(res.alt, -80, 88);

    if (smoothedAz === null) {
      smoothedAz = targetAz;
      smoothedAlt = targetAlt;
    } else {
      smoothedAz = circularLerp(smoothedAz, targetAz, 0.22);
      smoothedAlt = smoothedAlt + (targetAlt - smoothedAlt) * 0.22;
    }

    store.setCamera({ az: smoothedAz, alt: smoothedAlt });
  }

  async function requestPermission() {
    if (!hasEvent) return false;
    if (typeof DeviceOrientationEvent.requestPermission === 'function') {
      try {
        const res = await DeviceOrientationEvent.requestPermission();
        return res === 'granted';
      } catch {
        return false;
      }
    }
    return true;
  }

  function disable(silent = false) {
    if (!active) return;
    active = false;
    smoothedAz = null;
    smoothedAlt = null;
    if (noDataTimer) {
      clearTimeout(noDataTimer);
      noDataTimer = null;
    }
    window.removeEventListener('deviceorientation', handleOrientation);
    if (btnEl) {
      btnEl.classList.remove('active');
      btnEl.textContent = '🧭 ジャイロ連動: OFF';
      btnEl.setAttribute('aria-pressed', 'false');
    }
    store.setGyroEnabled(false);
    if (!silent && showToast) showToast('ジャイロ連動をオフにしました');
  }

  async function enable(silent = false, skipPermissionPrompt = false) {
    if (!supported) {
      if (!silent && showToast) {
        showToast('ジャイロ連動はスマホ・タブレットのブラウザで利用できます', 3200);
      }
      return false;
    }
    if (!skipPermissionPrompt) {
      const ok = await requestPermission();
      if (!ok) {
        if (!silent && showToast) showToast('ジャイロセンサーの利用が許可されませんでした');
        return false;
      }
    }

    if (active) return true;
    active = true;
    if (btnEl) {
      btnEl.classList.add('active');
      btnEl.textContent = '🧭 ジャイロ連動: ON';
      btnEl.setAttribute('aria-pressed', 'true');
    }
    store.setGyroEnabled(true);
    window.addEventListener('deviceorientation', handleOrientation);
    if (!silent && showToast) showToast('端末の向きに合わせて視点を追従します');

    noDataTimer = setTimeout(() => {
      if (active && smoothedAz === null) {
        disable(true);
        if (!silent && showToast) showToast('センサーデータを取得できないためオフにしました');
      }
    }, 2500);
    return true;
  }

  function toggle() {
    if (active) disable(false);
    else enable(false, false);
  }

  if (btnEl) {
    btnEl.addEventListener('click', toggle);
  }

  return {
    supported,
    requestPermission,
    enable,
    disable,
    toggle,
    isActive: () => active
  };
}
