import { describe, expect, it } from 'vitest';
import { buildRouletteSteps, pickRandomIndex } from './roulette';

describe('roulette', () => {
  it('always lands on the exact chosen winner at the end of the 2-second loop', () => {
    for (const count of [2, 5, 12, 20, 41]) {
      for (const winner of [0, Math.floor(count / 2), count - 1]) {
        const steps = buildRouletteSteps(count, winner, 2200);
        expect(steps.length).toBeGreaterThanOrEqual(21);
        expect(steps[0].index).toBe(0);
        expect(steps[0].atMs).toBe(0);
        expect(steps[steps.length - 1].index).toBe(winner);
        expect(steps[steps.length - 1].atMs).toBe(2200);
        // Decelerates exponentially: the final step interval is much longer than the first.
        const firstDt = steps[1].atMs - steps[0].atMs;
        const lastDt = steps[steps.length - 1].atMs - steps[steps.length - 2].atMs;
        expect(lastDt).toBeGreaterThan(firstDt * 5);
        // Loops sequentially top to bottom (0, 1, 2, ..., count-1, 0, ...)
        for (let i = 1; i < steps.length; i++) {
          expect(steps[i].index).toBe((steps[i - 1].index + 1) % count);
          expect(steps[i].atMs).toBeGreaterThanOrEqual(steps[i - 1].atMs);
        }
      }
    }
  });

  it('handles 0 and 1 member gracefully', () => {
    expect(buildRouletteSteps(0, 0)).toEqual([]);
    expect(buildRouletteSteps(1, 0)).toEqual([{ index: 0, atMs: 0, progress: 1 }]);
  });

  it('picks indices within bounds', () => {
    expect(pickRandomIndex(1)).toBe(0);
    for (let i = 0; i < 30; i++) {
      const idx = pickRandomIndex(7);
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(idx).toBeLessThan(7);
    }
  });
});
