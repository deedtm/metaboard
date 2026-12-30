import { getClientGamePlugin, listClientGamePlugins } from '../games/index.js';

let backdropRoot: HTMLElement | null = null;
let layerA: HTMLElement | null = null;
let layerB: HTMLElement | null = null;
let frontIsA = true;
let lastKey = '';

function ensureBackdropDom(): void {
  if (backdropRoot && backdropRoot.isConnected) return;
  backdropRoot = document.createElement('div');
  backdropRoot.className = 'mb-bg-drift';
  backdropRoot.setAttribute('aria-hidden', 'true');

  layerA = document.createElement('div');
  layerA.className = 'mb-bg-drift-layer is-visible';
  layerB = document.createElement('div');
  layerB.className = 'mb-bg-drift-layer';

  backdropRoot.append(layerA, layerB);
  document.body.prepend(backdropRoot);
}

function buildPatternDataUri(svgs: string[], color: string, opacity: number): {
  url: string;
  stepPx: number;
} {
  const count = svgs.length;
  if (count === 0) return { url: '', stepPx: 96 };

  const cell = 96;
  const iconSize = 40;
  const pad = (cell - iconSize) / 2;
  const isSingle = count === 1;
  const gridN = isSingle ? 1 : count;
  const tileSize = cell * gridN;

  // Regular, uniform grid with identical orientation (0deg inside the tilted plane)
  // Using (r + c) % count makes a (+cell, -cell) diagonal shift loop 100% seamlessly for any game count!
  const placements: string[] = [];
  for (let r = 0; r < gridN; r += 1) {
    for (let c = 0; c < gridN; c += 1) {
      const idx = isSingle ? 0 : (r + c) % count;
      const clean = svgs[idx].replace(/currentColor/g, color);
      const x = c * cell + pad;
      const y = r * cell + pad;
      placements.push(
        `<g transform="translate(${x} ${y}) scale(${(iconSize / 24).toFixed(3)})">${clean}</g>`
      );
    }
  }

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${tileSize}" height="${tileSize}" viewBox="0 0 ${tileSize} ${tileSize}" fill="${color}" stroke="${color}">` +
    `<g opacity="${opacity}">${placements.join('')}</g>` +
    `</svg>`;

  return {
    url: `url("data:image/svg+xml,${encodeURIComponent(svg)}")`,
    stepPx: cell
  };
}

export function updateArcadeBackdrop(opts: {
  activeGameId: string | null;
  theme: 'light' | 'dark';
}): void {
  if (typeof document === 'undefined') return;
  ensureBackdropDom();

  const key = `${opts.activeGameId ?? '__mix__'}|${opts.theme}`;
  if (key === lastKey) return;
  lastKey = key;

  let svgs: string[] = [];
  if (opts.activeGameId) {
    const plugin = getClientGamePlugin(opts.activeGameId);
    if (plugin?.watermarkSvg) {
      svgs = [plugin.watermarkSvg];
    }
  }
  if (svgs.length === 0) {
    svgs = listClientGamePlugins()
      .map((p) => p.watermarkSvg)
      .filter((s): s is string => Boolean(s));
  }

  const color = opts.theme === 'dark' ? '#eef1ff' : '#24293f';
  const opacity = opts.theme === 'dark' ? 0.068 : 0.055;
  const { url, stepPx } = buildPatternDataUri(svgs, color, opacity);

  const incoming = frontIsA ? layerB! : layerA!;
  const outgoing = frontIsA ? layerA! : layerB!;
  incoming.style.setProperty('--drift-img', url);
  incoming.style.setProperty('--drift-step', `${stepPx}px`);
  incoming.classList.add('is-visible');
  outgoing.classList.remove('is-visible');
  frontIsA = !frontIsA;
}
