/**
 * Real-sky Camera AR Mode controller (iPhone Safari / Android Chrome HTTPS compatible).
 * Opens the rear camera (`facingMode: 'environment'`), requests DeviceOrientation permission
 * inside the user tap gesture, aligns the sky simulator to current real time & wide-lens FOV,
 * and allows clean exit + calibration without altering normal planetarium mode.
 */

import { dateToJD } from '../astro/coords.js';

export function initARController(store, gyro, videoEl, showToast, onCollapsePanel) {
  function checkSupported() {
    return Boolean(
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function'
    );
  }
  const isSupported = checkSupported();

  let stream = null;
  let starting = false;

  function stopTracks() {
    if (stream) {
      const tracks = stream.getTracks();
      for (let i = 0; i < tracks.length; i++) {
        try {
          tracks[i].stop();
        } catch {
          // ignore
        }
      }
      stream = null;
    }
    if (videoEl) {
      videoEl.srcObject = null;
      videoEl.classList.add('hidden');
    }
  }

  function stopAR(silent = false) {
    stopTracks();
    if (gyro) gyro.disable(true);
    store.setAR({ active: false });
    if (!silent && showToast) {
      showToast('ARモードを終了しました');
    }
  }

  async function startAR() {
    if (starting) return false;
    if (store.getState().ar.active) return true;
    if (!checkSupported()) {
      if (showToast) {
        if (window.location.protocol === 'file:' || !window.isSecureContext) {
          showToast('ARモードはHTTPS環境（Cloud Runの公開URL）のブラウザで開くと利用できます', 4200);
        } else {
          showToast('お使いのブラウザはカメラARに対応していません（Safari / Chromeでお試しください）', 4200);
        }
      }
      return false;
    }

    starting = true;
    try {
      if (showToast) showToast('カメラとセンサーを起動しています…', 2500);

      // Request iOS Motion & Orientation permission FIRST inside the user tap gesture
      let gyroOk = false;
      if (gyro && gyro.supported) {
        gyroOk = await gyro.requestPermission();
      }

      // Open rear camera (fallback cleanly to default camera if facingMode fails, unless denied)
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1920 },
            height: { ideal: 1080 }
          },
          audio: false
        });
      } catch (camErr) {
        const camErrName = camErr && camErr.name ? camErr.name : '';
        if (camErrName === 'NotAllowedError' || camErrName === 'PermissionDeniedError') {
          throw camErr;
        }
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }

      if (videoEl) {
        videoEl.muted = true;
        videoEl.playsInline = true;
        videoEl.setAttribute('playsinline', '');
        videoEl.srcObject = stream;
        videoEl.classList.remove('hidden');
        try {
          await videoEl.play();
        } catch {
          // playsinline muted usually autoplays immediately
        }
      }

      // Align sky to live time and wide-angle phone lens FOV
      store.setPlayback({ playing: false });
      store.setJD(dateToJD(new Date()), 'time');
      store.setCamera({ fov: 60 });
      store.setAR({ active: true });
      if (onCollapsePanel) onCollapsePanel();

      if (gyroOk && gyro) {
        await gyro.enable(true, true);
        if (showToast) showToast('ARモード開始：ズレは下のスライダや左右スワイプで調整できます', 3600);
      } else if (showToast) {
        showToast('カメラAR開始（ジャイロ未許可のため手動操作になります）', 3600);
      }
      return true;
    } catch (err) {
      stopTracks();
      const name = err && err.name ? err.name : '';
      if (showToast) {
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          showToast('カメラの利用が許可されませんでした（設定から許可してください）', 3600);
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          showToast('背面カメラが見つかりませんでした（カメラ搭載端末でお試しください）', 3600);
        } else {
          const detail = name ? ` [${name}]` : '';
          showToast(`カメラを起動できませんでした${detail}（HTTPS環境・背面カメラ対応端末でお試しください）`, 3800);
        }
      }
      return false;
    } finally {
      starting = false;
    }
  }

  function toggleAR() {
    if (store.getState().ar.active) {
      stopAR(false);
    } else {
      startAR();
    }
  }

  // Stop camera cleanly if user switches apps or locks phone
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && store.getState().ar.active) {
      stopAR(true);
    }
  });

  return {
    isSupported,
    startAR,
    stopAR,
    toggleAR
  };
}
