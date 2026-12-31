/**
 * Offline Web Audio API synthesizer:
 *  - Delicate Liquid-Glass tap chimes & shooting-star sparkle (preserved as loved)
 *  - Serene, Debussy "Clair de Lune"-inspired Db major felt-piano nocturne BGM
 *    with procedural stereo hall reverb (zero external audio files, 100% offline).
 * Default OFF until toggled by user gesture (autoplay-safe on iOS/desktop).
 */

export function createSoundEngine() {
  let ctx = null;
  let masterGain = null;
  let compressor = null;
  let bgmGain = null;
  let bgmBus = null;
  let chimeBus = null;
  let dropletRevBus = null;
  let unlockAudioEl = null;
  let recoveryListenersBound = false;
  let enabled = false;
  let musicBoxEnabled = false;
  let volume = 0.45;

  // Inline 1-sample silent WAV data URI (100% offline) to switch iOS WebKit into Playback audio session
  const SILENT_WAV_URI = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

  // Lookahead scheduler state for the nocturne BGM
  let schedulerTimer = null;
  let nextLoopStartTime = 0;
  let eventIndex = 0;

  // C Lydian / luminous pentatonic frequencies (Hz) for celestial tap chimes
  const GLASS_SCALE = [523.25, 587.33, 659.25, 783.99, 880.0, 987.77, 1174.66, 1318.51];

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  /**
   * Build an impressionistic ~56-second Db major nocturne (inspired by Clair de Lune).
   * Each entry: [timeSec, midiNote, durationSec, velocity]
   */
  const LOOP_DURATION = 56.0;
  const NOCTURNE_EVENTS = (() => {
    const ev = [];
    const note = (t, m, d, v) => ev.push([t, m, d, v]);
    const chord = (t, notes, d, v, spread = 0.055) => {
      for (let i = 0; i < notes.length; i++) {
        note(t + i * spread, notes[i], d, v * (i === notes.length - 1 ? 1.08 : 0.88));
      }
    };
    const arp = (tStart, notes, step, dur, velBase) => {
      for (let i = 0; i < notes.length; i++) {
        const contour = 0.84 + 0.24 * Math.sin((i / Math.max(1, notes.length - 1)) * Math.PI);
        note(tStart + i * step, notes[i], dur, velBase * contour);
      }
    };

    // === Section A: Hushed opening chords & tender descending thirds (0s - 20s) ===
    // Bar 1: Dbmaj7 (whispered high luminous third F5-Ab5)
    chord(0.2, [56, 61, 65, 68], 4.8, 0.34, 0.07);
    note(1.1, 77, 3.6, 0.40); // F5
    note(1.14, 80, 3.6, 0.38); // Ab5
    note(3.2, 73, 3.4, 0.34); // Db5
    note(3.23, 77, 3.4, 0.32); // F5

    // Bar 2: Bbm7 -> delicate sigh
    chord(5.2, [46, 53, 58, 61], 4.6, 0.31, 0.07);
    note(6.0, 75, 3.2, 0.38); // Eb5
    note(6.03, 78, 3.2, 0.34); // Gb5
    note(8.1, 73, 2.8, 0.33); // Db5
    note(8.13, 77, 2.8, 0.30); // F5

    // Bar 3: Gbmaj7
    chord(10.2, [42, 49, 54, 58], 4.8, 0.32, 0.08);
    note(10.9, 73, 3.2, 0.37); // Db5
    note(10.94, 70, 3.2, 0.30); // Bb4
    note(12.8, 72, 2.9, 0.34); // C5
    note(12.84, 75, 2.9, 0.31); // Eb5
    note(14.3, 68, 2.8, 0.28); // Ab4

    // Bar 4: Ebm7 -> Ab9sus4 (floating pause)
    chord(15.2, [51, 58, 61, 66], 3.2, 0.29, 0.06);
    note(16.2, 70, 2.6, 0.34); // Bb4
    note(16.23, 73, 2.6, 0.32); // Db5
    chord(17.8, [44, 51, 56, 61, 63], 3.8, 0.30, 0.07);
    note(18.6, 72, 3.0, 0.35); // C5
    note(19.6, 68, 2.6, 0.28); // Ab4

    // === Section B: Flowing moonlit arpeggios (21s - 41s) ===
    // Dbmaj9
    arp(21.2, [49, 56, 61, 65, 68, 73, 68, 65, 61], 0.44, 3.8, 0.27);
    note(22.1, 77, 3.8, 0.40); // F5
    note(23.9, 80, 3.4, 0.42); // Ab5
    note(25.1, 77, 2.8, 0.34); // F5

    // Bbm9
    arp(26.0, [46, 53, 58, 61, 65, 68, 65, 61, 58], 0.44, 3.8, 0.26);
    note(26.8, 75, 3.2, 0.39); // Eb5
    note(28.5, 73, 3.2, 0.36); // Db5
    note(29.8, 70, 2.8, 0.32); // Bb4

    // Gbmaj7
    arp(30.8, [42, 49, 54, 58, 61, 65, 61, 58, 54], 0.44, 4.0, 0.26);
    note(31.6, 78, 3.4, 0.40); // Gb5
    note(33.2, 77, 3.0, 0.36); // F5
    note(34.5, 73, 3.2, 0.34); // Db5

    // Ebm9 -> Ab7sus4 -> Ab7
    arp(35.6, [51, 58, 61, 65, 66, 70], 0.44, 3.6, 0.26);
    note(36.4, 75, 3.2, 0.38); // Eb5
    note(37.7, 73, 2.8, 0.34); // Db5
    arp(38.4, [44, 51, 56, 61, 63, 68], 0.46, 4.0, 0.26);
    note(39.4, 72, 3.6, 0.37); // C5
    note(40.9, 68, 3.0, 0.30); // Ab4

    // === Section C: Dreamy high return & peaceful resolution (42s - 56s) ===
    chord(42.2, [49, 56, 61, 65], 4.8, 0.28, 0.09);
    note(43.0, 82, 3.8, 0.34); // Bb5
    note(43.05, 77, 3.8, 0.30); // F5
    note(45.2, 80, 3.6, 0.33); // Ab5
    note(45.25, 75, 3.6, 0.29); // Eb5

    chord(47.4, [42, 49, 54, 61], 4.6, 0.26, 0.09);
    note(48.1, 77, 3.4, 0.32); // F5
    note(48.14, 73, 3.4, 0.28); // Db5
    note(49.8, 75, 3.2, 0.29); // Eb5
    note(49.84, 70, 3.2, 0.25); // Bb4

    // Final warm sustained Dbmaj9 fading into moonlit silence
    chord(51.4, [49, 56, 61, 63, 65, 68], 5.6, 0.27, 0.14);
    note(52.8, 77, 4.6, 0.28); // F5
    note(52.86, 73, 4.6, 0.24); // Db5

    ev.sort((a, b) => a[0] - b[0]);
    return ev;
  })();

  /**
   * Generate a silky 2.8-second procedural stereo concert hall impulse response.
   */
  function createHallImpulse(audioCtx, durationSec = 2.8, decay = 2.6) {
    const rate = audioCtx.sampleRate;
    const len = Math.floor(rate * durationSec);
    const buffer = audioCtx.createBuffer(2, len, rate);

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        // Gentle pre-delay ramp + natural exponential hall tail
        const pre = i < rate * 0.028 ? i / (rate * 0.028) : 1;
        const env = pre * Math.pow(1 - t, decay);
        const white = Math.random() * 2 - 1;
        // Simple smoothing lowpass for silky dark moonlit warmth
        lp = lp + (white - lp) * 0.18;
        data[i] = lp * env * 0.85;
      }
    }
    return buffer;
  }

  function activatePlaybackSession() {
    // iOS 17+ Safari Audio Session API: bypass hardware Silent/Mute switch
    try {
      if (typeof navigator !== 'undefined' && navigator.audioSession) {
        navigator.audioSession.type = 'playback';
      }
    } catch {
      // ignore if unsupported or disallowed
    }

    // iOS 15/16+ WebKit fallback: trigger an inline silent <audio> inside user gesture
    try {
      if (typeof document !== 'undefined') {
        if (!unlockAudioEl) {
          unlockAudioEl = document.createElement('audio');
          unlockAudioEl.src = SILENT_WAV_URI;
          unlockAudioEl.preload = 'auto';
          unlockAudioEl.playsInline = true;
          unlockAudioEl.setAttribute('playsinline', '');
          unlockAudioEl.loop = false;
          unlockAudioEl.volume = 0.01;
        }
        const p = unlockAudioEl.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
    } catch {
      // ignore
    }
  }

  function syncRunningGains() {
    if (!ctx || !masterGain || !bgmGain) return;
    const now = ctx.currentTime;
    if (enabled || musicBoxEnabled) {
      try {
        masterGain.gain.cancelScheduledValues(now);
        bgmGain.gain.cancelScheduledValues(now);
      } catch {
        // ignore
      }
      masterGain.gain.setTargetAtTime(Math.max(0.0001, volume), now, 0.14);
      bgmGain.gain.setTargetAtTime(enabled ? 0.95 : 0.0001, now, 0.22);
      if (enabled) {
        if (nextLoopStartTime < now - 1.0) {
          nextLoopStartTime = now + 0.05;
          eventIndex = 0;
        }
        scheduleNocturne();
      }
    }
  }

  function unlockContext() {
    activatePlaybackSession();
    if (!ctx) return;

    // Synchronous 1-sample silent buffer playback inside the tap gesture unlocks WebKit Web Audio
    try {
      const buf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // ignore
    }

    if (ctx.state !== 'running') {
      try {
        const res = ctx.resume();
        if (res && typeof res.then === 'function') {
          res.then(() => {
            if (ctx && ctx.state === 'running') {
              syncRunningGains();
            }
          }).catch(() => {});
        }
      } catch {
        // ignore
      }
    }
  }

  function bindRecoveryListeners() {
    if (recoveryListenersBound || typeof window === 'undefined') return;
    recoveryListenersBound = true;

    const recoverIfNeeded = () => {
      if ((enabled || musicBoxEnabled) && ctx && ctx.state !== 'running') {
        unlockContext();
      }
    };

    window.addEventListener('touchend', recoverIfNeeded, { passive: true });
    window.addEventListener('pointerdown', recoverIfNeeded, { passive: true });
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) recoverIfNeeded();
      });
    }
  }

  function ensureContext() {
    if (ctx) return true;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    try {
      ctx = new AudioCtx();
    } catch {
      return false;
    }

    // Gentle limiter/compressor prevents clipping while keeping felt piano audible on phone speakers
    masterGain = ctx.createGain();
    masterGain.gain.value = 0.0001;
    try {
      compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.008;
      compressor.release.value = 0.25;
      masterGain.connect(compressor);
      compressor.connect(ctx.destination);
    } catch {
      masterGain.connect(ctx.destination);
    }

    // Subtle glass shimmer delay bus shared by selection chimes & meteor glints
    chimeBus = ctx.createGain();
    chimeBus.gain.value = 1.0;
    chimeBus.connect(masterGain);

    const delay = ctx.createDelay(1.0);
    delay.delayTime.value = 0.32;
    const fb = ctx.createGain();
    fb.gain.value = 0.28;
    const damp = ctx.createBiquadFilter();
    damp.type = 'lowpass';
    damp.frequency.value = 2300;
    const wet = ctx.createGain();
    wet.gain.value = 0.32;

    chimeBus.connect(delay);
    delay.connect(damp);
    damp.connect(fb);
    fb.connect(delay);
    damp.connect(wet);
    wet.connect(masterGain);

    // Moonlit felt-piano BGM bus with stereo concert hall reverb
    bgmGain = ctx.createGain();
    bgmGain.gain.value = 0.0001;
    bgmGain.connect(masterGain);

    bgmBus = ctx.createGain();
    bgmBus.gain.value = 0.92;

    const dryGain = ctx.createGain();
    dryGain.gain.value = 0.72;
    bgmBus.connect(dryGain);
    dryGain.connect(bgmGain);

    try {
      const reverb = ctx.createConvolver();
      reverb.buffer = createHallImpulse(ctx, 2.8, 2.6);
      const revWet = ctx.createGain();
      revWet.gain.value = 0.52;
      bgmBus.connect(reverb);
      reverb.connect(revWet);
      revWet.connect(bgmGain);

      // Dedicated wet send so shooting-star high piano notes bloom softly in the hall reverb tail
      dropletRevBus = ctx.createGain();
      dropletRevBus.gain.value = 0.62;
      dropletRevBus.connect(reverb);
    } catch {
      // Fallback dry-only if ConvolverNode is unavailable
    }

    ctx.addEventListener('statechange', () => {
      if (ctx && ctx.state === 'running' && (enabled || musicBoxEnabled)) {
        syncRunningGains();
      }
    });
    bindRecoveryListeners();

    return true;
  }

  /**
   * Intimate warm felt-piano note synthesis with soft hammer envelope.
   */
  function playFeltPianoNote(midiNote, startTime, durationSec, velocity) {
    if (!ctx || !bgmBus) return;
    const freq = midiToFreq(midiNote);
    const amp = velocity * 0.25;

    const noteGain = ctx.createGain();
    noteGain.gain.setValueAtTime(0.0001, startTime);
    noteGain.gain.linearRampToValueAtTime(amp, startTime + 0.022);
    noteGain.gain.exponentialRampToValueAtTime(amp * 0.42, startTime + 0.38);
    noteGain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const openCut = Math.min(3600, freq * 4.0);
    const warmCut = Math.min(1350, freq * 1.6);
    filter.frequency.setValueAtTime(openCut, startTime);
    filter.frequency.exponentialRampToValueAtTime(Math.max(180, warmCut), startTime + Math.min(1.4, durationSec * 0.55));
    filter.Q.value = 0.55;

    // 1. Warm fundamental sine
    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, startTime);
    osc1.connect(filter);

    // 2. Softly detuned triangle for acoustic string warmth
    const osc2 = ctx.createOscillator();
    const g2 = ctx.createGain();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq, startTime);
    osc2.detune.setValueAtTime(1.8, startTime);
    g2.gain.value = 0.24;
    osc2.connect(g2);
    g2.connect(filter);

    // 3. Delicate decaying 2nd harmonic
    const osc3 = ctx.createOscillator();
    const g3 = ctx.createGain();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(freq * 2, startTime);
    g3.gain.setValueAtTime(0.11, startTime);
    g3.gain.exponentialRampToValueAtTime(0.0001, startTime + Math.min(1.1, durationSec * 0.42));
    osc3.connect(g3);
    g3.connect(filter);

    filter.connect(noteGain);
    noteGain.connect(bgmBus);

    const stopTime = startTime + durationSec + 0.08;
    osc1.start(startTime);
    osc2.start(startTime);
    osc3.start(startTime);
    osc1.stop(stopTime);
    osc2.stop(stopTime);
    osc3.stop(stopTime);
  }

  function scheduleNocturne() {
    if (!enabled || !ctx) return;
    if (ctx.state !== 'running') return;
    const lookAhead = 0.55;
    const now = ctx.currentTime;

    while (eventIndex < NOCTURNE_EVENTS.length) {
      const [offset, midi, dur, vel] = NOCTURNE_EVENTS[eventIndex];
      const scheduledTime = nextLoopStartTime + offset;
      if (scheduledTime > now + lookAhead) break;
      if (scheduledTime >= now - 0.12) {
        // Gentle human rubato micro-timing & velocity breathing
        const jitter = (Math.random() - 0.5) * 0.022;
        const velBreath = vel * (0.94 + Math.random() * 0.12);
        playFeltPianoNote(midi, Math.max(now + 0.01, scheduledTime + jitter), dur, velBreath);
      }
      eventIndex++;
    }

    if (eventIndex >= NOCTURNE_EVENTS.length && now + lookAhead >= nextLoopStartTime + LOOP_DURATION) {
      nextLoopStartTime += LOOP_DURATION;
      eventIndex = 0;
    }
  }

  function startNocturne() {
    stopNocturne();
    if (!ctx) return;
    nextLoopStartTime = ctx.currentTime + 0.04;
    eventIndex = 0;
    scheduleNocturne();
    schedulerTimer = setInterval(scheduleNocturne, 200);
  }

  function stopNocturne() {
    if (schedulerTimer !== null) {
      clearInterval(schedulerTimer);
      schedulerTimer = null;
    }
  }

  function playGlassTone(freq, delaySec, durationSec, peakGain, harmonicRatio = 2.76) {
    if (!ctx || !chimeBus) return;
    const t0 = ctx.currentTime + delaySec;

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peakGain, t0 + 0.018);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + durationSec);
    osc.connect(g);
    g.connect(chimeBus);
    osc.start(t0);
    osc.stop(t0 + durationSec + 0.05);

    const over = ctx.createOscillator();
    const og = ctx.createGain();
    over.type = 'sine';
    over.frequency.setValueAtTime(freq * harmonicRatio, t0);
    og.gain.setValueAtTime(0.0001, t0);
    og.gain.linearRampToValueAtTime(peakGain * 0.19, t0 + 0.008);
    og.gain.exponentialRampToValueAtTime(0.0001, t0 + durationSec * 0.42);
    over.connect(og);
    og.connect(chimeBus);
    over.start(t0);
    over.stop(t0 + durationSec * 0.48 + 0.04);
  }

  function setEnabled(nextEnabled) {
    enabled = Boolean(nextEnabled);
    if (enabled) {
      activatePlaybackSession();
      if (!ensureContext()) {
        enabled = false;
        return false;
      }
      // Must unlock synchronously inside the user tap gesture for iOS Safari
      unlockContext();
      const now = ctx.currentTime;
      masterGain.gain.setTargetAtTime(Math.max(0.0001, volume), now, 0.14);
      bgmGain.gain.setTargetAtTime(0.95, now, 0.22);
      startNocturne();
      // Soft immediate confirmation chime so mobile users hear feedback right away
      playGlassTone(587.33, 0.02, 1.3, 0.045, 2.0);
    } else {
      stopNocturne();
      if (ctx && masterGain) {
        const now = ctx.currentTime;
        bgmGain.gain.setTargetAtTime(0.0001, now, 0.22);
        if (!musicBoxEnabled) {
          masterGain.gain.setTargetAtTime(0.0001, now, 0.28);
        }
      }
    }
    return enabled;
  }

  function setMusicBoxEnabled(nextOn) {
    musicBoxEnabled = Boolean(nextOn);
    if (musicBoxEnabled) {
      activatePlaybackSession();
      if (!ensureContext()) {
        musicBoxEnabled = false;
        return false;
      }
      unlockContext();
      const now = ctx.currentTime;
      masterGain.gain.setTargetAtTime(Math.max(0.0001, volume), now, 0.14);
      if (!enabled) {
        bgmGain.gain.setTargetAtTime(0.0001, now, 0.18);
      }
      // Single delicate confirmation music-box tone
      playMusicBoxNote({ mag: 0.5, sp: 'A', yNorm: 0.62, isPlanet: false });
    } else if (ctx && masterGain && !enabled) {
      masterGain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.28);
    }
    return musicBoxEnabled;
  }

  // Db major pentatonic across 3 octaves (harmonizes naturally with the Clair de Lune nocturne)
  const MUSIC_BOX_MIDI = [49, 51, 53, 56, 58, 61, 63, 65, 68, 70, 73, 75, 77, 80, 82, 85];

  function playMusicBoxNote({ mag = 2.0, sp = 'G', yNorm = 0.5, isPlanet = false } = {}) {
    if (!musicBoxEnabled || !ctx || !chimeBus) return;
    if (ctx.state !== 'running') return;

    const clampedY = Math.max(0, Math.min(1, yNorm));
    const idx = Math.min(MUSIC_BOX_MIDI.length - 1, Math.floor(clampedY * MUSIC_BOX_MIDI.length));
    const freq = midiToFreq(MUSIC_BOX_MIDI[idx]);
    const normBright = Math.max(0, Math.min(1, (6.4 - mag) / 7.4));
    const peakGain = 0.012 + Math.pow(normBright, 1.35) * 0.052;
    const sustainDur = 1.05 + normBright * 1.65;
    const t0 = ctx.currentTime + 0.005;

    const spChar = String(sp || 'G').trim().charAt(0).toUpperCase();
    const isCool = !isPlanet && (spChar === 'O' || spChar === 'B' || spChar === 'A');
    const isWarm = isPlanet || spChar === 'K' || spChar === 'M';

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(peakGain, t0 + (isWarm ? 0.018 : 0.006));
    env.gain.exponentialRampToValueAtTime(peakGain * 0.34, t0 + 0.24);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + sustainDur);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(isCool ? 7200 : isWarm ? 2400 : 4800, t0);
    filter.frequency.exponentialRampToValueAtTime(isWarm ? 900 : 2100, t0 + Math.min(1.2, sustainDur * 0.6));
    filter.Q.value = 0.6;

    const osc1 = ctx.createOscillator();
    osc1.type = isWarm ? 'triangle' : 'sine';
    osc1.frequency.setValueAtTime(freq, t0);
    osc1.connect(filter);

    const osc2 = ctx.createOscillator();
    const g2 = ctx.createGain();
    osc2.type = 'sine';
    // Cool stars -> crystalline celesta bell (3.005x); F/G -> glass harp (2.0x); warm/planets -> gentle octave
    osc2.frequency.setValueAtTime(freq * (isCool ? 3.005 : 2.0), t0);
    g2.gain.setValueAtTime(isCool ? 0.22 : isWarm ? 0.14 : 0.18, t0);
    g2.gain.exponentialRampToValueAtTime(0.0001, t0 + sustainDur * (isCool ? 0.55 : 0.45));
    osc2.connect(g2);
    g2.connect(filter);

    filter.connect(env);
    env.connect(chimeBus);
    if (dropletRevBus) env.connect(dropletRevBus);

    const stopTime = t0 + sustainDur + 0.06;
    osc1.start(t0);
    osc2.start(t0);
    osc1.stop(stopTime);
    osc2.stop(stopTime);
  }

  function setVolume(vol01) {
    volume = Math.max(0, Math.min(1, vol01));
    if (ctx && masterGain && (enabled || musicBoxEnabled)) {
      masterGain.gain.setTargetAtTime(Math.max(0.0001, volume), ctx.currentTime, 0.08);
    }
  }

  function hashPick(str) {
    let h = 0;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
      h = (h * 31 + s.charCodeAt(i)) >>> 0;
    }
    return h;
  }

  function playSelectionChime(selection, catalog) {
    if (!enabled || !ctx || !selection) return;
    if (ctx.state !== 'running') unlockContext();

    const idx = hashPick(selection.id) % (GLASS_SCALE.length - 2);
    const root = GLASS_SCALE[idx];

    if (selection.type === 'star') {
      const star = catalog && catalog.starById ? catalog.starById.get(selection.id) : null;
      const brightFactor = star ? Math.max(0.65, Math.min(1.25, 1.15 - star.mag * 0.08)) : 1.0;
      playGlassTone(root, 0, 1.45, 0.072 * brightFactor, 2.76);
    } else if (selection.type === 'constellation') {
      playGlassTone(root * 0.75, 0, 1.55, 0.055, 2.0);
      playGlassTone(GLASS_SCALE[idx + 2], 0.11, 1.7, 0.048, 2.76);
    } else if (selection.type === 'nebula') {
      playGlassTone(root * 0.5, 0, 2.4, 0.052, 2.0);
      playGlassTone(root * 0.75, 0.08, 2.6, 0.042, 3.0);
    } else if (selection.type === 'moon' || selection.type === 'planet' || selection.type === 'sun') {
      playGlassTone(root * 0.5, 0, 1.9, 0.068, 1.5);
      playGlassTone(root, 0.09, 1.6, 0.040, 2.76);
    }
  }

  /**
   * Crisp, crystalline high-register concert-piano bounce with lush sustain-pedal tail,
   * pitched in Db major upper octave (F6–Eb7) to harmonize seamlessly with the nocturne BGM.
   */
  function playMeteorSparkle() {
    if (!enabled || !ctx || !chimeBus) return;
    if (ctx.state !== 'running') return;

    // Db major upper-register notes: F6, Ab6, Bb6, Db7, Eb7
    const highPianoScale = [1396.91, 1661.22, 1864.66, 2217.46, 2489.02];
    const idx = Math.floor(Math.random() * (highPianoScale.length - 1));
    const f1 = highPianoScale[idx];
    const f2 = highPianoScale[idx + 1];
    const t0 = ctx.currentTime;

    function triggerHighPianoNote(freq, startTime, sustainDur, peakGain) {
      const noteEnv = ctx.createGain();
      noteEnv.gain.setValueAtTime(0.0001, startTime);
      // Fast crisp hard-hammer strike -> quick drop -> long singing sustain tail
      noteEnv.gain.linearRampToValueAtTime(peakGain, startTime + 0.003);
      noteEnv.gain.exponentialRampToValueAtTime(peakGain * 0.36, startTime + 0.14);
      noteEnv.gain.exponentialRampToValueAtTime(0.0001, startTime + sustainDur);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(8500, startTime);
      filter.frequency.exponentialRampToValueAtTime(3200, startTime + 0.45);
      filter.Q.value = 0.7;

      // 1. Pure fundamental sine
      const p1 = ctx.createOscillator();
      p1.type = 'sine';
      p1.frequency.setValueAtTime(freq, startTime);
      p1.connect(filter);

      // 2. Crisp detuned triangle for bright concert-grand core
      const p2 = ctx.createOscillator();
      const g2 = ctx.createGain();
      p2.type = 'triangle';
      p2.frequency.setValueAtTime(freq, startTime);
      p2.detune.setValueAtTime(2.0, startTime);
      g2.gain.value = 0.36;
      p2.connect(g2);
      g2.connect(filter);

      // 3. Slightly inharmonic 2nd partial (2.002x) for shimmering treble decay
      const p3 = ctx.createOscillator();
      const g3 = ctx.createGain();
      p3.type = 'sine';
      p3.frequency.setValueAtTime(freq * 2.002, startTime);
      g3.gain.setValueAtTime(0.24, startTime);
      g3.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.65);
      p3.connect(g3);
      g3.connect(filter);

      // 4. Stiff-string metallic hammer ping (3.015x) decaying briskly
      const p4 = ctx.createOscillator();
      const g4 = ctx.createGain();
      p4.type = 'sine';
      p4.frequency.setValueAtTime(freq * 3.015, startTime);
      g4.gain.setValueAtTime(0.14, startTime);
      g4.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.18);
      p4.connect(g4);
      g4.connect(filter);

      filter.connect(noteEnv);
      noteEnv.connect(chimeBus);
      if (dropletRevBus) noteEnv.connect(dropletRevBus);

      const stopTime = startTime + sustainDur + 0.06;
      p1.start(startTime);
      p2.start(startTime);
      p3.start(startTime);
      p4.start(startTime);
      p1.stop(stopTime);
      p2.stop(stopTime);
      p3.stop(stopTime);
      p4.stop(stopTime);
    }

    // Subtle primary high note + light sparkling rebound tucked softly behind the BGM
    triggerHighPianoNote(f1, t0, 2.55, 0.022);
    triggerHighPianoNote(f2, t0 + 0.095, 3.05, 0.014);
  }

  return {
    setEnabled,
    setMusicBoxEnabled,
    setVolume,
    playSelectionChime,
    playMeteorSparkle,
    playMusicBoxNote,
    isEnabled: () => enabled,
    isMusicBoxEnabled: () => musicBoxEnabled
  };
}
