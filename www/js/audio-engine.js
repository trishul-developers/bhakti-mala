/**
 * Bhakti Mala — Procedural Web Audio API Sacred Sound Engine
 * 100% offline, zero external libraries or audio files.
 *
 * Features:
 * - Single persistent AudioContext({ latencyHint: 'interactive' }) with master GainNode,
 *   DynamicsCompressorNode, and lightweight feedback-delay temple ambience bus (wet: 0.12, delay: 0.085s, fb: 0.22)
 * - 3-layer organic bead-click synthesis (45-90ms) with material-tuned dual bandpass resonators
 *   and anti-robotic humanization (±2.5% freq, ±5% Q, ±6% gain, 0.5-1.8ms attack jitter)
 * - Kansa bell-metal quarter chime (1046.5Hz + 2888Hz inharmonic partial, 900ms decay)
 * - 5-partial bronze Temple Ghanta / Singing Bowl (f0 = 293.7Hz, ratios 1.0, 2.0, 2.756, 4.07, 5.404, 0.6Hz LFO, 3.8s)
 * - Warm resonant additive 136.1Hz Om harmonic swell with A -> U -> M formant glide
 * - Continuous 3-oscillator Sa-Pa-Sa Tanpura drone (C3, C#3, D3, G2) with staggered jawari LFOs and 1.5s fade-in/out
 * - Clean suspend/resume/destroy lifecycle + defensive guards for headless environments
 */

const BEAD_ACOUSTIC_PROFILES = {
  rudraksha: {
    f1: 680,
    q1: 8.5,
    g1: 0.85,
    f2: 1420,
    q2: 10.5,
    g2: 0.55,
    transientHp: 1100,
    transientGain: 0.38,
    duration: 0.064,
    bodyMix: 0.24,
  },
  tulsi: {
    f1: 920,
    q1: 11.0,
    g1: 0.82,
    f2: 2150,
    q2: 13.0,
    g2: 0.62,
    transientHp: 1800,
    transientGain: 0.42,
    duration: 0.052,
    bodyMix: 0.28,
  },
  chandan: {
    f1: 540,
    q1: 9.0,
    g1: 0.88,
    f2: 1180,
    q2: 11.0,
    g2: 0.52,
    transientHp: 900,
    transientGain: 0.34,
    duration: 0.070,
    bodyMix: 0.30,
  },
  sphatik: {
    f1: 2850,
    q1: 22.0,
    g1: 0.78,
    f2: 5400,
    q2: 22.0,
    g2: 0.58,
    transientHp: 3200,
    transientGain: 0.36,
    duration: 0.088,
    bodyMix: 0.38,
  },
  kamal_gatta: {
    f1: 610,
    q1: 10.0,
    g1: 0.86,
    f2: 1290,
    q2: 12.0,
    g2: 0.54,
    transientHp: 1050,
    transientGain: 0.36,
    duration: 0.058,
    bodyMix: 0.26,
  },
};

const SHRUTI_FREQS = {
  G2: 98.0,
  C3: 130.8128,
  'C#3': 138.5913,
  D3: 146.8324,
};

const GHANTA_F0 = 293.7;
const GHANTA_PARTIALS = [
  { ratio: 1.0, gain: 0.42, decay: 3.8 },
  { ratio: 2.0, gain: 0.26, decay: 3.1 },
  { ratio: 2.756, gain: 0.17, decay: 2.4 },
  { ratio: 4.07, gain: 0.10, decay: 1.75 },
  { ratio: 5.404, gain: 0.06, decay: 1.25 },
];

function getAudioContextCtor() {
  if (typeof globalThis !== 'undefined') {
    return globalThis.AudioContext || globalThis.webkitAudioContext || null;
  }
  if (typeof window !== 'undefined') {
    return window.AudioContext || window.webkitAudioContext || null;
  }
  return null;
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function jitter(factor) {
  return 1 + (Math.random() * 2 - 1) * factor;
}

const BG_SAMPLE_IDS = new Set([
  'bell_bg',
  'om_bg',
  'bg_shiva_vocal',
  'bg_gayatri',
  'bg_mahamrityunjaya',
  'bg_guru_stotram',
  'bg_singing_bowl',
  'bg_samaveda',
  'bg_bansuri',
]);

export class SacredAudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.compressor = null;
    this.dryBus = null;
    this.tapBus = null;
    this.bgBus = null;
    this.bgDuckGain = null;
    this.focusGain = null;
    this.speakerHpf = null;
    this.ambienceSend = null;
    this.ambienceDelay = null;
    this.ambienceFeedback = null;
    this.ambienceFilter = null;
    this.noiseBuffer = null;

    this.config = {
      soundMode: 'bead', // 'bead' | 'om' | 'bell' | 'bowl' | 'silent'
      volume: 0.78,
      bgVolume: 0.65,
      beadMaterial: 'rudraksha',
      droneEnabled: false,
      droneShruti: 'bell_bg',
    };

    // Active Tanpura / BG soundtrack state
    this._droneNodes = null;
    this._droneStopTimer = null;
    this._pendingDroneCleanup = null;
    this._focusState = 'gain';
    this._wasDroneBeforeFocusLoss = false;

    // Active voice/sample references for gentle voice-stealing on rapid taps
    this._activeOmVoice = null;
    this._activeVoiceSample = null;
    this._activeBellVoices = [];
    this._rawBuffers = new Map();
    this._sampleBuffers = new Map();
    this._sampleLoading = new Map();
    this._bgSampleRequestId = 0;

    // 15s idle AudioContext auto-suspend timer (releases Android Audio HAL when quiet)
    this._idleSuspendTimer = null;

    this.isSuspended = false;
    this.isDestroyed = false;
  }

  _clearIdleSuspend() {
    if (this._idleSuspendTimer !== null) {
      clearTimeout(this._idleSuspendTimer);
      this._idleSuspendTimer = null;
    }
  }

  _scheduleIdleSuspend(delayMs = 15000) {
    this._clearIdleSuspend();
    if (this.isDestroyed || this.config.droneEnabled || this._droneNodes) return;
    this._idleSuspendTimer = setTimeout(() => {
      this._idleSuspendTimer = null;
      if (
        !this.isDestroyed &&
        !this.config.droneEnabled &&
        !this._droneNodes &&
        this.ctx &&
        this.ctx.state === 'running' &&
        typeof this.ctx.suspend === 'function'
      ) {
        const p = this.ctx.suspend();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
    }, delayMs);
  }

  _ensureContextRunning() {
    if (this.ctx && this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
      const p = this.ctx.resume();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
  }

  // ---------------------------------------------------------------------------
  // Context Unlock & Master Signal Chain
  // ---------------------------------------------------------------------------

  unlock() {
    if (this.isDestroyed) return false;
    const AudioCtx = getAudioContextCtor();
    if (!AudioCtx) return false;

    try {
      if (!this.ctx) {
        this.ctx = new AudioCtx({ latencyHint: 'interactive' });
        this._buildMasterBus();
        this._buildNoiseBuffer();
      }

      if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
        const p = this.ctx.resume();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }

      this.isSuspended = false;

      if (this.config.droneEnabled && !this._droneNodes) {
        this._startDroneNodes(this.config.droneShruti);
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  _safeHoldParam(param, now) {
    if (!param) return 0.0001;
    try {
      if (typeof param.cancelAndHoldAtTime === 'function') {
        param.cancelAndHoldAtTime(now);
      } else {
        param.cancelScheduledValues(now);
        param.setValueAtTime(Math.max(0.0001, param.value || 0.0001), now);
      }
    } catch (_) {}
    return Math.max(0.0001, param.value || 0.0001);
  }

  _buildMasterBus() {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.setValueAtTime(1.0, now);

    this.focusGain = ctx.createGain();
    this.focusGain.gain.setValueAtTime(this._focusState === 'duck' ? 0.25 : this._focusState === 'loss' ? 0.0 : 1.0, now);

    // Smartphone speaker protection: 105 Hz HPF
    this.speakerHpf = ctx.createBiquadFilter();
    this.speakerHpf.type = 'highpass';
    this.speakerHpf.frequency.setValueAtTime(105, now);

    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.setValueAtTime(-14, now);
    this.compressor.knee.setValueAtTime(18, now);
    this.compressor.ratio.setValueAtTime(4, now);
    this.compressor.attack.setValueAtTime(0.003, now);
    this.compressor.release.setValueAtTime(0.18, now);

    // Independent Tap bus (aliased to dryBus for legacy synth routing)
    this.tapBus = ctx.createGain();
    this.tapBus.gain.setValueAtTime(this._effectiveVolume(), now);
    this.dryBus = this.tapBus;

    // Independent BG Music / Drone bus (unaffected by Silent tap mode!)
    this.bgBus = ctx.createGain();
    this.bgBus.gain.setValueAtTime(this._effectiveBgVolume(), now);

    this.bgDuckGain = ctx.createGain();
    this.bgDuckGain.gain.setValueAtTime(1.0, now);

    // Lightweight feedback-delay temple ambience bus (wet: 0.12, delayTime: 0.085s, feedback: 0.22)
    this.ambienceSend = ctx.createGain();
    this.ambienceSend.gain.setValueAtTime(0.12, now);

    this.ambienceDelay = ctx.createDelay(0.5);
    this.ambienceDelay.delayTime.setValueAtTime(0.085, now);

    this.ambienceFilter = ctx.createBiquadFilter();
    this.ambienceFilter.type = 'lowpass';
    this.ambienceFilter.frequency.setValueAtTime(3200, now);

    this.ambienceFeedback = ctx.createGain();
    this.ambienceFeedback.gain.setValueAtTime(0.22, now);

    // Tap bus -> compressor + temple ambience
    this.tapBus.connect(this.compressor);
    this.tapBus.connect(this.ambienceSend);
    this.ambienceSend.connect(this.ambienceDelay);
    this.ambienceDelay.connect(this.ambienceFilter);
    this.ambienceFilter.connect(this.ambienceFeedback);
    this.ambienceFeedback.connect(this.ambienceDelay);
    this.ambienceFilter.connect(this.compressor);

    // BG bus -> milestone ducking -> compressor
    this.bgBus.connect(this.bgDuckGain);
    this.bgDuckGain.connect(this.compressor);

    // Output stage: compressor -> speakerHpf -> focusGain -> masterGain -> destination
    this.compressor.connect(this.speakerHpf);
    this.speakerHpf.connect(this.focusGain);
    this.focusGain.connect(this.masterGain);
    this.masterGain.connect(ctx.destination);
  }

  _buildNoiseBuffer() {
    const ctx = this.ctx;
    if (!ctx || typeof ctx.createBuffer !== 'function') return;
    const sampleRate = ctx.sampleRate || 44100;
    const length = Math.max(1, Math.floor(sampleRate * 0.12));
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
  }

  _effectiveVolume() {
    if (this.config.soundMode === 'silent' || this.config.soundMode === 'mute') {
      return 0;
    }
    return clamp(Number(this.config.volume) || 0, 0, 1);
  }

  _effectiveBgVolume() {
    return clamp(Number(this.config.bgVolume ?? 0.65), 0, 1);
  }

  _isMuted() {
    return (
      this.isDestroyed ||
      this.isSuspended ||
      this.config.soundMode === 'silent' ||
      this.config.soundMode === 'mute' ||
      this.config.volume <= 0.001
    );
  }

  // ---------------------------------------------------------------------------
  // Configuration & Android AudioFocus
  // ---------------------------------------------------------------------------

  setConfig({ soundMode, volume, bgVolume, beadMaterial, droneEnabled, droneShruti } = {}) {
    if (soundMode !== undefined) {
      this.config.soundMode = soundMode;
    }
    if (volume !== undefined && Number.isFinite(Number(volume))) {
      this.config.volume = clamp(Number(volume), 0, 1);
    }
    if (bgVolume !== undefined && Number.isFinite(Number(bgVolume))) {
      this.config.bgVolume = clamp(Number(bgVolume), 0, 1);
    }
    if (beadMaterial !== undefined && BEAD_ACOUSTIC_PROFILES[beadMaterial]) {
      this.config.beadMaterial = beadMaterial;
    }

    if (this.ctx) {
      const now = this.ctx.currentTime;
      if (this.tapBus) {
        this.tapBus.gain.setTargetAtTime(this._effectiveVolume(), now, 0.025);
      }
      if (this.bgBus) {
        this.bgBus.gain.setTargetAtTime(this._effectiveBgVolume(), now, 0.04);
      }
    }

    const nextDroneEnabled = droneEnabled !== undefined ? Boolean(droneEnabled) : this.config.droneEnabled;
    const nextShruti = droneShruti !== undefined ? droneShruti : this.config.droneShruti;
    if (droneEnabled !== undefined || droneShruti !== undefined) {
      this.setDrone(nextDroneEnabled, nextShruti);
    }
  }

  _duckBgForMilestone(holdSec = 1.6) {
    if (!this.ctx || !this.bgDuckGain || !this._droneNodes) return;
    const now = this.ctx.currentTime;
    try {
      this._safeHoldParam(this.bgDuckGain.gain, now);
      // -6 dB smooth duck during milestone bell
      this.bgDuckGain.gain.linearRampToValueAtTime(0.5, now + 0.06);
      this.bgDuckGain.gain.setValueAtTime(0.5, now + holdSec);
      this.bgDuckGain.gain.linearRampToValueAtTime(1.0, now + holdSec + 1.2);
    } catch (_) {}
  }

  onAudioFocus(state) {
    if (this.isDestroyed) return;
    this._focusState = state || 'gain';
    if (!this.ctx || !this.focusGain) return;
    const now = this.ctx.currentTime;
    if (state === 'duck') {
      this._safeHoldParam(this.focusGain.gain, now);
      this.focusGain.gain.linearRampToValueAtTime(0.25, now + 0.12);
    } else if (state === 'loss' || state === 'transient') {
      this._wasDroneBeforeFocusLoss = Boolean(this._droneNodes);
      this._safeHoldParam(this.focusGain.gain, now);
      this.focusGain.gain.linearRampToValueAtTime(0.0001, now + 0.15);
      if (state === 'loss' && this._droneNodes) {
        this._stopDroneNodes(false);
      }
    } else if (state === 'gain') {
      this._safeHoldParam(this.focusGain.gain, now);
      this.focusGain.gain.linearRampToValueAtTime(1.0, now + 0.25);
      if (this._wasDroneBeforeFocusLoss && this.config.droneEnabled && !this._droneNodes && !this.isSuspended) {
        this._wasDroneBeforeFocusLoss = false;
        this._startDroneNodes(this.config.droneShruti);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 3-Layer Organic Bead-Click Synthesis (45–90ms)
  // ---------------------------------------------------------------------------

  // ---------------------------------------------------------------------------
  // Offline Opus Sample Loader & Voice-Stealing Player (audio/*.ogg)
  // ---------------------------------------------------------------------------

  preloadRawDefaults() {
    if (this.isDestroyed || typeof fetch !== 'function') return;
    const keys = ['bell_tap', 'om_tap', 'bowl_tap', 'bell_quarter', 'bell_mala'];
    for (const key of keys) {
      if (this._rawBuffers.has(key) || this._sampleBuffers.has(key)) continue;
      fetch(`audio/${key}.ogg`)
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .then((arr) => {
          if (arr && !this.isDestroyed) {
            this._rawBuffers.set(key, arr);
            if (this.ctx && this.ctx.state !== 'closed' && !this._sampleBuffers.has(key)) {
              this.preloadSample(key);
            }
          }
        })
        .catch(() => {});
    }
  }

  preloadSample(key) {
    if (!key || this.isDestroyed || !this.ctx || typeof fetch !== 'function') {
      return Promise.resolve(null);
    }
    if (this._sampleBuffers.has(key)) {
      return Promise.resolve(this._sampleBuffers.get(key));
    }
    if (this._sampleLoading.has(key)) {
      return this._sampleLoading.get(key);
    }
    const ctxRef = this.ctx;
    const raw = this._rawBuffers.get(key);
    const arrayPromise = raw
      ? Promise.resolve(raw.slice(0))
      : fetch(`audio/${key}.ogg`).then((res) => (res.ok ? res.arrayBuffer() : null));

    const promise = arrayPromise
      .then((arr) => {
        if (!arr || this.isDestroyed || !ctxRef || ctxRef.state === 'closed') return null;
        return ctxRef.decodeAudioData(arr);
      })
      .then((buf) => {
        if (buf && !this.isDestroyed) {
          this._sampleBuffers.set(key, buf);
          this._rawBuffers.delete(key);
        }
        return buf || null;
      })
      .catch(() => null)
      .finally(() => {
        this._sampleLoading.delete(key);
      });
    this._sampleLoading.set(key, promise);
    return promise;
  }

  preloadDefaults() {
    if (!this.ctx && !this.unlock()) return;
    this.preloadSample('bell_tap');
    this.preloadSample('bell_quarter');
    this.preloadSample('bell_mala');
    this.preloadSample('om_tap');
    this.preloadSample('bowl_tap');
  }

  _stopActiveVoiceSample(immediate = false) {
    const prev = this._activeVoiceSample;
    if (!prev) return;
    this._activeVoiceSample = null;
    try {
      if (!immediate && this.ctx && this.ctx.state === 'running') {
        const now = this.ctx.currentTime;
        this._safeHoldParam(prev.gain.gain, now);
        prev.gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
        prev.source.stop(now + 0.07);
      } else {
        prev.source.stop();
        prev.gain.disconnect();
      }
    } catch (_) {}
  }

  _playSampleBuffer(buffer, { gain = 0.85, isVoice = false, isBell = false } = {}) {
    if (!this.ctx || !this.dryBus || !buffer || this.isDestroyed) return false;
    this._ensureContextRunning();
    const idleMs = Math.max(15000, Math.ceil((buffer.duration + 5) * 1000));
    this._scheduleIdleSuspend(idleMs);

    const now = this.ctx.currentTime;
    if (isVoice) {
      this._stopActiveVoiceSample(false);
    }
    if (isBell && this._activeBellVoices.length >= 2) {
      const oldest = this._activeBellVoices.shift();
      try {
        this._safeHoldParam(oldest.gain.gain, now);
        oldest.gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
        oldest.source.stop(now + 0.055);
      } catch (_) {}
    }

    const source = this.ctx.createBufferSource();
    source.buffer = buffer;

    const gainNode = this.ctx.createGain();
    gainNode.gain.setValueAtTime(0.0001, now);
    gainNode.gain.linearRampToValueAtTime(gain, now + 0.012);

    source.connect(gainNode);
    gainNode.connect(this.dryBus);

    const handle = { source, gain: gainNode };
    if (isVoice) this._activeVoiceSample = handle;
    if (isBell) this._activeBellVoices.push(handle);

    source.onended = () => {
      if (isVoice && this._activeVoiceSample === handle) this._activeVoiceSample = null;
      if (isBell) {
        const idx = this._activeBellVoices.indexOf(handle);
        if (idx !== -1) this._activeBellVoices.splice(idx, 1);
      }
      try {
        source.disconnect();
        gainNode.disconnect();
      } catch (_) {}
    };

    source.start(now);
    return true;
  }

  _tryPlaySample(key, opts = {}) {
    if (!this.ctx && !this.unlock()) return false;
    if (!this.ctx || !this.dryBus) return false;
    const cached = this._sampleBuffers.get(key);
    if (cached) return this._playSampleBuffer(cached, opts);
    const requestedAt = Date.now();
    this.preloadSample(key).then((buf) => {
      if (buf && !this.isDestroyed && !this.isSuspended && Date.now() - requestedAt < 600) {
        this._playSampleBuffer(buf, opts);
      }
    });
    return false;
  }

  playBead(materialId) {
    if (this._isMuted()) return;

    if (this.config.soundMode === 'om') {
      this.playOmChant();
      return;
    }
    if (this.config.soundMode === 'bell' || this.config.soundMode === 'chime') {
      this.playBellTap();
      return;
    }
    if (this.config.soundMode === 'bowl') {
      this.playBowlTap();
      return;
    }
    this._playBeadClickInternal(materialId);
  }

  previewBeadMaterial(materialId) {
    if (this.isDestroyed || this.config.volume <= 0.001) return;
    this._playBeadClickInternal(materialId);
  }

  _playBeadClickInternal(materialId) {
    if (!this.ctx && !this.unlock()) return;
    if (!this.ctx || !this.dryBus) return;
    this._ensureContextRunning();
    this._scheduleIdleSuspend(15000);

    const mat = BEAD_ACOUSTIC_PROFILES[materialId]
      ? materialId
      : BEAD_ACOUSTIC_PROFILES[this.config.beadMaterial]
        ? this.config.beadMaterial
        : 'rudraksha';
    const profile = BEAD_ACOUSTIC_PROFILES[mat];

    // Anti-robotic humanization
    const freqJit = jitter(0.025); // ±2.5%
    const qJit = jitter(0.05); // ±5%
    const gainJit = jitter(0.06); // ±6%
    const attackJit = 0.0005 + Math.random() * 0.0013; // 0.5–1.8ms

    const now = this.ctx.currentTime + attackJit;
    const dur = profile.duration;

    const voiceGain = this.ctx.createGain();
    voiceGain.gain.setValueAtTime(0.95 * gainJit, now);
    voiceGain.connect(this.dryBus);

    // Layer 1: Impact transient (8ms filtered noise burst)
    if (this.noiseBuffer) {
      const noiseSrc = this.ctx.createBufferSource();
      noiseSrc.buffer = this.noiseBuffer;

      const transientFilter = this.ctx.createBiquadFilter();
      transientFilter.type = 'highpass';
      transientFilter.frequency.setValueAtTime(profile.transientHp * freqJit, now);

      const transientEnv = this.ctx.createGain();
      transientEnv.gain.setValueAtTime(0.0001, now);
      transientEnv.gain.linearRampToValueAtTime(profile.transientGain, now + 0.0012);
      transientEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.0085);

      noiseSrc.connect(transientFilter);
      transientFilter.connect(transientEnv);
      transientEnv.connect(voiceGain);

      // Feed the same noise burst into Layer 2 & 3 parallel bandpass resonators
      const bp1 = this.ctx.createBiquadFilter();
      bp1.type = 'bandpass';
      bp1.frequency.setValueAtTime(profile.f1 * freqJit, now);
      bp1.Q.setValueAtTime(profile.q1 * qJit, now);

      const bp1Env = this.ctx.createGain();
      bp1Env.gain.setValueAtTime(0.0001, now);
      bp1Env.gain.linearRampToValueAtTime(profile.g1, now + 0.002);
      bp1Env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      const bp2 = this.ctx.createBiquadFilter();
      bp2.type = 'bandpass';
      bp2.frequency.setValueAtTime(profile.f2 * jitter(0.025), now);
      bp2.Q.setValueAtTime(profile.q2 * jitter(0.05), now);

      const bp2Env = this.ctx.createGain();
      bp2Env.gain.setValueAtTime(0.0001, now);
      bp2Env.gain.linearRampToValueAtTime(profile.g2, now + 0.0018);
      bp2Env.gain.exponentialRampToValueAtTime(0.0001, now + dur * 0.78);

      noiseSrc.connect(bp1);
      bp1.connect(bp1Env);
      bp1Env.connect(voiceGain);

      noiseSrc.connect(bp2);
      bp2.connect(bp2Env);
      bp2Env.connect(voiceGain);

      noiseSrc.start(now);
      noiseSrc.stop(now + dur + 0.02);
      noiseSrc.onended = () => {
        try {
          voiceGain.disconnect();
        } catch (_) {}
      };
    }

    // Subtle modal body resonance reinforcing the two material frequencies
    const osc1 = this.ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(profile.f1 * freqJit, now);
    osc1.frequency.exponentialRampToValueAtTime(profile.f1 * freqJit * 0.96, now + dur);

    const osc1Env = this.ctx.createGain();
    osc1Env.gain.setValueAtTime(0.0001, now);
    osc1Env.gain.linearRampToValueAtTime(profile.bodyMix, now + 0.0015);
    osc1Env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc1.connect(osc1Env);
    osc1Env.connect(voiceGain);
    osc1.start(now);
    osc1.stop(now + dur + 0.015);

    const osc2 = this.ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(profile.f2 * jitter(0.025), now);

    const osc2Env = this.ctx.createGain();
    osc2Env.gain.setValueAtTime(0.0001, now);
    osc2Env.gain.linearRampToValueAtTime(profile.bodyMix * 0.52, now + 0.0012);
    osc2Env.gain.exponentialRampToValueAtTime(0.0001, now + dur * 0.75);

    osc2.connect(osc2Env);
    osc2Env.connect(voiceGain);
    osc2.start(now);
    osc2.stop(now + dur + 0.015);
  }

  // ---------------------------------------------------------------------------
  // Gentle Kansa Bell-Metal Quarter Chime (1046.5Hz + 2888Hz, 900ms decay)
  // ---------------------------------------------------------------------------

  playBellTap() {
    if (this._isMuted()) return;
    if (this._tryPlaySample('bell_tap', { gain: 0.82, isBell: true })) return;
    if (this._sampleLoading.has('bell_tap')) return;
    this.playQuarterChime();
  }

  playBowlTap() {
    if (this._isMuted()) return;
    if (this._tryPlaySample('bowl_tap', { gain: 0.84, isBell: true })) return;
    if (this._sampleLoading.has('bowl_tap')) return;
    this.playQuarterChime();
  }

  playQuarterChime() {
    if (this._isMuted()) return;
    this._duckBgForMilestone(1.4);
    if (this._tryPlaySample('bell_quarter', { gain: 0.80, isBell: true })) return;
    if (this._sampleLoading.has('bell_quarter')) return;
    if (!this.ctx && !this.unlock()) return;
    if (!this.ctx || !this.dryBus) return;
    this._ensureContextRunning();
    this._scheduleIdleSuspend(15000);

    const now = this.ctx.currentTime;
    const decay = 0.9;

    const chimeBus = this.ctx.createGain();
    chimeBus.gain.setValueAtTime(0.32, now);
    chimeBus.connect(this.dryBus);

    // Fundamental Kansa tone (1046.5Hz)
    const f1 = this.ctx.createOscillator();
    f1.type = 'sine';
    f1.frequency.setValueAtTime(1046.5, now);

    const g1 = this.ctx.createGain();
    g1.gain.setValueAtTime(0.0001, now);
    g1.gain.linearRampToValueAtTime(0.85, now + 0.004);
    g1.gain.exponentialRampToValueAtTime(0.0001, now + decay);

    f1.connect(g1);
    g1.connect(chimeBus);
    f1.start(now);
    f1.stop(now + decay + 0.04);

    // Inharmonic Kansa bell-metal partial (2888Hz)
    const f2 = this.ctx.createOscillator();
    f2.type = 'sine';
    f2.frequency.setValueAtTime(2888.0, now);

    const g2 = this.ctx.createGain();
    g2.gain.setValueAtTime(0.0001, now);
    g2.gain.linearRampToValueAtTime(0.38, now + 0.003);
    g2.gain.exponentialRampToValueAtTime(0.0001, now + decay * 0.68);

    f2.connect(g2);
    g2.connect(chimeBus);
    f2.start(now);
    f2.stop(now + decay + 0.04);

    f1.onended = () => {
      try {
        chimeBus.disconnect();
      } catch (_) {}
    };
  }

  // ---------------------------------------------------------------------------
  // 5-Partial Bronze Temple Ghanta / Singing Bowl (f0 = 293.7Hz, 3.8s, 0.6Hz LFO)
  // ---------------------------------------------------------------------------

  playMalaComplete() {
    if (this._isMuted()) return;
    this._duckBgForMilestone(2.8);
    if (this._tryPlaySample('bell_mala', { gain: 0.88, isBell: true })) return;
    if (this._sampleLoading.has('bell_mala')) return;
    if (!this.ctx && !this.unlock()) return;
    if (!this.ctx || !this.dryBus) return;
    this._ensureContextRunning();
    this._scheduleIdleSuspend(15000);

    const now = this.ctx.currentTime;
    const totalDur = 3.8;

    const ghantaBus = this.ctx.createGain();
    ghantaBus.gain.setValueAtTime(0.46, now);
    ghantaBus.connect(this.dryBus);

    // 0.6Hz shimmer LFO modulating bronze bowl beating
    const lfo = this.ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(0.6, now);

    const lfoDepth = this.ctx.createGain();
    lfoDepth.gain.setValueAtTime(0.085, now);
    lfo.connect(lfoDepth);
    lfoDepth.connect(ghantaBus.gain);

    lfo.start(now);
    lfo.stop(now + totalDur + 0.1);

    for (const part of GHANTA_PARTIALS) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(GHANTA_F0 * part.ratio, now);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(part.gain, now + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, now + part.decay);

      osc.connect(env);
      env.connect(ghantaBus);
      osc.start(now);
      osc.stop(now + part.decay + 0.06);
    }

    lfo.onended = () => {
      try {
        lfoDepth.disconnect();
        ghantaBus.disconnect();
      } catch (_) {}
    };
  }

  // ---------------------------------------------------------------------------
  // Warm Resonant Additive 136.1Hz Om Harmonic Swell (A -> U -> M formant glide)
  // ---------------------------------------------------------------------------

  playOmChant() {
    if (this._isMuted()) return;
    if (this._tryPlaySample('om_tap', { gain: 0.90, isVoice: true })) return;
    if (this._sampleLoading.has('om_tap')) return;
    if (!this.ctx && !this.unlock()) return;
    if (!this.ctx || !this.dryBus) return;
    this._ensureContextRunning();
    this._scheduleIdleSuspend(15000);

    const now = this.ctx.currentTime;

    // Softly fade out previous Om voice if user taps rapidly
    if (this._activeOmVoice) {
      try {
        const prev = this._activeOmVoice;
        prev.env.gain.cancelScheduledValues(now);
        prev.env.gain.setValueAtTime(Math.max(0.0001, prev.env.gain.value), now);
        prev.env.gain.setTargetAtTime(0.0001, now, 0.04);
        for (const o of prev.oscs) {
          o.stop(now + 0.18);
        }
      } catch (_) {}
      this._activeOmVoice = null;
    }

    const dur = 1.45;
    const f0 = 136.1;

    const omEnv = this.ctx.createGain();
    omEnv.gain.setValueAtTime(0.0001, now);
    omEnv.gain.linearRampToValueAtTime(0.30, now + 0.22);
    omEnv.gain.linearRampToValueAtTime(0.28, now + 0.85);
    omEnv.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    // Dual parallel vocal formant filters gliding A -> U -> M
    const formant1 = this.ctx.createBiquadFilter();
    formant1.type = 'bandpass';
    formant1.Q.setValueAtTime(4.2, now);
    formant1.frequency.setValueAtTime(730, now); // 'A'
    formant1.frequency.exponentialRampToValueAtTime(320, now + 0.62); // 'U'
    formant1.frequency.exponentialRampToValueAtTime(210, now + 1.15); // 'M'

    const formant2 = this.ctx.createBiquadFilter();
    formant2.type = 'bandpass';
    formant2.Q.setValueAtTime(5.0, now);
    formant2.frequency.setValueAtTime(1090, now); // 'A'
    formant2.frequency.exponentialRampToValueAtTime(840, now + 0.62); // 'U'
    formant2.frequency.exponentialRampToValueAtTime(390, now + 1.15); // 'M'

    const bodyLp = this.ctx.createBiquadFilter();
    bodyLp.type = 'lowpass';
    bodyLp.frequency.setValueAtTime(1600, now);
    bodyLp.frequency.exponentialRampToValueAtTime(480, now + 1.18);

    const oscMix = this.ctx.createGain();
    oscMix.gain.setValueAtTime(0.55, now);

    oscMix.connect(formant1);
    oscMix.connect(formant2);
    oscMix.connect(bodyLp);

    const f1Gain = this.ctx.createGain();
    f1Gain.gain.setValueAtTime(0.85, now);
    const f2Gain = this.ctx.createGain();
    f2Gain.gain.setValueAtTime(0.45, now);
    const bodyGain = this.ctx.createGain();
    bodyGain.gain.setValueAtTime(0.35, now);

    formant1.connect(f1Gain);
    formant2.connect(f2Gain);
    bodyLp.connect(bodyGain);

    f1Gain.connect(omEnv);
    f2Gain.connect(omEnv);
    bodyGain.connect(omEnv);
    omEnv.connect(this.dryBus);

    // Warm additive harmonic stack at 136.1Hz
    const harmonics = [
      { mult: 1, amp: 0.55, detune: 0 },
      { mult: 1, amp: 0.25, detune: 4.5 },
      { mult: 2, amp: 0.36, detune: -3.0 },
      { mult: 3, amp: 0.22, detune: 2.0 },
      { mult: 4, amp: 0.13, detune: -2.5 },
      { mult: 5, amp: 0.07, detune: 3.0 },
    ];

    const oscs = [];
    for (const h of harmonics) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f0 * h.mult, now);
      if (h.detune) osc.detune.setValueAtTime(h.detune, now);

      const hg = this.ctx.createGain();
      hg.gain.setValueAtTime(h.amp, now);
      osc.connect(hg);
      hg.connect(oscMix);

      osc.start(now);
      osc.stop(now + dur + 0.05);
      oscs.push(osc);
    }

    const voiceRef = { env: omEnv, oscs };
    this._activeOmVoice = voiceRef;

    oscs[0].onended = () => {
      if (this._activeOmVoice === voiceRef) {
        this._activeOmVoice = null;
      }
      try {
        omEnv.disconnect();
      } catch (_) {}
    };
  }

  // ---------------------------------------------------------------------------
  // Continuous 3-Oscillator Sa–Pa–Sa Tanpura Drone (C3, C#3, D3, G2)
  // ---------------------------------------------------------------------------

  setDrone(enabled, shruti = 'bell_bg') {
    const validShruti = (BG_SAMPLE_IDS.has(shruti) || SHRUTI_FREQS[shruti]) ? shruti : 'bell_bg';
    const wantEnabled = Boolean(enabled);

    const prevShruti = this.config.droneShruti;
    this.config.droneEnabled = wantEnabled;
    this.config.droneShruti = validShruti;

    if (this.isDestroyed) return;

    if (!wantEnabled) {
      this._stopDroneNodes(true);
      return;
    }

    if (this.isSuspended) return;
    if (!this.ctx && !this.unlock()) return;
    if (!this.ctx || !this.dryBus) return;

    if (this._droneNodes) {
      if (prevShruti !== validShruti) {
        const isSampleMode = (k) => BG_SAMPLE_IDS.has(k);
        if (isSampleMode(prevShruti) || isSampleMode(validShruti)) {
          this._crossfadeOutDroneNodes(0.8);
          this._startDroneNodes(validShruti, 0.8);
        } else {
          this._retuneDroneNodes(validShruti);
        }
      }
      return;
    }

    this._startDroneNodes(validShruti);
  }

  _crossfadeOutDroneNodes(fadeSec = 0.8) {
    const nodes = this._droneNodes;
    if (!nodes) return;
    this._droneNodes = null;
    const ctx = this.ctx;
    const cleanup = () => {
      for (const osc of nodes.oscs || []) {
        try { osc.stop(); } catch (_) {}
        try { osc.disconnect(); } catch (_) {}
      }
      for (const lfo of nodes.lfos || []) {
        try { lfo.stop(); } catch (_) {}
        try { lfo.disconnect(); } catch (_) {}
      }
      for (const flt of nodes.filters || []) {
        try { flt.disconnect(); } catch (_) {}
      }
      try { nodes.droneBus.disconnect(); } catch (_) {}
    };
    if (ctx && ctx.state === 'running') {
      const now = ctx.currentTime;
      this._safeHoldParam(nodes.droneBus.gain, now);
      nodes.droneBus.gain.exponentialRampToValueAtTime(0.0001, now + fadeSec);
      setTimeout(cleanup, Math.ceil((fadeSec + 0.1) * 1000));
    } else {
      cleanup();
    }
  }

  _startDroneNodes(shruti, fadeInSec = 1.2) {
    const targetBus = this.bgBus || this.dryBus;
    if (!this.ctx || !targetBus || this._droneNodes) return;
    this._clearIdleSuspend();
    if (BG_SAMPLE_IDS.has(shruti)) {
      const reqId = ++this._bgSampleRequestId;
      this.preloadSample(shruti).then((buf) => {
        const bus = this.bgBus || this.dryBus;
        if (
          !buf || this.isDestroyed || this.isSuspended ||
          !this.config.droneEnabled || this.config.droneShruti !== shruti ||
          this._bgSampleRequestId !== reqId || this._droneNodes || !this.ctx || !bus
        ) return;
        this._ensureContextRunning();
        const now = this.ctx.currentTime;
        const droneBus = this.ctx.createGain();
        droneBus.gain.setValueAtTime(0.0001, now);
        droneBus.gain.exponentialRampToValueAtTime(0.42, now + fadeInSec);

        // Gentle -3.5 dB vocal-clarity EQ dip at 1.6 kHz so taps & chants stay clear
        const clarityEq = this.ctx.createBiquadFilter();
        clarityEq.type = 'peaking';
        clarityEq.frequency.setValueAtTime(1600, now);
        clarityEq.Q.setValueAtTime(0.9, now);
        clarityEq.gain.setValueAtTime(-3.5, now);

        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        src.connect(clarityEq);
        clarityEq.connect(droneBus);
        droneBus.connect(bus);
        src.start(now);

        this._droneNodes = { droneBus, oscs: [src], lfos: [], filters: [clarityEq] };
      });
      return;
    }
    if (this._droneStopTimer !== null) {
      clearTimeout(this._droneStopTimer);
      this._droneStopTimer = null;
      if (this._pendingDroneCleanup) {
        const fn = this._pendingDroneCleanup;
        this._pendingDroneCleanup = null;
        fn();
      }
    }

    const now = this.ctx.currentTime;
    const saLow = SHRUTI_FREQS[shruti] || SHRUTI_FREQS.C3;
    const pa = saLow * 1.498307; // Just/tempered fifth
    const saHigh = saLow * 2.0;

    const droneBus = this.ctx.createGain();
    droneBus.gain.setValueAtTime(0.0001, now);
    // Smooth 1.5s exponential fade-in
    droneBus.gain.exponentialRampToValueAtTime(0.16, now + 1.5);
    droneBus.connect(this.bgBus || this.dryBus);

    // 3 strings: Low Sa, Pa, High Sa with staggered jawari overtone LFOs
    const stringSpecs = [
      { freq: saLow, type: 'sawtooth', gain: 0.42, filterFreq: saLow * 4.2, lfoRate: 0.13, lfoSpan: saLow * 1.4 },
      { freq: pa, type: 'sawtooth', gain: 0.30, filterFreq: pa * 3.8, lfoRate: 0.17, lfoSpan: pa * 1.2 },
      { freq: saHigh, type: 'triangle', gain: 0.28, filterFreq: saHigh * 3.4, lfoRate: 0.23, lfoSpan: saHigh * 1.0 },
    ];

    const oscs = [];
    const lfos = [];
    const filters = [];

    for (const spec of stringSpecs) {
      const osc = this.ctx.createOscillator();
      osc.type = spec.type;
      osc.frequency.setValueAtTime(spec.freq, now);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.setValueAtTime(3.2, now);
      filter.frequency.setValueAtTime(spec.filterFreq, now);

      const strGain = this.ctx.createGain();
      strGain.gain.setValueAtTime(spec.gain, now);

      // Slow staggered jawari shimmer LFO modulating filter cutoff
      const lfo = this.ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(spec.lfoRate, now);

      const lfoGain = this.ctx.createGain();
      lfoGain.gain.setValueAtTime(spec.lfoSpan, now);
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      osc.connect(filter);
      filter.connect(strGain);
      strGain.connect(droneBus);

      osc.start(now);
      lfo.start(now);

      oscs.push(osc);
      lfos.push(lfo);
      filters.push(filter);
    }

    this._droneNodes = { droneBus, oscs, lfos, filters };
  }

  _retuneDroneNodes(shruti) {
    if (!this._droneNodes || !this.ctx) return;
    const now = this.ctx.currentTime;
    const saLow = SHRUTI_FREQS[shruti] || SHRUTI_FREQS.C3;
    const freqs = [saLow, saLow * 1.498307, saLow * 2.0];
    const filterMults = [4.2, 3.8, 3.4];

    this._droneNodes.oscs.forEach((osc, i) => {
      osc.frequency.setTargetAtTime(freqs[i], now, 0.12);
    });
    this._droneNodes.filters.forEach((filter, i) => {
      filter.frequency.setTargetAtTime(freqs[i] * filterMults[i], now, 0.15);
    });
  }

  _stopDroneNodes(smoothFade = true) {
    if (this._droneStopTimer !== null) {
      clearTimeout(this._droneStopTimer);
      this._droneStopTimer = null;
      if (this._pendingDroneCleanup) {
        const fn = this._pendingDroneCleanup;
        this._pendingDroneCleanup = null;
        fn();
      }
    }
    const nodes = this._droneNodes;
    if (!nodes) return;
    this._droneNodes = null;

    const cleanup = () => {
      for (const osc of nodes.oscs) {
        try {
          osc.stop();
          osc.disconnect();
        } catch (_) {}
      }
      for (const lfo of nodes.lfos) {
        try {
          lfo.stop();
          lfo.disconnect();
        } catch (_) {}
      }
      try {
        nodes.droneBus.disconnect();
      } catch (_) {}
    };

    if (smoothFade && this.ctx && this.ctx.state === 'running') {
      const now = this.ctx.currentTime;
      try {
        nodes.droneBus.gain.cancelScheduledValues(now);
        const currentVal = Math.max(0.0001, nodes.droneBus.gain.value || 0.16);
        nodes.droneBus.gain.setValueAtTime(currentVal, now);
        // Smooth 1.5s exponential fade-out
        nodes.droneBus.gain.exponentialRampToValueAtTime(0.0001, now + 1.5);
      } catch (_) {}

      this._pendingDroneCleanup = cleanup;
      this._droneStopTimer = setTimeout(() => {
        this._droneStopTimer = null;
        this._pendingDroneCleanup = null;
        cleanup();
      }, 1560);
    } else {
      cleanup();
    }
  }

  // ---------------------------------------------------------------------------
  // Lifecycle: suspend / resume / destroy
  // ---------------------------------------------------------------------------

  suspend() {
    if (this.isDestroyed) return;
    this.isSuspended = true;
    this._clearIdleSuspend();
    this._bgSampleRequestId += 1;
    this._stopDroneNodes(false);
    this._stopActiveVoiceSample(true);
    // Cleanly stop any in-flight Om voice so foreground resume never replays a stale syllable
    if (this._activeOmVoice) {
      for (const o of this._activeOmVoice.oscs) {
        try {
          o.stop();
        } catch (_) {}
      }
      try {
        this._activeOmVoice.env.disconnect();
      } catch (_) {}
      this._activeOmVoice = null;
    }
    if (this.ctx && typeof this.ctx.suspend === 'function' && this.ctx.state !== 'closed') {
      const p = this.ctx.suspend();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
  }

  resume() {
    if (this.isDestroyed) return;
    this.isSuspended = false;
    // Only wake the AudioContext on foreground resume if the continuous drone is active;
    // otherwise stay suspended until the next sound play calls unlock() / _ensureContextRunning().
    if (this.config.droneEnabled) {
      if (this.ctx && typeof this.ctx.resume === 'function' && this.ctx.state === 'suspended') {
        const p = this.ctx.resume();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
      if (this.ctx && !this._droneNodes) {
        this._startDroneNodes(this.config.droneShruti);
      }
    }
  }

  destroy() {
    if (this.isDestroyed) return;
    this.isDestroyed = true;
    this.isSuspended = true;
    this._clearIdleSuspend();
    this._bgSampleRequestId += 1;
    this._stopDroneNodes(false);
    this._stopActiveVoiceSample(true);
    this._sampleBuffers.clear();
    this._sampleLoading.clear();

    if (this._activeOmVoice) {
      for (const o of this._activeOmVoice.oscs) {
        try {
          o.stop();
        } catch (_) {}
      }
      this._activeOmVoice = null;
    }

    const persistent = [
      this.dryBus,
      this.ambienceSend,
      this.ambienceDelay,
      this.ambienceFilter,
      this.ambienceFeedback,
      this.compressor,
      this.masterGain,
    ];
    for (const node of persistent) {
      if (node && typeof node.disconnect === 'function') {
        try {
          node.disconnect();
        } catch (_) {}
      }
    }

    if (this.ctx && typeof this.ctx.close === 'function' && this.ctx.state !== 'closed') {
      const p = this.ctx.close();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }

    this.ctx = null;
    this.masterGain = null;
    this.compressor = null;
    this.dryBus = null;
    this.ambienceSend = null;
    this.ambienceDelay = null;
    this.ambienceFilter = null;
    this.ambienceFeedback = null;
    this.noiseBuffer = null;
  }
}

export default SacredAudioEngine;
