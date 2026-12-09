/**
 * Bhakti Mala — Tactile 60–120fps Canvas 2D Mala Bead Engine
 * 100% offline, zero external dependencies.
 *
 * Features:
 * - Pre-rendered 128x128 offscreen bead sprites (4 organic variations per material)
 * - 5 authentic sacred materials: Rudraksha, Tulsi, Chandan, Sphatik, Kamal Gatta
 * - 4 themes: Dhyana, Saffron, Sandalwood, Kashi
 * - 2 ergonomic layouts: curved lower-right thumb arc & centered vertical temple strand
 * - Twisted 2-strand braided cord with per-bead ambient occlusion
 * - 1.28x antique brushed-gold Sumeru crown bead with 3-tier filigree cap & 5-strand silk tassel (2-node damped pendulum)
 * - Underdamped spring physics (k=280, c=26, m=1) + focal squash-and-settle + touch ripple + floating Devanagari mantra + diya aura
 * - Pushpanjali vector-drawn marigold & lotus petals (zero OS emojis)
 * - Battery-smart idle sleep render loop with instant wake on interaction
 */

const MATERIAL_CONFIGS = {
  rudraksha: {
    name: 'Rudraksha',
    baseStops: ['#8C4724', '#693116', '#3E1A0A', '#220C04'],
    specularAlpha: 0.08,
    cord: { base: '#9E2A2B', light: '#CC4E4F', dark: '#5E1516' },
    aspectX: 1.02,
    aspectY: 0.94,
    rimColor: 'rgba(224, 152, 96, 0.26)',
  },
  tulsi: {
    name: 'Tulsi',
    baseStops: ['#F3E2C6', '#DEC196', '#B58E5E', '#896339'],
    specularAlpha: 0.16,
    cord: { base: '#C8A26A', light: '#E6C999', dark: '#88673A' },
    aspectX: 0.96,
    aspectY: 1.03,
    rimColor: 'rgba(255, 244, 222, 0.30)',
  },
  chandan: {
    name: 'Chandan',
    baseStops: ['#EEB55A', '#D18F34', '#9E5F1A', '#6A390B'],
    specularAlpha: 0.34,
    cord: { base: '#B8860B', light: '#E2B63D', dark: '#735104' },
    aspectX: 1.0,
    aspectY: 1.0,
    rimColor: 'rgba(255, 224, 146, 0.38)',
  },
  sphatik: {
    name: 'Sphatik',
    baseStops: ['rgba(255,255,255,0.68)', 'rgba(226,244,255,0.46)', 'rgba(162,208,232,0.42)', 'rgba(104,158,192,0.58)'],
    specularAlpha: 0.95,
    cord: { base: '#E2E8F0', light: '#FFFFFF', dark: '#94A3B8' },
    aspectX: 1.0,
    aspectY: 1.0,
    rimColor: 'rgba(255, 255, 255, 0.88)',
  },
  kamal_gatta: {
    name: 'Kamal Gatta',
    baseStops: ['#5C3F31', '#3E271D', '#24150F', '#130A07'],
    specularAlpha: 0.20,
    cord: { base: '#A63A2B', light: '#D45C4A', dark: '#631E15' },
    aspectX: 0.86,
    aspectY: 1.14,
    rimColor: 'rgba(202, 148, 118, 0.28)',
  },
};

const THEME_CONFIGS = {
  dhyana: {
    auraInner: 'rgba(255, 198, 92, 0.44)',
    auraMid: 'rgba(245, 138, 34, 0.20)',
    auraOuter: 'rgba(245, 138, 34, 0)',
    rippleColor: '255, 206, 108',
    focalRing: 'rgba(255, 214, 128, 0.42)',
    mantraFill: '#FDE6B8',
    mantraGlow: 'rgba(255, 168, 52, 0.55)',
    shadowColor: 'rgba(4, 6, 14, 0.56)',
    veilColor: 'rgba(8, 10, 20, 0.52)',
    tasselColors: ['#C83E37', '#B52B27', '#D95338', '#9E1F1D', '#E26B3A'],
  },
  saffron: {
    auraInner: 'rgba(255, 218, 118, 0.48)',
    auraMid: 'rgba(255, 140, 26, 0.24)',
    auraOuter: 'rgba(255, 140, 26, 0)',
    rippleColor: '200, 90, 23',
    focalRing: 'rgba(200, 90, 23, 0.42)',
    mantraFill: '#7C2D12',
    mantraGlow: 'rgba(255, 243, 232, 0.85)',
    shadowColor: 'rgba(48, 16, 4, 0.44)',
    veilColor: 'rgba(42, 14, 4, 0.48)',
    tasselColors: ['#B91C1C', '#DC2626', '#D97706', '#991B1B', '#EA580C'],
  },
  sandalwood: {
    auraInner: 'rgba(245, 158, 11, 0.34)',
    auraMid: 'rgba(217, 119, 6, 0.14)',
    auraOuter: 'rgba(217, 119, 6, 0)',
    rippleColor: '196, 118, 22',
    focalRing: 'rgba(180, 112, 24, 0.38)',
    mantraFill: '#5C3317',
    mantraGlow: 'rgba(255, 244, 218, 0.85)',
    shadowColor: 'rgba(66, 38, 16, 0.32)',
    veilColor: 'rgba(28, 18, 10, 0.36)',
    tasselColors: ['#B83B28', '#C85A17', '#9F2B1D', '#D47B2A', '#8E2419'],
  },
  kashi: {
    auraInner: 'rgba(255, 188, 66, 0.46)',
    auraMid: 'rgba(224, 90, 43, 0.22)',
    auraOuter: 'rgba(224, 90, 43, 0)',
    rippleColor: '255, 196, 84',
    focalRing: 'rgba(248, 196, 92, 0.45)',
    mantraFill: '#FFE4A8',
    mantraGlow: 'rgba(224, 90, 43, 0.58)',
    shadowColor: 'rgba(14, 7, 3, 0.56)',
    veilColor: 'rgba(14, 8, 5, 0.52)',
    tasselColors: ['#D94826', '#B92B1D', '#E67E22', '#9A1F16', '#F39C12'],
  },
};

const SPRITE_SIZE = 256;
const SUMERU_SPRITE_SIZE = 256;
const SHADOW_SPRITE_SIZE = 64;
const VARIATION_COUNT = 4;
const SPRING_K = 280;
const SPRING_C = 26;
const SPRING_M = 1;
const SWIPE_THRESHOLD_PX = 28;
const VISIBLE_HALF_SPAN = 5;
const DRAW_ORDER = [-5, 5, -4, 4, -3, 3, -2, 2, -1, 1, 0];

/** Deterministic seeded PRNG (Mulberry32) for organic bead textures */
function createRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createOffscreenCanvas(width, height) {
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    return c;
  }
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(width, height);
  }
  return null;
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** Positive modulo */
function posMod(n, m) {
  if (m <= 0) return 0;
  return ((n % m) + m) % m;
}

export class MalaCanvasEngine {
  /**
   * @param {HTMLCanvasElement|null} canvasEl
   * @param {{ onTapBead?: Function, onSwipeAdvance?: Function }} [callbacks]
   */
  constructor(canvasEl, { onTapBead, onSwipeAdvance } = {}) {
    this.canvas = canvasEl || null;
    this.ctx = this.canvas && typeof this.canvas.getContext === 'function'
      ? this.canvas.getContext('2d', { alpha: true })
      : null;

    this.onTapBead = typeof onTapBead === 'function' ? onTapBead : null;
    this.onSwipeAdvance = typeof onSwipeAdvance === 'function' ? onSwipeAdvance : null;

    // Configuration state
    this.themeId = 'dhyana';
    this.materialId = 'rudraksha';
    this.layout = 'arc';
    this.beadsPerMala = 108;
    this.currentBead = 0;
    this.totalBeadOffset = 0;

    // Viewport state
    this.width = 360;
    this.height = 640;
    this.dpr = 1;
    this.strandSamples = [];
    this.strandLength = 1;

    // Physics state: underdamped spring for bead scroll offset
    this.springPos = 0;
    this.springVel = 0;

    // Focal bead tactile squash-and-settle (0.95 -> 1.03 -> 1.0)
    this.squashPos = 1;
    this.squashVel = 0;

    // Sumeru silk tassel 2-node damped pendulum
    this.tasselTheta1 = 0;
    this.tasselOmega1 = 0;
    this.tasselTheta2 = 0;
    this.tasselOmega2 = 0;

    // Visual effects pools
    this.ripples = [];
    this.mantras = [];
    this.petals = [];
    this.auraAlpha = 0;
    this.auraRadiusScale = 1;
    this.auraBoost = 0;

    // Dhyana veil state
    this.veilTarget = 0;
    this.veilAlpha = 0;

    // Pointer / touch ergonomics state
    this.activePointerId = null;
    this.pointerStartX = 0;
    this.pointerStartY = 0;
    this.pointerLastX = 0;
    this.pointerLastY = 0;
    this.dragVisualOffset = 0;
    this.swipeTriggered = false;
    this.isDragging = false;

    // Sprite caches
    this.spriteCache = new Map();
    this.shadowSpriteCache = new Map();
    this.sumeruSprite = null;

    // Render loop state
    this.rafId = null;
    this.lastTime = 0;
    this.isPaused = false;
    this.isDestroyed = false;

    // Bind handlers
    this._boundTick = this._tick.bind(this);
    this._boundResize = this.resize.bind(this);
    this._boundPointerDown = this._handlePointerDown.bind(this);
    this._boundPointerMove = this._handlePointerMove.bind(this);
    this._boundPointerUp = this._handlePointerUp.bind(this);
    this._boundPointerCancel = this._handlePointerCancel.bind(this);

    // Prepare sprites & observers
    this._ensureSprites(this.materialId);
    this._ensureShadowSprite(this.themeId);
    this._ensureSumeruSprite();
    this._attachListeners();
    this.resize();
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  setTheme(themeId) {
    this.themeId = THEME_CONFIGS[themeId] ? themeId : 'dhyana';
    this._ensureShadowSprite(this.themeId);
    this._wake();
  }

  setMaterial(materialId) {
    this.materialId = MATERIAL_CONFIGS[materialId] ? materialId : 'rudraksha';
    this._ensureSprites(this.materialId);
    this._wake();
  }

  setLayout(layout) {
    this.layout = layout === 'vertical' ? 'vertical' : 'arc';
    this._buildStrandPath();
    this._wake();
  }

  setBeadsPerMala(n) {
    const parsed = Number(n);
    if (Number.isFinite(parsed) && parsed >= 1) {
      this.beadsPerMala = Math.round(parsed);
    }
    this._wake();
  }

  setProgress(currentBead, beadsPerMala) {
    if (beadsPerMala !== undefined && beadsPerMala !== null) {
      this.setBeadsPerMala(beadsPerMala);
    }
    const parsed = Number(currentBead);
    if (Number.isFinite(parsed)) {
      this.currentBead = Math.max(0, Math.round(parsed));
      this.totalBeadOffset = this.currentBead;
    }
    this._wake();
  }

  advanceBead(
    direction = 1,
    {
      isQuarter = false,
      isMalaComplete = false,
      mantraText = '',
      tapX = null,
      tapY = null,
    } = {}
  ) {
    if (this.isDestroyed) return;
    const dir = direction < 0 ? -1 : 1;

    // Guard backward step at start of strand so currentBead doesn't wrap while offset clamps to 0
    if (dir < 0 && this.totalBeadOffset <= 0) {
      this.totalBeadOffset = 0;
      this.currentBead = 0;
      return;
    }
    // Advance bead counters
    this.totalBeadOffset += dir;
    if (this.totalBeadOffset < 0) {
      this.totalBeadOffset = 0;
    }
    this.currentBead = posMod(this.currentBead + dir, this.beadsPerMala);

    // Underdamped spring impulse: bead glides smoothly from previous slot to focal slot
    this.springPos -= dir;
    this.springVel += dir * 1.35;

    // Tactile focal bead squash-and-settle (0.95 -> 1.03 -> 1.0)
    this.squashPos = 0.95;
    this.squashVel = 1.95;

    // Impulse to Sumeru silk tassel 2-node pendulum
    this.tasselOmega1 += dir * 3.4 + (Math.random() - 0.5) * 0.6;
    this.tasselOmega2 -= dir * 2.2;

    // Determine focal screen coordinates for ripple & floating mantra
    const focal = this._sampleStrand(0.5);
    const rx = typeof tapX === 'number' && Number.isFinite(tapX) ? tapX : focal.x;
    const ry = typeof tapY === 'number' && Number.isFinite(tapY) ? tapY : focal.y;

    // Subtle expanding golden touch ripple
    this.ripples.push({
      x: rx,
      y: ry,
      radius: 14,
      maxRadius: Math.min(this.width, this.height) * (isMalaComplete ? 0.36 : isQuarter ? 0.28 : 0.21),
      alpha: isMalaComplete ? 0.62 : isQuarter ? 0.48 : 0.36,
      lineWidth: isMalaComplete ? 2.6 : 1.8,
      age: 0,
      duration: isMalaComplete ? 0.85 : 0.62,
    });
    if (this.ripples.length > 10) this.ripples.shift();

    // Floating translucent Devanagari mantra text rising softly on tap
    if (mantraText && typeof mantraText === 'string' && mantraText.trim()) {
      this.mantras.push({
        text: mantraText.trim(),
        x: focal.x + (Math.random() - 0.5) * 18,
        y: focal.y - this._getBaseBeadRadius() * 1.15,
        vx: (Math.random() - 0.5) * 10,
        vy: -38 - Math.random() * 12,
        age: 0,
        duration: 1.45,
        scale: 0.92,
      });
      if (this.mantras.length > 6) this.mantras.shift();
    }

    // Warm diya radial aura bloom on quarter milestones (27/54/81) and 108 completion
    if (isMalaComplete) {
      this.auraAlpha = Math.max(this.auraAlpha, 1.0);
      this.auraRadiusScale = 1.35;
      this.auraBoost = 1.0;
      this.triggerPushpanjali();
    } else if (isQuarter) {
      this.auraAlpha = Math.max(this.auraAlpha, 0.72);
      this.auraRadiusScale = 1.15;
      this.auraBoost = 0.6;
    } else {
      // Gentle micro-glow on normal bead tap
      this.auraAlpha = Math.max(this.auraAlpha, 0.22);
      this.auraRadiusScale = 0.95;
    }

    this._wake();
  }

  triggerPushpanjali() {
    if (this.isDestroyed) return;
    const count = 28 + Math.floor(Math.random() * 9); // 28-36 graceful vector petals
    const w = this.width || 360;
    const h = this.height || 640;

    const lotusColors = [
      { fill: '#F9A8D4', edge: '#EC4899', vein: '#FCE7F3' },
      { fill: '#FBCFE8', edge: '#F472B6', vein: '#FFF1F2' },
      { fill: '#F472B6', edge: '#DB2777', vein: '#FDE8F3' },
    ];
    const marigoldColors = [
      { fill: '#FF9933', edge: '#EA580C', vein: '#FDE68A' },
      { fill: '#FBBF24', edge: '#D97706', vein: '#FEF3C7' },
      { fill: '#F59E0B', edge: '#B45309', vein: '#FDE68A' },
    ];

    for (let i = 0; i < count; i++) {
      const isLotus = i % 2 === 0;
      const palette = isLotus
        ? lotusColors[i % lotusColors.length]
        : marigoldColors[i % marigoldColors.length];

      this.petals.push({
        type: isLotus ? 'lotus' : 'marigold',
        color: palette,
        x: w * (0.08 + Math.random() * 0.84),
        y: -18 - Math.random() * (h * 0.28),
        vx: (Math.random() - 0.5) * 26,
        vy: 38 + Math.random() * 44,
        size: (isLotus ? 11 : 9) + Math.random() * 7,
        rotation: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 2.2,
        swayAmp: 16 + Math.random() * 24,
        swayFreq: 1.4 + Math.random() * 1.4,
        swayPhase: Math.random() * Math.PI * 2,
        tumblePhase: Math.random() * Math.PI * 2,
        tumbleSpeed: 1.8 + Math.random() * 2.0,
        age: 0,
        duration: 3.2 + Math.random() * 1.8,
      });
    }

    // Cap total active petals for mobile GPU smoothness
    if (this.petals.length > 96) {
      this.petals.splice(0, this.petals.length - 96);
    }
    this._wake();
  }

  setDhyanaVeil(active) {
    this.veilTarget = active ? 1 : 0;
    this._wake();
  }

  pause() {
    this.isPaused = true;
    this._releasePointer(null);
    if (this.rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  resume() {
    if (this.isDestroyed) return;
    this.isPaused = false;
    this.lastTime = 0;
    this._wake();
  }

  resize() {
    if (!this.canvas || this.isDestroyed) return;

    const rect = typeof this.canvas.getBoundingClientRect === 'function'
      ? this.canvas.getBoundingClientRect()
      : { width: this.canvas.width || 360, height: this.canvas.height || 640 };

    const cssW = Math.max(1, Math.round(rect.width || this.canvas.clientWidth || 360));
    const cssH = Math.max(1, Math.round(rect.height || this.canvas.clientHeight || 640));
    const rawDpr = typeof window !== 'undefined' && window.devicePixelRatio
      ? window.devicePixelRatio
      : 1;
    const dpr = Math.min(Math.max(rawDpr, 1), 2);

    this.width = cssW;
    this.height = cssH;
    this.dpr = dpr;

    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    this._buildStrandPath();
    if (!this.isPaused) {
      this._render();
    }
  }

  destroy() {
    if (this.isDestroyed) return;
    this.isDestroyed = true;
    this.pause();

    if (this._resizeObserver) {
      try {
        this._resizeObserver.disconnect();
      } catch (_) {}
      this._resizeObserver = null;
    }
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('resize', this._boundResize);
    }
    if (this.canvas && typeof this.canvas.removeEventListener === 'function') {
      this.canvas.removeEventListener('pointerdown', this._boundPointerDown);
      this.canvas.removeEventListener('pointermove', this._boundPointerMove);
      this.canvas.removeEventListener('pointerup', this._boundPointerUp);
      this.canvas.removeEventListener('pointercancel', this._boundPointerCancel);
    }

    this.ripples.length = 0;
    this.mantras.length = 0;
    this.petals.length = 0;
    this.spriteCache.clear();
    this.shadowSpriteCache.clear();
    this.sumeruSprite = null;
    this.ctx = null;
    this.canvas = null;
  }

  // ---------------------------------------------------------------------------
  // Event Listeners & Touch / Swipe Ergonomics
  // ---------------------------------------------------------------------------

  _attachListeners() {
    if (!this.canvas) return;

    if (this.canvas.style) {
      this.canvas.style.touchAction = 'none';
    }

    if (typeof ResizeObserver !== 'undefined') {
      this._resizeObserver = new ResizeObserver(() => this.resize());
      this._resizeObserver.observe(this.canvas);
    } else if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', this._boundResize, { passive: true });
    }

    if (typeof this.canvas.addEventListener === 'function') {
      this.canvas.addEventListener('pointerdown', this._boundPointerDown);
      this.canvas.addEventListener('pointermove', this._boundPointerMove);
      this.canvas.addEventListener('pointerup', this._boundPointerUp);
      this.canvas.addEventListener('pointercancel', this._boundPointerCancel);
    }
  }

  _getCanvasCoords(e) {
    if (!this.canvas || typeof this.canvas.getBoundingClientRect !== 'function') {
      return { x: e.clientX || 0, y: e.clientY || 0 };
    }
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (e.clientX || 0) - rect.left,
      y: (e.clientY || 0) - rect.top,
    };
  }

  _handlePointerDown(e) {
    if (this.isDestroyed || this.isPaused) return;
    if (this.activePointerId !== null) return;
    if (typeof e.button === 'number' && e.button !== 0) return;

    const pt = this._getCanvasCoords(e);
    // Reject accidental <18px screen-edge palm / Android back-gesture touches
    if (this.width > 120 && (pt.x < 18 || pt.x > this.width - 18)) return;

    this.activePointerId = e.pointerId !== undefined ? e.pointerId : 1;
    this.pointerStartX = pt.x;
    this.pointerStartY = pt.y;
    this.pointerLastX = pt.x;
    this.pointerLastY = pt.y;
    this.pointerDownAt = Date.now();
    this.isDragging = true;
    this.swipeTriggered = false;
    this.glideStepCount = 0;
    this.dragVisualOffset = 0;

    if (this.canvas && typeof this.canvas.setPointerCapture === 'function' && e.pointerId !== undefined) {
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch (_) {}
    }

    // Subtle tactile press feedback
    this.squashPos = 0.96;
    this.squashVel = 0;
    this._wake();
  }

  _handlePointerMove(e) {
    if (!this.isDragging || this.isDestroyed) return;
    const pid = e.pointerId !== undefined ? e.pointerId : 1;
    if (pid !== this.activePointerId) return;

    const pt = this._getCanvasCoords(e);
    this.pointerLastX = pt.x;
    this.pointerLastY = pt.y;

    const dx = pt.x - this.pointerStartX;
    const dy = pt.y - this.pointerStartY;

    // Project drag onto the strand tangent at focal bead (and downward thumb pull)
    const focal = this._sampleStrand(0.5);
    const alongStrand = dx * focal.tx + dy * focal.ty;
    const effectiveDrag = Math.abs(alongStrand) >= Math.abs(dy) ? alongStrand : dy;

    const beadSpacing = Math.max(this._getBeadSpacingPx(), 44);
    const glideStepPx = Math.max(46, beadSpacing * 0.72);
    // Forward-only mala glide: sliding upward resists gently and never rewinds beads
    if (effectiveDrag < 0) {
      if (!this.swipeTriggered) {
        this.dragVisualOffset = clamp(effectiveDrag / (beadSpacing * 2.5), -0.16, 0);
        this._wake();
      }
      return;
    }

    const currentStep = Math.floor((effectiveDrag + (glideStepPx - SWIPE_THRESHOLD_PX)) / glideStepPx);
    if (currentStep > this.glideStepCount) {
      const stepsToFire = Math.min(currentStep - this.glideStepCount, 2);
      this.glideStepCount = currentStep;
      this.swipeTriggered = true;
      this.dragVisualOffset = 0;
      for (let s = 0; s < stepsToFire; s++) {
        if (this.onSwipeAdvance) {
          this.onSwipeAdvance(1, { x: pt.x, y: pt.y, delta: effectiveDrag });
        } else {
          this.advanceBead(1, { tapX: pt.x, tapY: pt.y });
        }
      }
      this._wake();
    } else if (!this.swipeTriggered) {
      this.dragVisualOffset = clamp(effectiveDrag / beadSpacing, 0, 0.45);
      this._wake();
    }
  }

  _handlePointerUp(e) {
    if (!this.isDragging || this.isDestroyed) return;
    const pid = e.pointerId !== undefined ? e.pointerId : 1;
    if (pid !== this.activePointerId) return;

    const pt = this._getCanvasCoords(e);
    const dx = pt.x - this.pointerStartX;
    const dy = pt.y - this.pointerStartY;
    const totalDist = Math.hypot(dx, dy);
    const elapsed = Date.now() - (this.pointerDownAt || 0);

    this._releasePointer(e);

    // Zero tap dead zone: any non-swipe release within 56px or quick thumb tap (<340ms) counts cleanly
    if (!this.swipeTriggered && (totalDist < 56 || elapsed < 340)) {
      if (this.onTapBead) {
        this.onTapBead({ x: pt.x, y: pt.y });
      } else {
        this.advanceBead(1, { tapX: pt.x, tapY: pt.y });
      }
    }
    this._wake();
  }

  _handlePointerCancel(e) {
    if (!this.isDragging) return;
    this._releasePointer(e);
    this._wake();
  }

  _releasePointer(e) {
    if (
      this.canvas &&
      typeof this.canvas.releasePointerCapture === 'function' &&
      e &&
      e.pointerId !== undefined
    ) {
      try {
        this.canvas.releasePointerCapture(e.pointerId);
      } catch (_) {}
    }
    this.activePointerId = null;
    this.isDragging = false;
    this.dragVisualOffset = 0;
  }

  // ---------------------------------------------------------------------------
  // Strand Geometry (Arc & Vertical Layouts)
  // ---------------------------------------------------------------------------

  _getBaseBeadRadius() {
    const minDim = Math.min(this.width, this.height);
    return clamp(minDim * 0.088, 22, 42);
  }

  _getBeadSpacingPx() {
    return this._getBaseBeadRadius() * 2.18;
  }

  _buildStrandPath() {
    const w = this.width;
    const h = this.height;
    let p0, p1, p2;

    if (this.layout === 'vertical') {
      // Centered vertical temple strand with an ultra-subtle organic catenary bow
      p0 = { x: w * 0.5, y: -h * 0.08 };
      p1 = { x: w * 0.5 + Math.min(w * 0.015, 8), y: h * 0.52 };
      p2 = { x: w * 0.5, y: h * 1.08 };
    } else {
      // Quadratic Bézier curved mala arc across lower-right ergonomic thumb zone
      p0 = { x: w * 0.78, y: -h * 0.06 };
      p1 = { x: w * 0.68, y: h * 0.60 };
      p2 = { x: w * 0.14, y: h * 1.06 };
    }

    // Sample arc-length lookup table for uniform bead spacing
    const steps = 80;
    const samples = [];
    let accLen = 0;
    let prevX = p0.x;
    let prevY = p0.y;

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const mt = 1 - t;
      const x = mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x;
      const y = mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y;
      const dtx = 2 * mt * (p1.x - p0.x) + 2 * t * (p2.x - p1.x);
      const dty = 2 * mt * (p1.y - p0.y) + 2 * t * (p2.y - p1.y);
      const tLen = Math.hypot(dtx, dty) || 1;

      if (i > 0) {
        accLen += Math.hypot(x - prevX, y - prevY);
      }
      samples.push({
        x,
        y,
        tx: dtx / tLen,
        ty: dty / tLen,
        nx: -dty / tLen,
        ny: dtx / tLen,
        len: accLen,
      });
      prevX = x;
      prevY = y;
    }

    this.strandSamples = samples;
    this.strandLength = Math.max(accLen, 1);
  }

  /** Sample strand at normalized arc-length fraction u in [0, 1] */
  _sampleStrand(u) {
    const samples = this.strandSamples;
    if (!samples.length) {
      return { x: this.width * 0.5, y: this.height * 0.5, tx: 0, ty: 1, nx: -1, ny: 0 };
    }
    const targetLen = clamp(u, 0, 1) * this.strandLength;
    let lo = 0;
    let hi = samples.length - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (samples[mid].len < targetLen) lo = mid;
      else hi = mid;
    }
    const a = samples[lo];
    const b = samples[hi];
    const seg = b.len - a.len || 1;
    const f = clamp((targetLen - a.len) / seg, 0, 1);
    const tx = lerp(a.tx, b.tx, f);
    const ty = lerp(a.ty, b.ty, f);
    const tLen = Math.hypot(tx, ty) || 1;
    return {
      x: lerp(a.x, b.x, f),
      y: lerp(a.y, b.y, f),
      tx: tx / tLen,
      ty: ty / tLen,
      nx: -ty / tLen,
      ny: tx / tLen,
    };
  }

  // ---------------------------------------------------------------------------
  // Pre-rendered Offscreen Bead Sprites (128x128, 4 organic seeds per material)
  // ---------------------------------------------------------------------------

  _ensureSprites(materialId) {
    if (this.spriteCache.has(materialId)) return;
    const cfg = MATERIAL_CONFIGS[materialId] || MATERIAL_CONFIGS.rudraksha;
    const variations = [];

    for (let v = 0; v < VARIATION_COUNT; v++) {
      const off = createOffscreenCanvas(SPRITE_SIZE, SPRITE_SIZE);
      if (!off || typeof off.getContext !== 'function') {
        variations.push(null);
        continue;
      }
      const octx = off.getContext('2d');
      if (!octx) {
        variations.push(null);
        continue;
      }
      this._paintBeadSprite(octx, materialId, cfg, v);
      variations.push(off);
    }

    this.spriteCache.set(materialId, variations);
  }

  _ensureShadowSprite(themeId) {
    if (this.shadowSpriteCache.has(themeId)) return;
    const theme = THEME_CONFIGS[themeId] || THEME_CONFIGS.dhyana;
    const off = createOffscreenCanvas(SHADOW_SPRITE_SIZE, SHADOW_SPRITE_SIZE);
    if (!off || typeof off.getContext !== 'function') {
      this.shadowSpriteCache.set(themeId, null);
      return;
    }
    const octx = off.getContext('2d');
    if (!octx) {
      this.shadowSpriteCache.set(themeId, null);
      return;
    }
    const half = SHADOW_SPRITE_SIZE * 0.5;
    const grad = octx.createRadialGradient(half, half, half * (0.15 / 1.12), half, half, half);
    grad.addColorStop(0, theme.shadowColor);
    grad.addColorStop(0.65, theme.shadowColor);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    octx.fillStyle = grad;
    octx.fillRect(0, 0, SHADOW_SPRITE_SIZE, SHADOW_SPRITE_SIZE);
    this.shadowSpriteCache.set(themeId, off);
  }

  _traceBeadSilhouette(ctx, materialId, r, rng) {
    ctx.beginPath();
    if (materialId === 'rudraksha') {
      // Authentic scalloped 5-6 mukhi Rudraksha organic lobed silhouette
      const lobes = 5 + (rng() > 0.65 ? 1 : 0);
      const phase = rng() * Math.PI * 2;
      const steps = 72;
      for (let i = 0; i <= steps; i++) {
        const theta = (i / steps) * Math.PI * 2;
        const lobeMod = 1 - 0.055 * Math.pow(Math.abs(Math.sin((theta + phase) * lobes * 0.5)), 1.6);
        const microBump = 1 + Math.sin(theta * 19 + phase) * 0.014 + Math.cos(theta * 31) * 0.009;
        const rr = r * lobeMod * microBump;
        const px = Math.cos(theta) * rr;
        const py = Math.sin(theta) * rr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    } else if (materialId === 'tulsi') {
      // Slightly barrel-turned hand-lathed Tulsi wood bead
      const rr = r * 0.98;
      ctx.moveTo(0, -rr);
      ctx.bezierCurveTo(rr * 0.92, -rr, rr * 1.04, -rr * 0.42, rr * 1.02, 0);
      ctx.bezierCurveTo(rr * 1.04, rr * 0.42, rr * 0.92, rr, 0, rr);
      ctx.bezierCurveTo(-rr * 0.92, rr, -rr * 1.04, rr * 0.42, -rr * 1.02, 0);
      ctx.bezierCurveTo(-rr * 1.04, -rr * 0.42, -rr * 0.92, -rr, 0, -rr);
      ctx.closePath();
    } else if (materialId === 'kamal_gatta') {
      // Authentic tapered ovoid lotus seed profile
      ctx.moveTo(0, -r * 1.02);
      ctx.bezierCurveTo(r * 0.72, -r * 0.96, r * 1.02, -r * 0.25, r * 0.96, r * 0.22);
      ctx.bezierCurveTo(r * 0.90, r * 0.78, r * 0.48, r * 1.02, 0, r * 1.02);
      ctx.bezierCurveTo(-r * 0.48, r * 1.02, -r * 0.90, r * 0.78, -r * 0.96, r * 0.22);
      ctx.bezierCurveTo(-r * 1.02, -r * 0.25, -r * 0.72, -r * 0.96, 0, -r * 1.02);
      ctx.closePath();
    } else {
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.closePath();
    }
  }

  _paintBeadSprite(ctx, materialId, cfg, variationIndex) {
    const size = SPRITE_SIZE;
    const cx = size * 0.5;
    const cy = size * 0.5;
    const r = size * 0.42;
    const rng = createRng((variationIndex + 1) * 7919 + materialId.length * 131);

    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(cfg.aspectX, cfg.aspectY);

    // Clip to authentic material silhouette
    this._traceBeadSilhouette(ctx, materialId, r, rng);
    ctx.clip();

    // 1. Base 3D spherical radial gradient
    const lightX = -r * 0.30;
    const lightY = -r * 0.32;
    const grad = ctx.createRadialGradient(lightX, lightY, r * 0.08, 0, 0, r * 1.08);
    grad.addColorStop(0.0, cfg.baseStops[0]);
    grad.addColorStop(0.38, cfg.baseStops[1]);
    grad.addColorStop(0.76, cfg.baseStops[2]);
    grad.addColorStop(1.0, cfg.baseStops[3]);
    ctx.fillStyle = grad;
    ctx.fillRect(-r * 1.2, -r * 1.2, r * 2.4, r * 2.4);

    // 2. Material-specific high-contrast tactile procedural detail
    if (materialId === 'rudraksha') {
      this._paintRudrakshaDetail(ctx, r, rng);
    } else if (materialId === 'tulsi') {
      this._paintTulsiDetail(ctx, r, rng);
    } else if (materialId === 'chandan') {
      this._paintChandanDetail(ctx, r, rng);
    } else if (materialId === 'sphatik') {
      this._paintSphatikDetail(ctx, r, rng);
    } else if (materialId === 'kamal_gatta') {
      this._paintKamalGattaDetail(ctx, r, rng);
    }

    // 3. Spherical ambient shading vignette (lighter on Sphatik so translucency shines)
    const shade = ctx.createRadialGradient(-r * 0.24, -r * 0.26, r * 0.22, 0, 0, r * 1.06);
    shade.addColorStop(0, 'rgba(255,255,255,0)');
    shade.addColorStop(0.66, 'rgba(0,0,0,0.05)');
    shade.addColorStop(1, materialId === 'sphatik' ? 'rgba(54,96,128,0.28)' : 'rgba(0,0,0,0.48)');
    ctx.fillStyle = shade;
    ctx.fillRect(-r * 1.2, -r * 1.2, r * 2.4, r * 2.4);

    // 4. Specular highlight tuned to authentic roughness
    if (cfg.specularAlpha > 0.05) {
      const specR = materialId === 'sphatik' ? r * 0.36 : r * 0.42;
      const specGrad = ctx.createRadialGradient(
        -r * 0.32,
        -r * 0.34,
        r * 0.02,
        -r * 0.28,
        -r * 0.30,
        specR
      );
      specGrad.addColorStop(0, `rgba(255, 255, 255, ${cfg.specularAlpha})`);
      specGrad.addColorStop(0.45, `rgba(255, 250, 240, ${cfg.specularAlpha * 0.32})`);
      specGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = specGrad;
      ctx.fillRect(-r * 1.2, -r * 1.2, r * 2.4, r * 2.4);
    }

    // Secondary crisp pinpoint crystal glints for Sphatik
    if (materialId === 'sphatik') {
      ctx.beginPath();
      ctx.ellipse(-r * 0.36, -r * 0.38, r * 0.14, r * 0.075, -Math.PI * 0.28, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(-r * 0.16, -r * 0.50, r * 0.045, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.fill();
    }

    // 5. Warm rim reflection on lower-right edge
    ctx.beginPath();
    ctx.arc(0, 0, r - 2.2, Math.PI * 0.06, Math.PI * 0.58);
    ctx.strokeStyle = cfg.rimColor;
    ctx.lineWidth = materialId === 'sphatik' ? 3.5 : 2.8;
    ctx.stroke();

    // 6. Subtle cord bore indentations at poles
    ctx.fillStyle = materialId === 'sphatik' ? 'rgba(180, 210, 232, 0.55)' : 'rgba(12, 6, 3, 0.55)';
    ctx.beginPath();
    ctx.ellipse(0, -r + 4, r * 0.16, 4.8, 0, 0, Math.PI * 2);
    ctx.ellipse(0, r - 4, r * 0.16, 4.8, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _paintRudrakshaDetail(ctx, r, rng) {
    // Deep gnarled Panchamukhi mukhi clefts curving from pole to pole
    const mukhiCount = 5 + Math.floor(rng() * 2);
    const phase = (rng() - 0.5) * 0.28;

    for (let i = 0; i < mukhiCount; i++) {
      const frac = (i + 0.5) / mukhiCount - 0.5;
      const bowX = (frac * 1.95 + phase) * r;
      const jitterY = (rng() - 0.5) * r * 0.12;

      // Outer dark crevice shadow
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.02);
      ctx.quadraticCurveTo(bowX, jitterY, 0, r * 1.02);
      ctx.strokeStyle = 'rgba(16, 5, 1, 0.88)';
      ctx.lineWidth = r * 0.075 + rng() * 2.2;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Raised sunlit ochre ridge flanking the mukhi valley
      ctx.beginPath();
      ctx.moveTo(3.5, -r * 0.98);
      ctx.quadraticCurveTo(bowX + r * 0.085, jitterY, 3.5, r * 0.98);
      ctx.strokeStyle = 'rgba(196, 122, 72, 0.52)';
      ctx.lineWidth = r * 0.036;
      ctx.stroke();
    }

    // Brain-like rugose seed ridges & interlocking tubercles
    for (let i = 0; i < 42; i++) {
      const a = rng() * Math.PI * 2;
      const d = Math.sqrt(rng()) * r * 0.86;
      const x1 = Math.cos(a) * d;
      const y1 = Math.sin(a) * d;
      const len = r * (0.10 + rng() * 0.14);
      const dir = rng() * Math.PI * 2;
      const x2 = x1 + Math.cos(dir) * len;
      const y2 = y1 + Math.sin(dir) * len;
      const cx = (x1 + x2) * 0.5 + (rng() - 0.5) * len * 0.6;
      const cy = (y1 + y2) * 0.5 + (rng() - 0.5) * len * 0.6;

      // Dark furrow beneath ridge
      ctx.beginPath();
      ctx.moveTo(x1 + 1.6, y1 + 1.8);
      ctx.quadraticCurveTo(cx + 1.6, cy + 1.8, x2 + 1.6, y2 + 1.8);
      ctx.strokeStyle = 'rgba(18, 6, 2, 0.64)';
      ctx.lineWidth = r * 0.038;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Warm terracotta raised rugose crest
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo(cx, cy, x2, y2);
      ctx.strokeStyle = 'rgba(178, 106, 60, 0.55)';
      ctx.lineWidth = r * 0.028;
      ctx.stroke();
    }

    // Dense organic warty tubercles & micro-pores
    for (let i = 0; i < 240; i++) {
      const angle = rng() * Math.PI * 2;
      const dist = Math.sqrt(rng()) * r * 0.94;
      const px = Math.cos(angle) * dist;
      const py = Math.sin(angle) * dist;
      const pr = r * (0.016 + rng() * 0.032);

      // Deep dark pit/shadow
      ctx.fillStyle = `rgba(18, 6, 2, ${0.38 + rng() * 0.42})`;
      ctx.beginPath();
      ctx.arc(px + 1.2, py + 1.2, pr, 0, Math.PI * 2);
      ctx.fill();

      // Raised rough seed bump
      ctx.fillStyle = `rgba(192, 118, 70, ${0.26 + rng() * 0.34})`;
      ctx.beginPath();
      ctx.arc(px - 0.9, py - 0.9, pr * 0.72, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _paintTulsiDetail(ctx, r, rng) {
    // Crisp longitudinal basil-wood fibers & subtle lathe turning rings
    const tilt = (rng() - 0.5) * 0.16;
    ctx.save();
    ctx.rotate(tilt);

    for (let i = -24; i <= 24; i++) {
      const x = (i / 24) * r * 1.08;
      const wave = Math.sin(i * 0.45 + rng() * 0.6) * r * 0.07;
      ctx.beginPath();
      ctx.moveTo(x, -r * 1.12);
      ctx.bezierCurveTo(x + wave, -r * 0.35, x - wave * 0.8, r * 0.35, x + (rng() - 0.5) * 4, r * 1.12);
      ctx.strokeStyle = i % 2 === 0
        ? `rgba(116, 78, 38, ${0.22 + rng() * 0.18})`
        : `rgba(255, 242, 214, ${0.18 + rng() * 0.14})`;
      ctx.lineWidth = i % 4 === 0 ? 2.1 : 1.2;
      ctx.stroke();
    }

    // Fine dark xylem wood-pore flecks (signature of real Tulsi wood)
    for (let i = 0; i < 85; i++) {
      const px = (rng() - 0.5) * r * 1.85;
      const py = (rng() - 0.5) * r * 1.85;
      const plen = r * (0.04 + rng() * 0.09);
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + (rng() - 0.5) * 1.5, py + plen);
      ctx.strokeStyle = `rgba(92, 58, 26, ${0.28 + rng() * 0.32})`;
      ctx.lineWidth = 1.2 + rng() * 0.9;
      ctx.lineCap = 'round';
      ctx.stroke();
    }
    ctx.restore();

    // Organic concentric wood growth knot
    const kx = (rng() - 0.5) * r * 0.72;
    const ky = (rng() - 0.5) * r * 0.72;
    for (let ring = 1; ring <= 4; ring++) {
      ctx.beginPath();
      ctx.ellipse(kx, ky, ring * r * 0.045, ring * r * 0.072, tilt, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(102, 66, 30, ${0.42 - ring * 0.07})`;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  }

  _paintChandanDetail(ctx, r, rng) {
    // Rich Mysore sandalwood silky cathedral grain bands & amber resin streaks
    const tilt = (rng() - 0.5) * 0.42;
    ctx.save();
    ctx.rotate(tilt);

    for (let i = -20; i <= 20; i++) {
      const y = (i / 20) * r * 1.08;
      const arch = Math.sin((i / 20) * Math.PI) * r * 0.22 + (rng() - 0.5) * 8;
      ctx.beginPath();
      ctx.moveTo(-r * 1.15, y);
      ctx.quadraticCurveTo(0, y + arch, r * 1.15, y + (rng() - 0.5) * 6);
      ctx.strokeStyle = i % 3 === 0
        ? `rgba(116, 56, 12, ${0.28 + rng() * 0.14})`
        : i % 3 === 1
          ? `rgba(255, 212, 128, ${0.22 + rng() * 0.12})`
          : `rgba(162, 84, 22, ${0.18 + rng() * 0.10})`;
      ctx.lineWidth = i % 4 === 0 ? 2.8 : 1.5;
      ctx.stroke();
    }
    ctx.restore();

    // Warm golden oil-rubbed subsurface heartwood glow
    const glow = ctx.createRadialGradient(r * 0.18, r * 0.22, r * 0.05, r * 0.18, r * 0.22, r * 0.78);
    glow.addColorStop(0, 'rgba(255, 216, 118, 0.34)');
    glow.addColorStop(1, 'rgba(255, 216, 118, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(-r * 1.1, -r * 1.1, r * 2.2, r * 2.2);
  }

  _paintSphatikDetail(ctx, r, rng) {
    // Translucent refracted white silk cord visible straight through the clear quartz!
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.52)';
    ctx.lineWidth = r * 0.13;
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.quadraticCurveTo(r * 0.08, 0, 0, r);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(130, 172, 200, 0.38)';
    ctx.lineWidth = r * 0.05;
    ctx.stroke();
    ctx.restore();

    // Crisp geometric cut-crystal facets (signature of faceted Sphatik quartz)
    const facetAngles = [0.2, 1.15, 2.15, 3.2, 4.25, 5.25];
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < facetAngles.length; i++) {
      const a = facetAngles[i];
      const fx = Math.cos(a) * r * 0.56;
      const fy = Math.sin(a) * r * 0.56;
      if (i === 0) ctx.moveTo(fx, fy);
      else ctx.lineTo(fx, fy);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.48)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Radiating facet bevel lines to outer edge
    for (let i = 0; i < facetAngles.length; i++) {
      const a = facetAngles[i];
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.56, Math.sin(a) * r * 0.56);
      ctx.lineTo(Math.cos(a + 0.12) * r * 0.96, Math.sin(a + 0.12) * r * 0.96);
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(255, 255, 255, 0.42)' : 'rgba(176, 224, 252, 0.36)';
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }
    ctx.restore();

    // Bright internal caustic refraction core (lower-right opposite light source)
    const caustic = ctx.createRadialGradient(
      r * 0.28,
      r * 0.30,
      r * 0.04,
      r * 0.22,
      r * 0.24,
      r * 0.64
    );
    caustic.addColorStop(0.0, 'rgba(255, 255, 255, 0.92)');
    caustic.addColorStop(0.38, 'rgba(210, 242, 255, 0.56)');
    caustic.addColorStop(0.76, 'rgba(182, 210, 255, 0.22)');
    caustic.addColorStop(1.0, 'rgba(148, 198, 224, 0)');
    ctx.fillStyle = caustic;
    ctx.fillRect(-r, -r, r * 2, r * 2);

    // Subtle prismatic quartz dispersion arc
    ctx.beginPath();
    ctx.arc(r * 0.04, r * 0.04, r * 0.78, Math.PI * 0.04, Math.PI * 0.46);
    ctx.strokeStyle = 'rgba(202, 240, 255, 0.65)';
    ctx.lineWidth = 3.8;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(r * 0.04, r * 0.04, r * 0.84, Math.PI * 0.12, Math.PI * 0.40);
    ctx.strokeStyle = 'rgba(232, 206, 255, 0.38)';
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }

  _paintKamalGattaDetail(ctx, r, rng) {
    // Bold longitudinal lotus-seed coat cracks & striations with pale weathered edges
    for (let i = -6; i <= 6; i++) {
      const x = (i / 6) * r * 0.82;
      const jitterX = (rng() - 0.5) * 5;
      ctx.beginPath();
      ctx.moveTo(x * 0.22, -r * 1.02);
      ctx.quadraticCurveTo(x + jitterX, 0, x * 0.22, r * 1.02);
      ctx.strokeStyle = 'rgba(12, 5, 3, 0.68)';
      ctx.lineWidth = i % 2 === 0 ? 2.4 : 1.5;
      ctx.stroke();

      if (i % 2 === 0) {
        ctx.beginPath();
        ctx.moveTo(x * 0.22 + 2, -r * 0.96);
        ctx.quadraticCurveTo(x + jitterX + 2.4, 0, x * 0.22 + 2, r * 0.96);
        ctx.strokeStyle = 'rgba(156, 114, 86, 0.36)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }

    // Natural dry lotus-nut shell micro-pitting
    for (let i = 0; i < 110; i++) {
      const angle = rng() * Math.PI * 2;
      const dist = Math.sqrt(rng()) * r * 0.92;
      const px = Math.cos(angle) * dist;
      const py = Math.sin(angle) * dist;
      const pr = r * (0.015 + rng() * 0.026);
      ctx.fillStyle = `rgba(12, 5, 3, ${0.42 + rng() * 0.30})`;
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(148, 108, 84, 0.26)';
      ctx.beginPath();
      ctx.arc(px - 0.9, py - 0.9, pr * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _ensureSumeruSprite() {
    if (this.sumeruSprite) return;
    const off = createOffscreenCanvas(SUMERU_SPRITE_SIZE, SUMERU_SPRITE_SIZE);
    if (!off || typeof off.getContext !== 'function') return;
    const ctx = off.getContext('2d');
    if (!ctx) return;

    const size = SUMERU_SPRITE_SIZE;
    const cx = size * 0.5;
    const cy = size * 0.54;
    const r = size * 0.34;

    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.translate(cx, cy);

    // 1. Antique brushed-gold Sumeru sphere
    const g = ctx.createRadialGradient(-r * 0.30, -r * 0.32, r * 0.08, 0, 0, r * 1.1);
    g.addColorStop(0.0, '#FFF2B2');
    g.addColorStop(0.28, '#E6B64E');
    g.addColorStop(0.68, '#B88122');
    g.addColorStop(1.0, '#6E470D');
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = g;
    ctx.fill();

    // Brushed gold lathe micro-rings
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.clip();
    for (let i = -10; i <= 10; i++) {
      ctx.beginPath();
      ctx.ellipse(0, i * (r * 0.095), r * 1.1, r * 0.18, 0, 0, Math.PI * 2);
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(255, 246, 200, 0.14)' : 'rgba(92, 56, 8, 0.16)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.restore();

    // Equatorial engraved temple band
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.98, r * 0.20, 0, 0, Math.PI);
    ctx.strokeStyle = 'rgba(255, 240, 178, 0.65)';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // 2. 3-tier filigree crown cap at top of Sumeru bead
    const tiers = [
      { y: -r * 0.88, rx: r * 0.54, ry: r * 0.17, color: '#D49E32' },
      { y: -r * 1.06, rx: r * 0.38, ry: r * 0.14, color: '#E8BC58' },
      { y: -r * 1.22, rx: r * 0.22, ry: r * 0.11, color: '#FFF0A8' },
    ];
    for (const tier of tiers) {
      const tg = ctx.createLinearGradient(-tier.rx, tier.y, tier.rx, tier.y);
      tg.addColorStop(0, '#7A5010');
      tg.addColorStop(0.35, tier.color);
      tg.addColorStop(0.65, '#FFF5C4');
      tg.addColorStop(1, '#6E450C');
      ctx.fillStyle = tg;
      ctx.beginPath();
      ctx.ellipse(0, tier.y, tier.rx, tier.ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(92, 54, 6, 0.55)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Top filigree lotus finial ring
    ctx.beginPath();
    ctx.arc(0, -r * 1.35, r * 0.11, 0, Math.PI * 2);
    ctx.fillStyle = '#F5CF6B';
    ctx.fill();
    ctx.strokeStyle = '#7A5010';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Bottom gold collar
    ctx.beginPath();
    ctx.ellipse(0, r * 0.94, r * 0.42, r * 0.12, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#C9922A';
    ctx.fill();

    // Metallic specular highlight
    const spec = ctx.createRadialGradient(-r * 0.34, -r * 0.34, 1, -r * 0.28, -r * 0.28, r * 0.42);
    spec.addColorStop(0, 'rgba(255, 255, 240, 0.78)');
    spec.addColorStop(0.5, 'rgba(255, 236, 170, 0.22)');
    spec.addColorStop(1, 'rgba(255, 236, 170, 0)');
    ctx.fillStyle = spec;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
    this.sumeruSprite = off;
  }

  // ---------------------------------------------------------------------------
  // Battery-Smart Render Loop & Physics Integration
  // ---------------------------------------------------------------------------

  _wake() {
    if (this.isDestroyed || this.isPaused) return;
    if (typeof requestAnimationFrame !== 'function') {
      this._render();
      return;
    }
    if (this.rafId === null) {
      this.lastTime = 0;
      this.rafId = requestAnimationFrame(this._boundTick);
    }
  }

  _isSumeruVisible() {
    const n = this.beadsPerMala;
    if (n <= 0) return false;
    const rem = posMod(this.currentBead, n);
    const distToBoundary = Math.min(rem, n - rem);
    return distToBoundary <= VISIBLE_HALF_SPAN + 1;
  }

  _hasActiveAnimation() {
    if (Math.abs(this.springPos) > 0.0008 || Math.abs(this.springVel) > 0.0008) return true;
    if (Math.abs(this.squashPos - 1) > 0.0008 || Math.abs(this.squashVel) > 0.0008) return true;
    if (Math.abs(this.dragVisualOffset) > 0.0008) return true;
    if (this.ripples.length > 0 || this.mantras.length > 0 || this.petals.length > 0) return true;
    if (this.auraAlpha > 0.002) return true;
    if (Math.abs(this.veilAlpha - this.veilTarget) > 0.002) return true;
    if (
      this._isSumeruVisible() &&
      (Math.abs(this.tasselTheta1) > 0.001 ||
        Math.abs(this.tasselOmega1) > 0.001 ||
        Math.abs(this.tasselTheta2) > 0.001 ||
        Math.abs(this.tasselOmega2) > 0.001)
    ) {
      return true;
    }
    return false;
  }

  _tick(timestamp) {
    this.rafId = null;
    if (this.isDestroyed || this.isPaused) return;

    const dt = this.lastTime > 0 ? clamp((timestamp - this.lastTime) / 1000, 0.001, 0.05) : 1 / 60;
    this.lastTime = timestamp;

    this._stepPhysics(dt);
    this._render();

    if (this._hasActiveAnimation() && typeof requestAnimationFrame === 'function') {
      this.rafId = requestAnimationFrame(this._boundTick);
    }
  }

  _stepPhysics(dt) {
    // 1. Underdamped spring physics for bead scroll offset (k=280, c=26, m=1)
    // Substep twice for rock-solid stability even at 60Hz or 120Hz
    const subSteps = 2;
    const subDt = dt / subSteps;
    for (let s = 0; s < subSteps; s++) {
      const accel = (-SPRING_K * this.springPos - SPRING_C * this.springVel) / SPRING_M;
      this.springVel += accel * subDt;
      this.springPos += this.springVel * subDt;
    }
    if (Math.abs(this.springPos) < 0.0006 && Math.abs(this.springVel) < 0.0006) {
      this.springPos = 0;
      this.springVel = 0;
    }

    // 2. Focal bead squash-and-settle spring (0.95 -> 1.03 -> 1.0)
    if (!this.isDragging) {
      const sqAccel = -320 * (this.squashPos - 1) - 20 * this.squashVel;
      this.squashVel += sqAccel * dt;
      this.squashPos += this.squashVel * dt;
      if (Math.abs(this.squashPos - 1) < 0.0006 && Math.abs(this.squashVel) < 0.0006) {
        this.squashPos = 1;
        this.squashVel = 0;
      }
    }

    // 3. Sumeru silk tassel 2-node damped pendulum
    const gOverL1 = 22.0;
    const gOverL2 = 28.0;
    const damp1 = 3.2;
    const damp2 = 3.8;
    const couple = 8.5;

    const alpha1 =
      -gOverL1 * Math.sin(this.tasselTheta1) -
      damp1 * this.tasselOmega1 +
      couple * (this.tasselTheta2 - this.tasselTheta1) * 0.25;
    const alpha2 =
      -gOverL2 * Math.sin(this.tasselTheta2) -
      damp2 * this.tasselOmega2 -
      couple * (this.tasselTheta2 - this.tasselTheta1) * 0.55;

    this.tasselOmega1 += alpha1 * dt;
    this.tasselTheta1 = clamp(this.tasselTheta1 + this.tasselOmega1 * dt, -1.1, 1.1);
    this.tasselOmega2 += alpha2 * dt;
    this.tasselTheta2 = clamp(this.tasselTheta2 + this.tasselOmega2 * dt, -1.35, 1.35);

    if (
      Math.abs(this.tasselTheta1) < 0.0008 &&
      Math.abs(this.tasselOmega1) < 0.0008 &&
      Math.abs(this.tasselTheta2) < 0.0008 &&
      Math.abs(this.tasselOmega2) < 0.0008
    ) {
      this.tasselTheta1 = 0;
      this.tasselOmega1 = 0;
      this.tasselTheta2 = 0;
      this.tasselOmega2 = 0;
    }

    // 4. Touch ripples
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const rp = this.ripples[i];
      rp.age += dt;
      if (rp.age >= rp.duration) {
        this.ripples.splice(i, 1);
      }
    }

    // 5. Floating Devanagari mantra texts
    for (let i = this.mantras.length - 1; i >= 0; i--) {
      const m = this.mantras[i];
      m.age += dt;
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      m.vy *= Math.pow(0.45, dt);
      if (m.age >= m.duration) {
        this.mantras.splice(i, 1);
      }
    }

    // 6. Pushpanjali marigold & lotus petals
    for (let i = this.petals.length - 1; i >= 0; i--) {
      const p = this.petals[i];
      p.age += dt;
      p.y += p.vy * dt;
      p.x += (p.vx + Math.sin(p.age * p.swayFreq + p.swayPhase) * p.swayAmp) * dt;
      p.rotation += p.rotSpeed * dt;
      if (p.age >= p.duration || p.y > this.height + 40) {
        this.petals.splice(i, 1);
      }
    }

    // 7. Diya radial aura bloom decay
    if (this.auraAlpha > 0) {
      const decayRate = this.auraBoost > 0.5 ? 0.55 : 1.15;
      this.auraAlpha = Math.max(0, this.auraAlpha - decayRate * dt);
      this.auraBoost = Math.max(0, this.auraBoost - 0.65 * dt);
    }

    // 8. Dhyana veil smooth transition
    if (Math.abs(this.veilAlpha - this.veilTarget) > 0.001) {
      this.veilAlpha = lerp(this.veilAlpha, this.veilTarget, 1 - Math.exp(-6.5 * dt));
    } else {
      this.veilAlpha = this.veilTarget;
    }
  }

  // ---------------------------------------------------------------------------
  // Rendering Pipeline
  // ---------------------------------------------------------------------------

  _render() {
    const ctx = this.ctx;
    if (!ctx || this.isDestroyed) return;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    const theme = THEME_CONFIGS[this.themeId] || THEME_CONFIGS.dhyana;
    const matCfg = MATERIAL_CONFIGS[this.materialId] || MATERIAL_CONFIGS.rudraksha;
    const focal = this._sampleStrand(0.5);
    const baseR = this._getBaseBeadRadius();
    const spacing = this._getBeadSpacingPx();

    // Layer 1: Warm diya radial aura bloom behind focal bead
    if (this.auraAlpha > 0.002) {
      const auraR = baseR * 4.8 * this.auraRadiusScale;
      const auraGrad = ctx.createRadialGradient(focal.x, focal.y, baseR * 0.2, focal.x, focal.y, auraR);
      auraGrad.addColorStop(0, theme.auraInner);
      auraGrad.addColorStop(0.45, theme.auraMid);
      auraGrad.addColorStop(1, theme.auraOuter);
      ctx.save();
      ctx.globalAlpha = clamp(this.auraAlpha, 0, 1);
      ctx.fillStyle = auraGrad;
      ctx.beginPath();
      ctx.arc(focal.x, focal.y, auraR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Layer 2: Subtle Dhyana veil behind the focal bead if active
    if (this.veilAlpha > 0.002) {
      ctx.save();
      ctx.globalAlpha = this.veilAlpha;
      ctx.fillStyle = theme.veilColor;
      ctx.fillRect(0, 0, this.width, this.height);
      ctx.restore();
    }

    // Layer 3: Twisted braided cord along the strand
    this._drawBraidedCord(ctx, matCfg, theme);

    // Layer 4: Subtle focal ring indicator around thumb target bead
    ctx.save();
    ctx.beginPath();
    ctx.arc(focal.x, focal.y, baseR * 1.24 * this.squashPos, 0, Math.PI * 2);
    ctx.strokeStyle = theme.focalRing;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();

    // Layer 5: Beads along the strand (including Golden Sumeru Bead & Silk Tassel)
    const visualOffset = this.springPos + this.dragVisualOffset;
    const stepU = spacing / this.strandLength;
    const sprites = this.spriteCache.get(this.materialId) || [];

    // Draw outer beads first, focal bead last so focal bead always layers cleanly on top
    const shadowSprite = this.shadowSpriteCache.get(this.themeId) || null;
    for (const relIdx of DRAW_ORDER) {
      const shiftedIdx = relIdx + visualOffset;
      const u = 0.5 + shiftedIdx * stepU;
      if (u < -0.06 || u > 1.06) continue;

      const pt = this._sampleStrand(u);
      const distFromCenter = Math.abs(shiftedIdx);

      // Smooth scale taper & edge alpha fade
      const taper = clamp(1 - distFromCenter * 0.032, 0.84, 1.0);
      let edgeAlpha = clamp(1 - Math.max(0, Math.abs(u - 0.5) - 0.34) / 0.16, 0, 1);
      // Dissolve beads smoothly behind top counter and bottom quick-action bar
      if (this.height > 200) {
        const topFade = clamp((pt.y - this.height * 0.09) / (this.height * 0.11), 0, 1);
        const botFade = clamp((this.height * 0.91 - pt.y) / (this.height * 0.11), 0, 1);
        edgeAlpha *= Math.min(topFade, botFade);
      }
      if (edgeAlpha <= 0.01) continue;

      const beadGlobalIdx = this.totalBeadOffset + relIdx;
      const isSumeru =
        this.beadsPerMala > 0 &&
        beadGlobalIdx >= 0 &&
        posMod(beadGlobalIdx, this.beadsPerMala) === 0;

      const isFocal = relIdx === 0;
      const squash = isFocal ? this.squashPos : 1;
      const radius = baseR * taper * squash * (isSumeru ? 1.28 : 1.0);

      // Ambient occlusion shadow beneath bead (pre-rendered 64x64 sprite)
      ctx.save();
      ctx.globalAlpha = edgeAlpha * (isFocal ? 0.95 : 0.72);
      const shadowOffsetX = radius * 0.16;
      const shadowOffsetY = radius * 0.24;
      const shadowR = radius * 1.12;
      if (shadowSprite) {
        ctx.drawImage(
          shadowSprite,
          pt.x + shadowOffsetX - shadowR,
          pt.y + shadowOffsetY - shadowR,
          shadowR * 2,
          shadowR * 2
        );
      } else {
        ctx.fillStyle = theme.shadowColor;
        ctx.beginPath();
        ctx.arc(pt.x + shadowOffsetX, pt.y + shadowOffsetY, shadowR * 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Draw bead (Sumeru crown + silk tassel OR material bead sprite)
      const angle = Math.atan2(pt.ty, pt.tx) - Math.PI * 0.5;
      ctx.save();
      ctx.globalAlpha = edgeAlpha;
      ctx.translate(pt.x, pt.y);

      if (isSumeru) {
        this._drawSumeruAndTassel(ctx, radius, angle, theme);
      } else {
        ctx.rotate(angle);
        const sprite = sprites[posMod(beadGlobalIdx, VARIATION_COUNT)];
        const drawSize = radius / 0.42;
        if (sprite) {
          ctx.drawImage(sprite, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
        } else {
          // Fallback circle if offscreen canvas unavailable
          ctx.beginPath();
          ctx.arc(0, 0, radius, 0, Math.PI * 2);
          ctx.fillStyle = matCfg.baseStops[1];
          ctx.fill();
        }
      }
      ctx.restore();
    }

    // Layer 6: Expanding golden touch ripples
    for (const rp of this.ripples) {
      const progress = clamp(rp.age / rp.duration, 0, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      const currR = lerp(rp.radius, rp.maxRadius, eased);
      const currA = rp.alpha * (1 - progress);
      ctx.save();
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, currR, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${theme.rippleColor}, ${currA.toFixed(3)})`;
      ctx.lineWidth = rp.lineWidth * (1 - progress * 0.5);
      ctx.stroke();
      ctx.restore();
    }

    // Layer 7: Floating translucent Devanagari mantra text
    for (const m of this.mantras) {
      const p = clamp(m.age / m.duration, 0, 1);
      const fadeIn = clamp(p / 0.16, 0, 1);
      const fadeOut = 1 - clamp((p - 0.52) / 0.48, 0, 1);
      const alpha = fadeIn * fadeOut * 0.92;
      if (alpha <= 0.01) continue;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `600 ${Math.round(clamp(baseR * 0.62, 16, 24))}px "Noto Sans Devanagari", "Tiro Devanagari Sanskrit", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = theme.shadowColor;
      ctx.fillText(m.text, m.x + 1, m.y + 1);
      ctx.fillStyle = theme.mantraFill;
      ctx.fillText(m.text, m.x, m.y);
      ctx.restore();
    }

    // Layer 8: Pushpanjali vector marigold & lotus petals
    for (const petal of this.petals) {
      this._drawPetal(ctx, petal);
    }

    ctx.restore();
  }

  _drawBraidedCord(ctx, matCfg, theme) {
    const samples = this.strandSamples;
    if (samples.length < 2) return;

    const cordWidth = clamp(this._getBaseBeadRadius() * 0.16, 4, 6.5);

    // Cord soft drop shadow
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(samples[0].x + 3, samples[0].y + 5);
    for (let i = 1; i < samples.length; i++) {
      ctx.lineTo(samples[i].x + 3, samples[i].y + 5);
    }
    ctx.strokeStyle = theme.shadowColor;
    ctx.lineWidth = cordWidth + 2;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Base cord core
    ctx.beginPath();
    ctx.moveTo(samples[0].x, samples[0].y);
    for (let i = 1; i < samples.length; i++) {
      ctx.lineTo(samples[i].x, samples[i].y);
    }
    ctx.strokeStyle = matCfg.cord.dark;
    ctx.lineWidth = cordWidth + 1.2;
    ctx.stroke();

    ctx.strokeStyle = matCfg.cord.base;
    ctx.lineWidth = cordWidth;
    ctx.stroke();

    // Twisted 2-strand braid highlights along curve normals
    const twistStep = 2;
    const offset = cordWidth * 0.28;
    ctx.lineWidth = cordWidth * 0.42;
    ctx.strokeStyle = matCfg.cord.light;
    ctx.lineCap = 'round';

    ctx.beginPath();
    for (let i = 0; i < samples.length - twistStep; i += twistStep) {
      const a = samples[i];
      const b = samples[i + twistStep];
      const sign = ((i / twistStep) & 1) === 0 ? 1 : -1;
      ctx.moveTo(a.x + a.nx * offset * sign, a.y + a.ny * offset * sign);
      ctx.lineTo(b.x - b.nx * offset * sign, b.y - b.ny * offset * sign);
    }
    ctx.stroke();
    ctx.restore();
  }

  _drawSumeruAndTassel(ctx, radius, strandAngle, theme) {
    // Draw 5-strand silk tassel hanging from Sumeru crown (gravity-aligned + 2-node damped pendulum)
    const crownAttachX = -Math.sin(strandAngle) * (radius * 0.95);
    const crownAttachY = Math.cos(strandAngle) * (radius * 0.95);

    const len1 = radius * 1.05;
    const len2 = radius * 1.18;

    const midX = crownAttachX + Math.sin(this.tasselTheta1) * len1;
    const midY = crownAttachY + Math.cos(this.tasselTheta1) * len1;
    const tipX = midX + Math.sin(this.tasselTheta2) * len2;
    const tipY = midY + Math.cos(this.tasselTheta2) * len2;

    const colors = theme.tasselColors;
    ctx.save();
    ctx.lineCap = 'round';

    // 5 graceful silk strands fanning slightly toward the tip
    for (let s = 0; s < 5; s++) {
      const spread = (s - 2) * (radius * 0.13);
      const midSpread = spread * 0.45;
      ctx.beginPath();
      ctx.moveTo(crownAttachX, crownAttachY);
      ctx.quadraticCurveTo(
        midX + midSpread,
        midY,
        tipX + spread,
        tipY + Math.abs(s - 2) * -1.8
      );
      ctx.strokeStyle = colors[s % colors.length];
      ctx.lineWidth = clamp(radius * 0.075, 2.0, 3.4);
      ctx.stroke();
    }

    // Gold tassel binding knot
    ctx.beginPath();
    ctx.arc(crownAttachX, crownAttachY, radius * 0.16, 0, Math.PI * 2);
    ctx.fillStyle = '#E8BC58';
    ctx.fill();
    ctx.strokeStyle = '#7A5010';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    // Draw pre-rendered antique brushed-gold Sumeru crown bead
    ctx.save();
    ctx.rotate(strandAngle);
    const drawSize = radius / 0.34;
    if (this.sumeruSprite) {
      ctx.drawImage(this.sumeruSprite, -drawSize * 0.5, -drawSize * 0.54, drawSize, drawSize);
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fillStyle = '#D49E32';
      ctx.fill();
    }
    ctx.restore();
  }

  _drawPetal(ctx, p) {
    const progress = clamp(p.age / p.duration, 0, 1);
    const fadeIn = clamp(progress / 0.12, 0, 1);
    const fadeOut = 1 - clamp((progress - 0.68) / 0.32, 0, 1);
    const alpha = fadeIn * fadeOut * 0.92;
    if (alpha <= 0.01) return;

    const tumble = 0.45 + 0.55 * Math.abs(Math.cos(p.age * p.tumbleSpeed + p.tumblePhase));
    const s = p.size;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rotation);
    ctx.scale(1, tumble);

    if (p.type === 'lotus') {
      // Pointed lotus petal with bezier curves
      ctx.beginPath();
      ctx.moveTo(0, -s);
      ctx.bezierCurveTo(s * 0.72, -s * 0.35, s * 0.65, s * 0.55, 0, s);
      ctx.bezierCurveTo(-s * 0.65, s * 0.55, -s * 0.72, -s * 0.35, 0, -s);
      ctx.closePath();
      ctx.fillStyle = p.color.fill;
      ctx.fill();
      ctx.strokeStyle = p.color.edge;
      ctx.lineWidth = 0.8;
      ctx.stroke();

      // Delicate center petal vein
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.72);
      ctx.quadraticCurveTo(s * 0.06, 0, 0, s * 0.75);
      ctx.strokeStyle = p.color.vein;
      ctx.lineWidth = 0.7;
      ctx.stroke();
    } else {
      // Scalloped marigold petal with bezier curves
      ctx.beginPath();
      ctx.moveTo(0, s * 0.85);
      ctx.bezierCurveTo(-s * 0.85, s * 0.35, -s * 0.95, -s * 0.55, -s * 0.35, -s * 0.88);
      ctx.quadraticCurveTo(0, -s * 0.58, s * 0.35, -s * 0.88);
      ctx.bezierCurveTo(s * 0.95, -s * 0.55, s * 0.85, s * 0.35, 0, s * 0.85);
      ctx.closePath();
      ctx.fillStyle = p.color.fill;
      ctx.fill();
      ctx.strokeStyle = p.color.edge;
      ctx.lineWidth = 0.75;
      ctx.stroke();
    }

    ctx.restore();
  }
}

export default MalaCanvasEngine;
