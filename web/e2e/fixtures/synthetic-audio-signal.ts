// The public synthetic codec fixture contains a 440 Hz sine wave. Check for
// that tone as well as measurable energy; a running clock or broad noise alone
// is insufficient, even when a browser's capture graph attenuates the output.
export function syntheticTone(samples: Float32Array, sampleRate: number) {
  if (!samples.length || !Number.isFinite(sampleRate) || sampleRate <= 0) return { rms: 0, toneRms: 0, toneFraction: 0, detected: false };
  let energy = 0;
  let sine = 0;
  let cosine = 0;
  const radiansPerSample = (2 * Math.PI * 440) / sampleRate;
  for (let index = 0; index < samples.length; index++) {
    const sample = samples[index];
    energy += sample * sample;
    sine += sample * Math.sin(index * radiansPerSample);
    cosine += sample * Math.cos(index * radiansPerSample);
  }
  const meanEnergy = energy / samples.length;
  const toneEnergy = (2 * (sine * sine + cosine * cosine)) / samples.length ** 2;
  const rms = Math.sqrt(meanEnergy);
  const toneRms = Math.sqrt(toneEnergy);
  const toneFraction = meanEnergy > 0 ? Math.min(1, toneEnergy / meanEnergy) : 0;
  // Keep a finite energy floor while allowing the ~0.0075 RMS observed in
  // Linux WebKit after capture. The tone must dominate the measured energy.
  return { rms, toneRms, toneFraction, detected: toneRms > 0.004 && toneFraction > 0.5 };
}

type GuestFrame = ReturnType<typeof syntheticTone> & { sampleRate: number; peakHz: number | null };

// Remember only bounded levels from the generated waveform. Historical
// levels are diagnostic and never satisfy a later frame.
export class GuestToneMeter {
  private frames = 0;
  private first?: GuestFrame;
  private last?: GuestFrame;
  private loudest?: GuestFrame;
  private bestAudible?: GuestFrame;

  check(samples: Float32Array, sampleRate: number, peakHz: number | null = null) {
    const frame = { ...syntheticTone(samples, sampleRate), sampleRate, peakHz };
    this.frames++;
    this.first ??= frame;
    this.last = frame;
    if (!this.loudest || this.loudest.rms < frame.rms) this.loudest = frame;
    if (frame.rms > 0.01 && (!this.bestAudible || this.bestAudible.toneFraction < frame.toneFraction)) this.bestAudible = frame;
    return frame.detected && frame.rms > 0.01;
  }

  summary() {
    return { frames: this.frames, first: this.first, last: this.last, loudest: this.loudest, bestAudible: this.bestAudible };
  }
}
