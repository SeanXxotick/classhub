/*
 * Top-to-bottom member roulette schedule and gentle Web Audio API sound effects.
 * Zero external audio files needed; fails silently if the browser blocks audio.
 */

export interface RouletteStep {
  /** Member index in the currently filtered list to highlight. */
  index: number;
  /** Delay in ms from the start of the spin (0..durationMs). */
  atMs: number;
  /** 0..1 progress along the spin, for subtle pitch shaping. */
  progress: number;
}

/** Fair random integer in [0, count). */
export function pickRandomIndex(count: number): number {
  if (count <= 1) return 0;
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    const maxUnbiased = Math.floor(0x100000000 / count) * count;
    let val = 0;
    do {
      crypto.getRandomValues(buf);
      val = buf[0];
    } while (val >= maxUnbiased);
    return val % count;
  }
  return Math.floor(Math.random() * count);
}

/**
 * Builds a top-to-bottom looping highlight schedule over `durationMs` (default 2200ms)
 * that decelerates exponentially for suspense and lands exactly on `winnerIndex`.
 */
export function buildRouletteSteps(count: number, winnerIndex: number, durationMs = 2200): RouletteStep[] {
  if (count <= 0) return [];
  const target = ((winnerIndex % count) + count) % count;
  if (count === 1) return [{ index: 0, atMs: 0, progress: 1 }];

  // Aim for ~24 steps so early ticks zip cleanly (~20-35ms) and the final ticks stretch out exponentially (~200-350ms).
  const baseSteps = Math.max(20, Math.min(30, count * 2));
  const rem = baseSteps % count;
  const delta = (target - rem + count) % count;
  const totalSteps = baseSteps + delta;

  const k = 4.6;
  const expDenom = Math.exp(k) - 1;
  const steps: RouletteStep[] = [];
  for (let i = 0; i <= totalSteps; i++) {
    const progress = totalSteps === 0 ? 1 : i / totalSteps;
    // Blended exponential ease: keeps early frames visible (~20ms+) while building dramatic suspense at the end.
    const curved = 0.18 * progress + 0.82 * ((Math.exp(k * progress) - 1) / expDenom);
    const atMs = Math.round(durationMs * curved);
    steps.push({ index: i % count, atMs, progress });
  }
  return steps;
}

// ---- Gentle synthesized sound effects (Web Audio API)

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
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

/** Soft, low-volume wooden/marimba tick as the spotlight steps onto each member. */
export function playRouletteTick(progress: number): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    const startFreq = 520 + Math.min(1, Math.max(0, progress)) * 180;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.028);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1600, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.055, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.036);
  } catch {
    /* ignore audio errors */
  }
}

/** Warm, quiet 3-note rising chime when the chosen member is revealed. */
export function playRouletteReveal(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const notes = [523.25, 659.25, 783.99]; // C5 -> E5 -> G5
    const base = ctx.currentTime;
    notes.forEach((freq, i) => {
      const start = base + i * 0.075;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(i === 2 ? 0.08 : 0.06, start + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.42);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.45);
    });
  } catch {
    /* ignore audio errors */
  }
}
