import type { SoundRecipe } from '@metaboard/core';

let audioCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;

function ensureContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    audioCtx = new Ctor();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer) return noiseBuffer;
  const length = Math.floor(ctx.sampleRate * 0.4);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseBuffer = buffer;
  return buffer;
}

export function playSoundRecipe(recipe: SoundRecipe | undefined, enabled: boolean): void {
  if (!enabled || !recipe || recipe.tones.length === 0) return;
  const ctx = ensureContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  for (const tone of recipe.tones) {
    const start = now + (tone.delayMs ?? 0) / 1000;
    const dur = Math.max(0.03, tone.durationMs / 1000);
    const gainValue = Math.min(0.22, tone.gain ?? 0.08);
    const attack = Math.min(0.016, dur * 0.25);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(gainValue, start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    let destination: AudioNode = gain;
    if (tone.filterHz) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(tone.filterHz, start);
      filter.Q.setValueAtTime(0.7, start);
      filter.connect(gain);
      destination = filter;
    }
    gain.connect(ctx.destination);

    if (tone.noise) {
      const src = ctx.createBufferSource();
      src.buffer = getNoiseBuffer(ctx);
      src.connect(destination);
      src.start(start);
      src.stop(start + dur + 0.02);
      continue;
    }

    const osc = ctx.createOscillator();
    osc.type = tone.wave ?? 'sine';
    osc.frequency.setValueAtTime(tone.freq, start);
    if (tone.endFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(24, tone.endFreq), start + dur);
    }
    osc.connect(destination);
    osc.start(start);
    osc.stop(start + dur + 0.03);
  }
}

export function playUiTap(enabled: boolean): void {
  playSoundRecipe(
    {
      id: 'ui-tap',
      tones: [{ freq: 480, endFreq: 560, durationMs: 60, wave: 'sine', gain: 0.055, filterHz: 1400 }]
    },
    enabled
  );
}

export function playUiToggle(enabled: boolean, on = true): void {
  playSoundRecipe(
    {
      id: 'ui-toggle',
      tones: [
        {
          freq: on ? 420 : 520,
          endFreq: on ? 620 : 370,
          durationMs: 85,
          wave: 'sine',
          gain: 0.06,
          filterHz: 1500
        }
      ]
    },
    enabled
  );
}

export function playUiPop(enabled: boolean): void {
  playSoundRecipe(
    {
      id: 'ui-pop',
      tones: [{ freq: 340, endFreq: 680, durationMs: 95, wave: 'sine', gain: 0.075, filterHz: 1700 }]
    },
    enabled
  );
}

export function playUiSuccess(enabled: boolean): void {
  playSoundRecipe(
    {
      id: 'ui-success',
      tones: [
        { freq: 523, durationMs: 85, wave: 'sine', gain: 0.065, filterHz: 1800 },
        { freq: 698, delayMs: 65, durationMs: 130, wave: 'triangle', gain: 0.065, filterHz: 1900 }
      ]
    },
    enabled
  );
}

export function playUiError(enabled: boolean): void {
  playSoundRecipe(
    {
      id: 'ui-error',
      tones: [
        { freq: 240, endFreq: 190, durationMs: 120, wave: 'sine', gain: 0.075, filterHz: 750 }
      ]
    },
    enabled
  );
}

export function unlockAudio(): void {
  ensureContext();
}
