/**
 * Synthesizes a crisp, heavy Minecraft-inspired blacksmith anvil strike ("klang-ping")
 * using the browser Web Audio API and a matching pre-rendered 16-bit PCM WAV fallback.
 * Gracefully degrades when AudioContext is unavailable or blocked by autoplay policy.
 */

/**
 * Inharmonic metallic partial series with tight acoustic beater pairs (1.0/1.018,
 * 1.48/1.515, 2.14/2.185) modeled after heavy cast-iron block anvil impacts.
 */
export const ANVIL_RING_PARTIALS = [
  { ratio: 1.0, gain: 0.3, decaySec: 0.92, type: "sine" as OscillatorType, detuneHz: 0 },
  { ratio: 1.018, gain: 0.24, decaySec: 0.84, type: "sine" as OscillatorType, detuneHz: 2.2 },
  { ratio: 1.48, gain: 0.25, decaySec: 0.68, type: "triangle" as OscillatorType, detuneHz: -1.8 },
  { ratio: 1.515, gain: 0.2, decaySec: 0.62, type: "sine" as OscillatorType, detuneHz: 2.6 },
  { ratio: 2.14, gain: 0.17, decaySec: 0.44, type: "sine" as OscillatorType, detuneHz: -2.1 },
  { ratio: 2.185, gain: 0.14, decaySec: 0.38, type: "triangle" as OscillatorType, detuneHz: 3.1 },
  { ratio: 2.89, gain: 0.12, decaySec: 0.26, type: "sine" as OscillatorType, detuneHz: -1.4 },
  { ratio: 3.74, gain: 0.085, decaySec: 0.18, type: "sine" as OscillatorType, detuneHz: 2.4 },
  { ratio: 4.62, gain: 0.05, decaySec: 0.11, type: "sine" as OscillatorType, detuneHz: -1.6 },
] as const;

export const MINECRAFT_ANVIL_STRIKES = {
  /** First hammer seating blow: heavier cast-iron pitch */
  first: { intensity: 0.88, baseFreqHz: 485 },
  /** Second finishing blow: sharper, higher iconic clang */
  second: { intensity: 1.0, baseFreqHz: 545 },
} as const;

interface WebKitWindow {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

function softClipIron(x: number, drive = 1.65): number {
  return Math.tanh(x * drive);
}

/**
 * Generates an in-memory 16-bit PCM WAV data URI matching the Minecraft-style iron anvil strike.
 */
export function buildAnvilStrikeWavDataUri(baseFreqHz = 545, durationSec = 0.95): string {
  const sampleRate = 22050;
  const numSamples = Math.floor(sampleRate * durationSec);
  const dataSize = numSamples * 2;
  const buf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buf);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) {
      view.setUint8(offset + i, s.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);

  // Deterministic pseudo-random metallic grit for consistent transient clack
  let seed = 0x5f3759df;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;

    // 1. Sharp cast-iron clack transient (filtered dual-band crunch)
    const clack =
      t < 0.035
        ? Math.exp(-t / 0.0065) *
          (Math.sin(2 * Math.PI * 2450 * t) * 0.42 +
            Math.sin(2 * Math.PI * 4820 * t) * 0.25 +
            nextRand() * 0.35)
        : 0;

    // 2. Heavy iron mallet punch (sweeping low-mid body)
    const punchFreq = 78 + 185 * Math.exp(-t / 0.016);
    const body = Math.exp(-t / 0.026) * Math.sin(2 * Math.PI * punchFreq * t) * 0.52;

    // 3. Tight beating iron ring partials
    let ring = 0;
    for (const p of ANVIL_RING_PARTIALS) {
      const freq = baseFreqHz * p.ratio + p.detuneHz;
      ring += Math.exp(-t / (p.decaySec * 0.55)) * Math.sin(2 * Math.PI * freq * t) * p.gain;
    }

    const attackBoost = t < 0.02 ? 1.35 : 1.0;
    const sample = softClipIron((clack + body + ring) * 0.62 * attackBoost, 1.35);
    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }

  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  if (typeof btoa === "function") {
    return `data:audio/wav;base64,${btoa(binary)}`;
  }
  return `data:audio/wav;base64,${Buffer.from(bytes).toString("base64")}`;
}

class AnvilSoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private shaperCurve: Float32Array<ArrayBuffer> | null = null;
  private wavCache = new Map<number, string>();
  private htmlAudioPool = new Map<number, HTMLAudioElement>();

  private getAudioContextClass(): typeof AudioContext | null {
    if (typeof window === "undefined") return null;
    const w = window as unknown as WebKitWindow;
    return w.AudioContext ?? w.webkitAudioContext ?? null;
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx && this.ctx.state !== "closed") {
      return this.ctx;
    }
    const Ctx = this.getAudioContextClass();
    if (!Ctx) return null;
    try {
      this.ctx = new Ctx();
      return this.ctx;
    } catch {
      return null;
    }
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const length = Math.floor(ctx.sampleRate * 0.045);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const channel = buffer.getChannelData(0);
    let seed = 0x5f3759df;
    for (let i = 0; i < length; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      channel[i] = (seed / 0xffffffff) * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  private getSaturationCurve(): Float32Array<ArrayBuffer> {
    if (this.shaperCurve) return this.shaperCurve;
    const n = 512;
    const curve = new Float32Array(new ArrayBuffer(n * Float32Array.BYTES_PER_ELEMENT));
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / (n - 1) - 1;
      curve[i] = softClipIron(x, 1.8);
    }
    this.shaperCurve = curve;
    return curve;
  }

  private getOrBuildWavUri(baseFreqHz: number): string {
    const cached = this.wavCache.get(baseFreqHz);
    if (cached) return cached;
    const built = buildAnvilStrikeWavDataUri(baseFreqHz);
    this.wavCache.set(baseFreqHz, built);
    return built;
  }

  /**
   * Pre-warms in-memory strike WAV buffers & AudioContext buffers ahead of hammer impact
   * so strike audio fires with sub-millisecond latency in sync with the animation frame.
   */
  public preloadStrikes(frequencies: readonly number[] = [485, 545]): void {
    for (const freq of frequencies) {
      const uri = this.getOrBuildWavUri(freq);
      if (typeof Audio !== "undefined" && !this.htmlAudioPool.has(freq)) {
        try {
          const el = new Audio(uri);
          el.preload = "auto";
          el.load?.();
          this.htmlAudioPool.set(freq, el);
        } catch {
          // Ignore HTMLAudio preload failures in constrained environments
        }
      }
    }
    const ctx = this.ensureContext();
    if (ctx && typeof ctx.createBuffer === "function") {
      this.getNoiseBuffer(ctx);
      this.getSaturationCurve();
    }
  }

  public isRunning(): boolean {
    return this.ctx?.state === "running";
  }

  public async unlock(timeoutMs = 25): Promise<boolean> {
    const ctx = this.ensureContext();
    if (!ctx) return false;
    if (ctx.state === "running") return true;
    if (ctx.state === "suspended") {
      let timerId: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          ctx.resume(),
          new Promise<void>((resolve) => {
            timerId = setTimeout(resolve, timeoutMs);
          }),
        ]);
      } catch {
        return false;
      } finally {
        if (timerId !== undefined) clearTimeout(timerId);
      }
    }
    return (ctx.state as AudioContextState) === "running";
  }

  private async playHtmlAudioFallback(baseFreqHz: number, intensity: number): Promise<boolean> {
    if (typeof Audio === "undefined") return false;
    try {
      const src = this.getOrBuildWavUri(baseFreqHz);
      const pooled = this.htmlAudioPool.get(baseFreqHz);
      const audio = pooled && pooled.paused ? pooled : new Audio(src);
      audio.currentTime = 0;
      audio.volume = Math.min(1, Math.max(0.2, 0.82 * intensity));
      await audio.play();
      return true;
    } catch {
      return false;
    }
  }

  public async playStrike(options?: { intensity?: number; baseFreqHz?: number }): Promise<boolean> {
    const intensity = Math.min(1.2, Math.max(0.2, options?.intensity ?? 1.0));
    const baseFreq = options?.baseFreqHz ?? MINECRAFT_ANVIL_STRIKES.second.baseFreqHz;

    const ready = await this.unlock(25);
    const ctx = this.ctx;
    if (!ready || !ctx || (ctx.state as AudioContextState) !== "running") {
      return this.playHtmlAudioFallback(baseFreq, intensity);
    }

    const now = ctx.currentTime;

    // Gentle iron saturation + dynamics compressor for punchy Minecraft-like clank
    const shaper = ctx.createWaveShaper();
    shaper.curve = this.getSaturationCurve();
    shaper.oversample = "2x";

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-12, now);
    compressor.knee.setValueAtTime(10, now);
    compressor.ratio.setValueAtTime(6.5, now);
    compressor.attack.setValueAtTime(0.001, now);
    compressor.release.setValueAtTime(0.14, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.84 * intensity, now);
    shaper.connect(compressor);
    compressor.connect(masterGain);
    masterGain.connect(ctx.destination);

    // 1. Crisp metallic clack transient (dual high-Q noise & high-frequency metallic click)
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = this.getNoiseBuffer(ctx);
    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = "bandpass";
    noiseFilter.frequency.setValueAtTime(2850, now);
    noiseFilter.Q.setValueAtTime(2.6, now);
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.001, now);
    noiseGain.gain.linearRampToValueAtTime(0.85, now + 0.0012);
    noiseGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.032);
    noiseSrc.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(shaper);
    noiseSrc.start(now);
    noiseSrc.stop(now + 0.042);

    const clackOsc = ctx.createOscillator();
    clackOsc.type = "triangle";
    clackOsc.frequency.setValueAtTime(2480, now);
    clackOsc.frequency.exponentialRampToValueAtTime(1420, now + 0.022);
    const clackGain = ctx.createGain();
    clackGain.gain.setValueAtTime(0.001, now);
    clackGain.gain.linearRampToValueAtTime(0.45, now + 0.001);
    clackGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.026);
    clackOsc.connect(clackGain);
    clackGain.connect(shaper);
    clackOsc.start(now);
    clackOsc.stop(now + 0.032);

    // 2. Heavy cast-iron mallet punch
    const bodyOsc = ctx.createOscillator();
    bodyOsc.type = "sine";
    bodyOsc.frequency.setValueAtTime(255, now);
    bodyOsc.frequency.exponentialRampToValueAtTime(76, now + 0.055);
    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(0.001, now);
    bodyGain.gain.linearRampToValueAtTime(0.68, now + 0.0015);
    bodyGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.095);
    bodyOsc.connect(bodyGain);
    bodyGain.connect(shaper);
    bodyOsc.start(now);
    bodyOsc.stop(now + 0.11);

    // 3. Clustered inharmonic iron beating partials
    for (const partial of ANVIL_RING_PARTIALS) {
      const osc = ctx.createOscillator();
      osc.type = partial.type;
      osc.frequency.setValueAtTime(baseFreq * partial.ratio + partial.detuneHz, now);

      const pGain = ctx.createGain();
      pGain.gain.setValueAtTime(0.0008, now);
      pGain.gain.linearRampToValueAtTime(partial.gain, now + 0.0018);
      pGain.gain.exponentialRampToValueAtTime(0.0008, now + partial.decaySec);

      osc.connect(pGain);
      pGain.connect(shaper);
      osc.start(now);
      osc.stop(now + partial.decaySec + 0.04);
    }

    return true;
  }
}

export const anvilSound = new AnvilSoundEngine();
