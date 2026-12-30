import type { HapticCue } from '@metaboard/core';

/**
 * Restrained haptic runner consuming module-provided HapticCues.
 * Only game switches, threats (e.g. mandatory capture / check), and major impacts vibrate.
 */
export function triggerHapticCue(cue: HapticCue | undefined, enabled: boolean): void {
  if (!enabled || !cue) return;
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(cue.pattern);
  } catch {
    // Ignore unsupported devices
  }
}
