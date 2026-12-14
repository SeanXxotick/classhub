/**
 * Bespoke, lightweight Web Audio sound effects for every Pop & Signature hero sprite.
 * Zero external assets, instant playback, polite volume levels, and safe browser autoplay handling.
 */

let sharedCtx: AudioContext | null = null;
let cachedNoiseBuffer: AudioBuffer | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    if (!sharedCtx) sharedCtx = new Ctor();
    if (sharedCtx.state === 'suspended') void sharedCtx.resume().catch(() => undefined);
    return sharedCtx;
  } catch {
    return null;
  }
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (cachedNoiseBuffer && cachedNoiseBuffer.sampleRate === ctx.sampleRate) {
    return cachedNoiseBuffer;
  }
  const length = Math.floor(ctx.sampleRate * 1.2);
  const buf = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  cachedNoiseBuffer = buf;
  return buf;
}

function tone(
  ctx: AudioContext,
  opts: {
    type?: OscillatorType;
    freq: number;
    endFreq?: number;
    start?: number;
    attack?: number;
    duration: number;
    gain: number;
    filterHz?: number;
  },
): void {
  const start = opts.start ?? ctx.currentTime;
  const attack = opts.attack ?? 0.008;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();

  osc.type = opts.type ?? 'sine';
  osc.frequency.setValueAtTime(opts.freq, start);
  if (opts.endFreq && opts.endFreq !== opts.freq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.endFreq), start + opts.duration);
  }

  g.gain.setValueAtTime(0.0001, start);
  g.gain.linearRampToValueAtTime(opts.gain, start + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, start + opts.duration);

  if (opts.filterHz) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(opts.filterHz, start);
    osc.connect(f);
    f.connect(g);
  } else {
    osc.connect(g);
  }

  g.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + opts.duration + 0.02);
}

function noiseBurst(
  ctx: AudioContext,
  opts: {
    start?: number;
    duration: number;
    gain: number;
    filterType?: BiquadFilterType;
    freq: number;
    endFreq?: number;
    q?: number;
    attack?: number;
  },
): void {
  const start = opts.start ?? ctx.currentTime;
  const attack = opts.attack ?? 0.006;
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = opts.filterType ?? 'bandpass';
  filter.Q.setValueAtTime(opts.q ?? 1.5, start);
  filter.frequency.setValueAtTime(opts.freq, start);
  if (opts.endFreq && opts.endFreq !== opts.freq) {
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, opts.endFreq), start + opts.duration);
  }

  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, start);
  g.gain.linearRampToValueAtTime(opts.gain, start + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, start + opts.duration);

  src.connect(filter);
  filter.connect(g);
  g.connect(ctx.destination);
  src.start(start);
  src.stop(start + opts.duration + 0.02);
}

/* ------------------------------------------------------------------ 1. Kawaii Pink */
const KAWAII_SCALE = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];

/** Bubbly pastel anime chime that climbs gently with tap combo. */
export function playKawaiiTap(combo: number): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const base = KAWAII_SCALE[Math.min(KAWAII_SCALE.length - 1, Math.max(0, combo - 1))];
    // Cute soft pop + sparkle harmonic
    tone(ctx, { type: 'sine', freq: base * 0.78, endFreq: base, start: now, duration: 0.14, gain: 0.075 });
    tone(ctx, { type: 'triangle', freq: base * 1.5, start: now + 0.045, duration: 0.19, gain: 0.04, filterHz: 3400 });
  } catch {
    /* ignore audio errors */
  }
}

/* ------------------------------------------------------------------ 1b. Calico Cat */
/** Playful soft plop when dropping a fresh pixel fish in front of kitty. */
export function playCalicoFishDrop(): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    tone(ctx, { type: 'sine', freq: 310, endFreq: 660, start: now, attack: 0.005, duration: 0.11, gain: 0.08 });
    tone(ctx, { type: 'triangle', freq: 740, endFreq: 880, start: now + 0.055, attack: 0.006, duration: 0.12, gain: 0.04 });
  } catch {
    /* ignore audio errors */
  }
}

/** Cute crispy pixel chomp as kitty bites into the fish. */
export function playCalicoChomp(bitesLeft: number): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const lift = (3 - Math.max(0, Math.min(3, bitesLeft))) * 45;
    // Crisp bite crunch
    noiseBurst(ctx, {
      start: now,
      duration: 0.065,
      gain: 0.08,
      filterType: 'bandpass',
      freq: 1500 + lift * 4,
      endFreq: 800,
      q: 2.2,
    });
    // Snappy cute "nom!" pitch dip
    tone(ctx, {
      type: 'triangle',
      freq: 420 + lift,
      endFreq: 210 + lift * 0.5,
      start: now,
      attack: 0.004,
      duration: 0.09,
      gain: 0.065,
      filterHz: 1800,
    });
  } catch {
    /* ignore audio errors */
  }
}

/** Warm kitty purr-trill + sweet rising meow-chirp when the whole fish is finished. */
export function playCalicoPurr(): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    // Sweet rising "mrrp!" chirp
    const chirp = ctx.createOscillator();
    const chirpGain = ctx.createGain();
    chirp.type = 'sine';
    chirp.frequency.setValueAtTime(520, now);
    chirp.frequency.exponentialRampToValueAtTime(840, now + 0.11);
    chirp.frequency.exponentialRampToValueAtTime(700, now + 0.24);
    chirpGain.gain.setValueAtTime(0.0001, now);
    chirpGain.gain.linearRampToValueAtTime(0.075, now + 0.025);
    chirpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
    chirp.connect(chirpGain);
    chirpGain.connect(ctx.destination);
    chirp.start(now);
    chirp.stop(now + 0.3);

    // Gentle rumbling purr (low sine amplitude-modulated at ~24Hz)
    const purr = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoDepth = ctx.createGain();
    const purrGain = ctx.createGain();
    purr.type = 'triangle';
    purr.frequency.setValueAtTime(115, now + 0.06);
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(24, now + 0.06);
    lfoDepth.gain.setValueAtTime(0.022, now + 0.06);
    purrGain.gain.setValueAtTime(0.0001, now + 0.06);
    purrGain.gain.linearRampToValueAtTime(0.042, now + 0.16);
    purrGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.62);

    const low = ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.setValueAtTime(340, now + 0.06);

    lfo.connect(lfoDepth);
    lfoDepth.connect(purrGain.gain);
    purr.connect(low);
    low.connect(purrGain);
    purrGain.connect(ctx.destination);
    purr.start(now + 0.06);
    lfo.start(now + 0.06);
    purr.stop(now + 0.65);
    lfo.stop(now + 0.65);
  } catch {
    /* ignore audio errors */
  }
}

/* ------------------------------------------------------------------ 2. Claude Code */
/** Crisp terminal key-tap + understated 2-tone CLI thinking start blip. */
export function playClaudeThink(): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    // Soft mechanical key click
    noiseBurst(ctx, { start: now, duration: 0.022, gain: 0.045, filterType: 'highpass', freq: 2400, q: 1 });
    // Calm two-step CLI prompt tones
    tone(ctx, { type: 'triangle', freq: 440, start: now + 0.01, duration: 0.08, gain: 0.05, filterHz: 1800 });
    tone(ctx, { type: 'triangle', freq: 587.33, start: now + 0.07, duration: 0.11, gain: 0.048, filterHz: 1800 });
  } catch {
    /* ignore audio errors */
  }
}

/** Clean, quiet completion chime when Claude finishes thinking. */
export function playClaudeDone(): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    tone(ctx, { type: 'sine', freq: 659.25, start: now, duration: 0.16, gain: 0.048 });
    tone(ctx, { type: 'sine', freq: 987.77, start: now + 0.06, duration: 0.24, gain: 0.052 });
  } catch {
    /* ignore audio errors */
  }
}

/* ------------------------------------------------------------------ 3. Matcha Ghibli */
/** Airy meadow wind whoosh with delicate Japanese porch wind-chime harmonics. */
export function playMatchaBreeze(): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    // Gentle swelling breeze whoosh
    const src = ctx.createBufferSource();
    src.buffer = getNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.setValueAtTime(2.6, now);
    bp.frequency.setValueAtTime(340, now);
    bp.frequency.exponentialRampToValueAtTime(980, now + 0.26);
    bp.frequency.exponentialRampToValueAtTime(420, now + 0.72);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.052, now + 0.16);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.76);
    src.connect(bp);
    bp.connect(g);
    g.connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.8);

    // Two soft pentatonic wind chimes
    tone(ctx, { type: 'sine', freq: 1174.66, start: now + 0.08, attack: 0.015, duration: 0.42, gain: 0.032 });
    tone(ctx, { type: 'sine', freq: 1567.98, start: now + 0.2, attack: 0.015, duration: 0.46, gain: 0.026 });
  } catch {
    /* ignore audio errors */
  }
}

/* ------------------------------------------------------------------ 4. Minecraft */
/** Chunky retro dirt/grass mining thud for Crack 1 and Crack 2. */
export function playMinecraftHit(stage: number): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const pitch = stage === 0 ? 150 : 185;
    noiseBurst(ctx, {
      start: now,
      duration: 0.07,
      gain: 0.085,
      filterType: 'lowpass',
      freq: 920 + stage * 260,
      q: 1.2,
    });
    tone(ctx, {
      type: 'square',
      freq: pitch,
      endFreq: 72,
      start: now,
      attack: 0.003,
      duration: 0.075,
      gain: 0.055,
      filterHz: 600,
    });
  } catch {
    /* ignore audio errors */
  }
}

/** Block shatter crunch + bright retro "+1 XP" orb ding. */
export function playMinecraftBreak(): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    // Block break pop + gravel burst
    noiseBurst(ctx, { start: now, duration: 0.11, gain: 0.095, filterType: 'bandpass', freq: 1100, endFreq: 420, q: 1.1 });
    tone(ctx, { type: 'square', freq: 180, endFreq: 68, start: now, attack: 0.003, duration: 0.08, gain: 0.055, filterHz: 540 });
    // Classic bright XP orb sparkle chime
    tone(ctx, { type: 'sine', freq: 1318.51, start: now + 0.085, attack: 0.005, duration: 0.22, gain: 0.06 });
    tone(ctx, { type: 'sine', freq: 1760.0, start: now + 0.145, attack: 0.005, duration: 0.28, gain: 0.052 });
  } catch {
    /* ignore audio errors */
  }
}

/* ------------------------------------------------------------------ 5. Synthwave '84 */
/** Analog 80s neon synth filter-sweep chord + radar shimmer. */
export function playSynthwavePulse(): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.setValueAtTime(5.5, now);
    filter.frequency.setValueAtTime(280, now);
    filter.frequency.exponentialRampToValueAtTime(2400, now + 0.14);
    filter.frequency.exponentialRampToValueAtTime(420, now + 0.56);

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, now);
    master.gain.linearRampToValueAtTime(0.058, now + 0.025);
    master.gain.exponentialRampToValueAtTime(0.0001, now + 0.58);

    filter.connect(master);
    master.connect(ctx.destination);

    // Warm detuned 80s fifth/ninth voices
    [220, 221.4, 329.63, 493.88].forEach((freq) => {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      osc.connect(filter);
      osc.start(now);
      osc.stop(now + 0.62);
    });
  } catch {
    /* ignore audio errors */
  }
}

/* ------------------------------------------------------------------ 6. Spotify */
/** Studio beat switch: punchy upbeat drop vs mellow lo-fi Rhodes chill chord. */
export function playSpotifyBeat(hyped: boolean): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    if (hyped) {
      // Soft punchy kick + crisp hi-hat + bright upbeat studio chord
      tone(ctx, { type: 'sine', freq: 135, endFreq: 46, start: now, attack: 0.003, duration: 0.14, gain: 0.11 });
      noiseBurst(ctx, { start: now + 0.08, duration: 0.04, gain: 0.036, filterType: 'highpass', freq: 6200, q: 1 });
      [392.0, 493.88, 587.33, 739.99].forEach((f, idx) => {
        tone(ctx, {
          type: 'triangle',
          freq: f,
          start: now + 0.015 + idx * 0.014,
          attack: 0.008,
          duration: 0.34,
          gain: 0.032,
          filterHz: 2400,
        });
      });
    } else {
      // Warm lo-fi Rhodes chill-out chord
      [349.23, 440.0, 523.25, 659.25].forEach((f, idx) => {
        tone(ctx, {
          type: 'sine',
          freq: f,
          start: now + idx * 0.022,
          attack: 0.014,
          duration: 0.42,
          gain: 0.032,
        });
      });
    }
  } catch {
    /* ignore audio errors */
  }
}

/* ------------------------------------------------------------------ 7. Goth */
/** Atmospheric dark moonlit bell toll + faint fluttering bat-wing rustle. */
export function playGothEclipse(): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    // Deep velvet minor cathedral bell harmonics
    tone(ctx, { type: 'sine', freq: 220, start: now, attack: 0.01, duration: 0.85, gain: 0.068 });
    tone(ctx, { type: 'sine', freq: 261.63, start: now + 0.01, attack: 0.012, duration: 0.72, gain: 0.042 });
    tone(ctx, { type: 'triangle', freq: 659.25, start: now, attack: 0.006, duration: 0.38, gain: 0.022, filterHz: 1500 });
    // Soft bat wing flaps swooping across
    [0.14, 0.28, 0.42].forEach((offset) => {
      noiseBurst(ctx, {
        start: now + offset,
        duration: 0.075,
        gain: 0.034,
        filterType: 'bandpass',
        freq: 780,
        endFreq: 420,
        q: 2.2,
      });
    });
  } catch {
    /* ignore audio errors */
  }
}

/* ------------------------------------------------------------------ 8. Cursed */
/** Goofy retro glitch boing/squawk (kept polite in volume so it stays funny, not harsh). */
export function playCursedGlitch(step: number): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const patterns = [
      [320, 690, 260, 840],
      [580, 290, 760, 340],
      [240, 520, 910, 310],
    ];
    const seq = patterns[Math.abs(step) % patterns.length];
    seq.forEach((freq, i) => {
      tone(ctx, {
        type: 'square',
        freq,
        endFreq: freq * (i % 2 === 0 ? 1.24 : 0.78),
        start: now + i * 0.042,
        attack: 0.003,
        duration: 0.055,
        gain: 0.04,
        filterHz: 1800,
      });
    });
  } catch {
    /* ignore audio errors */
  }
}
