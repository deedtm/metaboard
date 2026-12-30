import type { Lang, ModuleEffectCue } from '@metaboard/core';
import { replacePlayerTokens, t } from '../i18n.js';
import { createIcon } from '../ui/icons.js';
import { playSoundRecipe } from './sound.js';
import { triggerHapticCue } from './haptics.js';

type BannerStyle = 'pill' | 'splash' | 'chaos';

interface ActiveBanner {
  id: number;
  title?: string;
  text: string;
  color: string;
  style: BannerStyle;
  tiltDeg: number;
  expiresAt: number;
}

let nextBannerId = 1;
let activeBanners: ActiveBanner[] = [];
const bannerTimers = new Map<number, ReturnType<typeof setTimeout>>();

function clearBannerTimers(): void {
  for (const timer of bannerTimers.values()) clearTimeout(timer);
  bannerTimers.clear();
}

export function clearActiveBanners(): void {
  clearBannerTimers();
  activeBanners = [];
}

/** Re-renders any still-active pills/splashes/chaos toasts into the newly mounted board-scoped layers. */
export function hydrateActiveBanners(
  pillContainer: HTMLElement | null,
  splashContainer?: HTMLElement | null
): void {
  if (!pillContainer && !splashContainer) return;
  const now = Date.now();
  clearBannerTimers();
  activeBanners = activeBanners.filter((b) => b.expiresAt > now);
  if (pillContainer) pillContainer.innerHTML = '';
  if (splashContainer) splashContainer.innerHTML = '';

  for (const b of activeBanners) {
    const isSplash = b.style === 'splash';
    const isChaos = b.style === 'chaos';
    const host = isSplash ? splashContainer ?? pillContainer : pillContainer ?? splashContainer;
    if (!host) continue;

    const el = document.createElement('div');
    if (isSplash) {
      el.className = 'mb-splash';
      el.style.setProperty('--splash-tilt', `${b.tiltDeg}deg`);
      const textEl = document.createElement('span');
      textEl.className = 'mb-splash-text';
      textEl.textContent = b.text;
      el.appendChild(textEl);
    } else if (isChaos) {
      el.className = 'mb-chaos-toast';
      el.setAttribute('role', 'status');
      const ico = document.createElement('span');
      ico.className = 'mb-chaos-toast-ico';
      ico.appendChild(createIcon('zap', 15));
      const copy = document.createElement('div');
      copy.className = 'mb-chaos-toast-copy';
      if (b.title) {
        const titleEl = document.createElement('div');
        titleEl.className = 'mb-chaos-toast-title';
        titleEl.textContent = b.title;
        copy.appendChild(titleEl);
      }
      const detailEl = document.createElement('div');
      detailEl.className = 'mb-chaos-toast-detail';
      detailEl.textContent = b.text;
      copy.appendChild(detailEl);
      el.append(ico, copy);
    } else {
      el.className = 'mb-banner';
      el.textContent = b.text;
    }
    el.style.setProperty('--banner-color', b.color);
    host.appendChild(el);

    const remaining = Math.max(160, b.expiresAt - now);
    const outClass = isSplash ? 'mb-splash-out' : 'mb-banner-out';
    const outMs = isSplash ? 170 : 220;
    const tOut = setTimeout(() => {
      el.classList.add(outClass);
      const tRm = setTimeout(() => {
        el.remove();
        bannerTimers.delete(b.id);
        activeBanners = activeBanners.filter((item) => item.id !== b.id);
      }, outMs);
      bannerTimers.set(b.id, tRm);
    }, remaining);
    bannerTimers.set(b.id, tOut);
  }
}

export function dispatchModuleCues(
  cues: readonly ModuleEffectCue[],
  options: {
    viewerSeat: number | 'spectator';
    lang: Lang;
    soundEnabled: boolean;
    hapticsEnabled: boolean;
    bannerContainer: HTMLElement | null;
    splashContainer?: HTMLElement | null;
    shakeTarget: HTMLElement | null;
    players?: readonly { nickname: string }[];
    isSandbox?: boolean;
  }
): void {
  const formatText = (text: string): string =>
    options.players
      ? replacePlayerTokens(text, options.players, options.lang, options.isSandbox)
      : text;

  for (const cue of cues) {
    if (
      cue.targetSeats &&
      typeof options.viewerSeat === 'number' &&
      !cue.targetSeats.includes(options.viewerSeat)
    ) {
      continue;
    }

    if (cue.sound) {
      playSoundRecipe(cue.sound, options.soundEnabled);
    }
    if (cue.haptic) {
      triggerHapticCue(cue.haptic, options.hapticsEnabled);
    }
    if (cue.banner && (options.bannerContainer || options.splashContainer)) {
      const msg = formatText(t(cue.banner.text, options.lang));
      const style = cue.banner.style ?? 'pill';
      const tiltDeg = cue.banner.tiltDeg ?? -5;
      const color = cue.banner.color ?? '#df5f43';
      showArcadeBanner(
        options.bannerContainer,
        msg,
        color,
        cue.banner.durationMs ?? (style === 'splash' ? 880 : 1100),
        {
          style,
          tiltDeg,
          splashContainer: options.splashContainer ?? null
        }
      );
      if (cue.banner.detail) {
        const detailMsg = formatText(t(cue.banner.detail, options.lang));
        const detailTitle = cue.banner.detailTitle
          ? formatText(t(cue.banner.detailTitle, options.lang))
          : undefined;
        showArcadeBanner(
          options.bannerContainer,
          detailMsg,
          color,
          cue.banner.detailDurationMs ?? 4200,
          {
            style: 'chaos',
            title: detailTitle,
            splashContainer: options.splashContainer ?? null
          }
        );
      }
      if (cue.banner.shake && options.shakeTarget) {
        options.shakeTarget.classList.remove('mb-shake');
        void options.shakeTarget.offsetWidth;
        options.shakeTarget.classList.add('mb-shake');
        setTimeout(() => options.shakeTarget?.classList.remove('mb-shake'), 380);
      }
    }
  }
}

export function showArcadeBanner(
  container: HTMLElement | null,
  text: string,
  color: string,
  durationMs: number,
  extra?: {
    style?: BannerStyle;
    title?: string;
    tiltDeg?: number;
    splashContainer?: HTMLElement | null;
  }
): void {
  const id = nextBannerId++;
  const style: BannerStyle = extra?.style ?? 'pill';
  const tiltDeg = extra?.tiltDeg ?? -5;
  const ttl = Math.max(550, durationMs);
  if (style === 'chaos') {
    // Keep up to 2 simultaneous Chaos event cards so chained events stay readable
    const existingChaos = activeBanners.filter((b) => b.style === 'chaos');
    if (existingChaos.length >= 2) {
      const dropIds = new Set(existingChaos.slice(0, existingChaos.length - 1).map((b) => b.id));
      activeBanners = activeBanners.filter((b) => !dropIds.has(b.id));
    }
  } else {
    // Keep at most 1 pill and 1 splash simultaneously so fast transitions never pile up
    activeBanners = activeBanners.filter((b) => b.style !== style);
  }
  activeBanners.push({
    id,
    title: extra?.title,
    text,
    color,
    style,
    tiltDeg,
    expiresAt: Date.now() + ttl
  });
  hydrateActiveBanners(container, extra?.splashContainer ?? null);
}
