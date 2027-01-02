import { describe, expect, it } from 'vitest';
import { GuestToneMeter, syntheticTone } from '../../../e2e/fixtures/synthetic-audio-signal';

const wave = (sampleRate: number, frequency: number, rms: number, phase = 0) =>
  Float32Array.from({ length: 2048 }, (_, index) => Math.SQRT2 * rms * Math.sin((2 * Math.PI * frequency * index) / sampleRate + phase));

describe('synthetic codec output measurement', () => {
  it('requires both guest volume and the expected tone in the same frame', () => {
    for (const sampleRate of [44_100, 48_000]) {
      const meter = new GuestToneMeter();
      const quiet = wave(sampleRate, 440, 0.0076);
      expect(meter.check(quiet, sampleRate)).toBe(false);
      for (const frequency of [404.25, 478.91, 660, 1_000]) {
        expect(meter.check(wave(sampleRate, frequency, 0.12), sampleRate)).toBe(false);
      }
      expect(meter.check(wave(sampleRate, 440, 0.08, Math.PI / 3), sampleRate)).toBe(true);
      expect(meter.check(new Float32Array(2048), sampleRate)).toBe(false);
      expect(meter.summary()).toMatchObject({ frames: 7, last: { rms: 0 }, bestAudible: { detected: true } });
    }
  });

  it('recognizes the attenuated 440 Hz signal at both common capture rates and arbitrary phase', () => {
    for (const sampleRate of [44_100, 48_000]) {
      for (const phase of [0, Math.PI / 3, Math.PI]) {
        const signal = syntheticTone(wave(sampleRate, 440, 0.0076, phase), sampleRate);
        expect(signal.rms).toBeLessThan(0.01);
        expect(signal.detected).toBe(true);
        expect(signal.toneFraction).toBeGreaterThan(0.9);
      }
    }
  });

  it('rejects silence, inaudibly tiny signals, unrelated tones, DC offset and noise', () => {
    const sampleRate = 48_000;
    for (const samples of [
      new Float32Array(2048),
      wave(sampleRate, 440, 0.001),
      wave(sampleRate, 1000, 0.1),
      new Float32Array(2048).fill(0.1),
      Float32Array.from({ length: 2048 }, (_, index) => (index % 2 ? 0.1 : -0.1))
    ]) {
      expect(syntheticTone(samples, sampleRate).detected).toBe(false);
    }
  });
});
