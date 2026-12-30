export type UiIconName =
  | 'play'
  | 'sandbox'
  | 'gear'
  | 'server'
  | 'soundOn'
  | 'soundOff'
  | 'hapticsOn'
  | 'hapticsOff'
  | 'copy'
  | 'check'
  | 'back'
  | 'more'
  | 'eye'
  | 'eyeOff'
  | 'layers'
  | 'ghost'
  | 'flag'
  | 'shovel'
  | 'heart'
  | 'mine'
  | 'crown'
  | 'trophy'
  | 'refresh'
  | 'dice'
  | 'arrowRight'
  | 'close'
  | 'clock'
  | 'handshake'
  | 'swap'
  | 'alert'
  | 'sun'
  | 'moon'
  | 'zap'
  | 'book'
  | 'chevronDown'
  | 'plus'
  | 'minus'
  | 'users'
  | 'target'
  | 'rotate'
  | 'shield'
  | 'lock'
  | 'globe'
  | 'search'
  | 'filter'
  | 'qr'
  | 'share'
  | 'store'
  | 'download'
  | 'trash';

const ICON_PATHS: Record<UiIconName, string> = {
  play: '<path d="M8 5.5v13l10.5-6.5L8 5.5z" fill="currentColor" stroke="none"/>',
  sandbox:
    '<rect x="4" y="4" width="6.5" height="6.5" rx="2"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="2"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="2"/><circle cx="16.75" cy="16.75" r="3.25"/>',
  gear:
    '<circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  server:
    '<rect x="3" y="4" width="18" height="7" rx="2.5"/><rect x="3" y="13" width="18" height="7" rx="2.5"/><circle cx="7.5" cy="7.5" r="1" fill="currentColor" stroke="none"/><circle cx="7.5" cy="16.5" r="1" fill="currentColor" stroke="none"/>',
  soundOn:
    '<path d="M11 5.5L6.5 9H3.5v6h3l4.5 3.5V5.5z" fill="currentColor" fill-opacity="0.16"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.8a9 9 0 0 1 0 12.4"/>',
  soundOff:
    '<path d="M11 5.5L6.5 9H3.5v6h3l4.5 3.5V5.5z" fill="currentColor" fill-opacity="0.12"/><path d="M16 9l5 6"/><path d="M21 9l-5 6"/>',
  hapticsOn:
    '<rect x="8" y="4" width="8" height="16" rx="2.5"/><path d="M4.5 8.5c-1 2.2-1 4.8 0 7"/><path d="M19.5 8.5c1 2.2 1 4.8 0 7"/>',
  hapticsOff:
    '<rect x="8" y="4" width="8" height="16" rx="2.5"/><path d="M4 4l16 16"/>',
  copy:
    '<rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15H4.5A2 2 0 0 1 2.5 13V4.5a2 2 0 0 1 2-2H13a2 2 0 0 1 2 2V5"/>',
  check: '<path d="M5 12.5l4.8 4.8L19 7.5"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  more:
    '<circle cx="5.5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="18.5" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
  eye:
    '<path d="M2.5 12s3.8-6.5 9.5-6.5S21.5 12 21.5 12s-3.8 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  eyeOff:
    '<path d="M10.7 5.7A9.7 9.7 0 0 1 12 5.5c5.7 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.7 3.6"/><path d="M6.2 7.4A16.8 16.8 0 0 0 2.5 12s3.8 6.5 9.5 6.5a9.4 9.4 0 0 0 3.7-.7"/><path d="M3.5 3.5l17 17"/>',
  layers:
    '<path d="M12 3.5L3 8l9 4.5L21 8l-9-4.5z" fill="currentColor" fill-opacity="0.16"/><path d="M3 12.5l9 4.5 9-4.5"/><path d="M3 16.8l9 4.2 9-4.2"/>',
  ghost:
    '<path d="M5.5 20V11a6.5 6.5 0 1 1 13 0v9l-2.2-1.8-2.1 1.8-2.2-1.8L9.8 20l-2.1-1.8L5.5 20z" fill="currentColor" fill-opacity="0.14"/><circle cx="9.8" cy="11" r="1" fill="currentColor" stroke="none"/><circle cx="14.2" cy="11" r="1" fill="currentColor" stroke="none"/>',
  flag:
    '<path d="M5.5 21V4.5"/><path d="M5.5 5h11l-2.2 4 2.2 4h-11" fill="currentColor" fill-opacity="0.22"/>',
  shovel:
    '<rect x="4" y="4" width="16" height="16" rx="4" fill="currentColor" fill-opacity="0.16"/><path d="M9 12.5l2 2 4-4.5"/>',
  heart:
    '<path d="M12 20.2S4.5 15.1 4.5 9.6a4.2 4.2 0 0 1 7.5-2.6 4.2 4.2 0 0 1 7.5 2.6c0 5.5-7.5 10.6-7.5 10.6z" fill="currentColor" fill-opacity="0.28"/>',
  mine:
    '<circle cx="12" cy="12" r="4.5" fill="currentColor" fill-opacity="0.28"/><path d="M12 4v2.5M12 17.5V20M4 12h2.5M17.5 12H20M6.4 6.4l1.8 1.8M15.8 15.8l1.8 1.8M17.6 6.4l-1.8 1.8M8.2 15.8l-1.8 1.8"/>',
  crown:
    '<path d="M4 17.5L3 7l5 4.2L12 5l4 6.2L21 7l-1 10.5H4z" fill="currentColor" fill-opacity="0.28"/>',
  trophy:
    '<path d="M7 4h10v5a5 5 0 0 1-10 0V4z" fill="currentColor" fill-opacity="0.24"/><path d="M7 6H4.5a2.5 2.5 0 0 0 2.5 4"/><path d="M17 6h2.5A2.5 2.5 0 0 1 17 10"/><path d="M12 14v4"/><path d="M8.5 20h7"/>',
  refresh:
    '<path d="M20 11a8 8 0 1 0-2.1 5.4"/><path d="M20 4.5V11h-6.5"/>',
  dice:
    '<rect x="4" y="4" width="16" height="16" rx="4"/><circle cx="9" cy="9" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="9" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="9" cy="15" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="15" r="1.2" fill="currentColor" stroke="none"/>',
  arrowRight: '<path d="M5 12h14"/><path d="M13 6l6 6-6 6"/>',
  close: '<path d="M6.5 6.5l11 11"/><path d="M17.5 6.5l-11 11"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3.2 2"/>',
  handshake:
    '<path d="M4 12l4-4 4 3 4-3 4 4"/><path d="M7 15l3 3 2-1.5L14 18l3-3"/>',
  swap: '<path d="M7 7h12l-3-3"/><path d="M17 17H5l3 3"/>',
  alert: '<circle cx="12" cy="12" r="8.5"/><path d="M12 8v4.5"/><circle cx="12" cy="16" r="0.9" fill="currentColor" stroke="none"/>',
  sun: '<circle cx="12" cy="12" r="4.2" fill="currentColor" fill-opacity="0.22"/><path d="M12 2.8v2.2M12 19v2.2M4.8 4.8l1.6 1.6M17.6 17.6l1.6 1.6M2.8 12H5M19 12h2.2M4.8 19.2l1.6-1.6M17.6 6.4l1.6-1.6"/>',
  moon: '<path d="M20.2 14.5A8.5 8.5 0 0 1 9.5 3.8a8.5 8.5 0 1 0 10.7 10.7z" fill="currentColor" fill-opacity="0.22"/>',
  zap: '<path d="M13 2.5L4.5 13h6l-1.5 8.5L19.5 11h-6l1.5-8.5z" fill="currentColor" fill-opacity="0.26"/>',
  book: '<path d="M2.5 5.5A2.5 2.5 0 0 1 5 3h5a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H5a2.5 2.5 0 0 0-2.5 2.5z" fill="currentColor" fill-opacity="0.16"/><path d="M21.5 5.5A2.5 2.5 0 0 0 19 3h-5a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h5a2.5 2.5 0 0 1 2.5 2.5z" fill="currentColor" fill-opacity="0.16"/>',
  chevronDown: '<path d="M6 9.5l6 6 6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  users:
    '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.2 19a5.8 5.8 0 0 1 11.6 0"/><circle cx="17" cy="9.5" r="2.5"/><path d="M15.8 14.3a4.6 4.6 0 0 1 5 4.7"/>',
  target:
    '<circle cx="12" cy="12" r="7.5"/><path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4"/><circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none"/>',
  rotate:
    '<path d="M20 11a8 8 0 1 1-2.3-5.6L20 7.7"/><path d="M20 3.5v4.2h-4.2"/>',
  shield:
    '<path d="M12 3l7.5 3.2v5.4c0 4.6-3.2 8.2-7.5 9.6-4.3-1.4-7.5-5-7.5-9.6V6.2L12 3z" fill="currentColor" fill-opacity="0.16"/>',
  lock:
    '<rect x="5" y="11" width="14" height="9" rx="2.5" fill="currentColor" fill-opacity="0.16"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  globe:
    '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18"/><path d="M12 3a14 14 0 0 0 0 18"/>',
  search:
    '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.8-3.8"/>',
  filter:
    '<path d="M4 6h16"/><path d="M7 12h10"/><path d="M10 18h4"/>',
  qr:
    '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><path d="M14 14h3v3h-3zM19.5 14v.5M14 19.5h3M19.5 17v3.5"/>',
  share:
    '<circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="M8.3 10.7l7.4-4M8.3 13.3l7.4 4"/>',
  store:
    '<path d="M4 10l1.5-5h13L20 10"/><path d="M4 10a2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 5 0"/><path d="M5.5 12v7.5h13V12"/><path d="M10 19.5v-4.5h4v4.5"/>',
  download:
    '<path d="M12 4v11"/><path d="M7.5 11.5L12 16l4.5-4.5"/><path d="M5 19.5h14"/>',
  trash:
    '<path d="M4.5 7h15"/><path d="M9.5 4h5v3h-5z"/><path d="M7 7l1 12.5h8L17 7"/>'
};

export function createIcon(name: UiIconName, size = 20, className = ''): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('mb-svg-icon');
  if (className) {
    for (const token of className.split(/\s+/)) {
      if (token) svg.classList.add(token);
    }
  }
  svg.innerHTML = ICON_PATHS[name];
  return svg;
}

export function createBrandMark(size = 44): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 64 64');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('mb-brand-mark');
  svg.innerHTML = `
    <rect x="3" y="3" width="27" height="27" rx="9" fill="#f26a4b"/>
    <circle cx="16.5" cy="16.5" r="7.5" fill="#fff7f3"/>
    <rect x="34" y="3" width="27" height="27" rx="9" fill="#1fb6a6"/>
    <circle cx="47.5" cy="16.5" r="6" fill="#0f2f38"/>
    <circle cx="49.5" cy="14.5" r="2" fill="#d7fff9"/>
    <rect x="3" y="34" width="27" height="27" rx="9" fill="#8b6bff"/>
    <rect x="10" y="39" width="13" height="17" rx="3.5" fill="#fff"/>
    <path d="M16.5 43.2l4 4.3-4 4.3-4-4.3z" fill="#8b6bff"/>
    <rect x="34" y="34" width="27" height="27" rx="9" fill="#ffb703"/>
    <path d="M47.5 40.5l2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5-3.6-3.5 5-.7z" fill="#fff9e6"/>
  `;
  return svg;
}

const AVATAR_SPECS = [
  {
    bg: '#ffe5dc',
    inner: `
      <path d="M12 22l3-10 8 7h-11z" fill="#f26a4b"/>
      <path d="M36 22l-3-10-8 7h11z" fill="#f26a4b"/>
      <circle cx="24" cy="26" r="12" fill="#f26a4b"/>
      <path d="M13 27c2.5 5 6 7.5 11 7.5s8.5-2.5 11-7.5c-3.5 1-7-1.5-11 2-4-3.5-7.5-1-11-2z" fill="#fff7f3"/>
      <circle cx="19.5" cy="24.5" r="1.9" fill="#1e2340"/>
      <circle cx="28.5" cy="24.5" r="1.9" fill="#1e2340"/>
      <circle cx="24" cy="28.5" r="2.1" fill="#1e2340"/>
    `
  },
  {
    bg: '#eee8ff',
    inner: `
      <path d="M13 22l1-10 9 7z" fill="#8b6bff"/>
      <path d="M35 22l-1-10-9 7z" fill="#8b6bff"/>
      <ellipse cx="24" cy="26.5" rx="12" ry="11" fill="#8b6bff"/>
      <circle cx="19.5" cy="25.5" r="1.9" fill="#fff"/>
      <circle cx="28.5" cy="25.5" r="1.9" fill="#fff"/>
      <circle cx="19.5" cy="25.5" r="1" fill="#1e2340"/>
      <circle cx="28.5" cy="25.5" r="1" fill="#1e2340"/>
      <path d="M22.2 29l1.8 1.6 1.8-1.6" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
    `
  },
  {
    bg: '#daf7f1',
    inner: `
      <circle cx="16.5" cy="18" r="5" fill="#1fb6a6"/>
      <circle cx="31.5" cy="18" r="5" fill="#1fb6a6"/>
      <ellipse cx="24" cy="27.5" rx="13" ry="10.5" fill="#1fb6a6"/>
      <circle cx="16.5" cy="18" r="2.5" fill="#fff"/>
      <circle cx="31.5" cy="18" r="2.5" fill="#fff"/>
      <circle cx="16.5" cy="18" r="1.3" fill="#1e2340"/>
      <circle cx="31.5" cy="18" r="1.3" fill="#1e2340"/>
      <path d="M19 29c1.6 2 8.4 2 10 0" stroke="#0f2f38" stroke-width="2.1" stroke-linecap="round" fill="none"/>
    `
  },
  {
    bg: '#fff3d1',
    inner: `
      <circle cx="14.5" cy="16.5" r="5" fill="#d99326"/>
      <circle cx="33.5" cy="16.5" r="5" fill="#d99326"/>
      <circle cx="24" cy="26" r="12" fill="#e6a234"/>
      <ellipse cx="24" cy="30" rx="5.5" ry="4.2" fill="#fff5e0"/>
      <circle cx="19.2" cy="24.2" r="1.8" fill="#1e2340"/>
      <circle cx="28.8" cy="24.2" r="1.8" fill="#1e2340"/>
      <circle cx="24" cy="28.8" r="2" fill="#5c3811"/>
    `
  },
  {
    bg: '#e0f2fe',
    inner: `
      <ellipse cx="24" cy="25.5" rx="12" ry="12.5" fill="#3b97d3"/>
      <circle cx="19" cy="22.5" r="4.6" fill="#fff"/>
      <circle cx="29" cy="22.5" r="4.6" fill="#fff"/>
      <circle cx="19" cy="22.5" r="2.1" fill="#1e2340"/>
      <circle cx="29" cy="22.5" r="2.1" fill="#1e2340"/>
      <path d="M22 27.5l2 3.2 2-3.2z" fill="#ffb703"/>
    `
  },
  {
    bg: '#ffe4ec',
    inner: `
      <path d="M24 10.5l4.1 8.5 9.4 1.3-6.8 6.6 1.6 9.3L24 31.8l-8.3 4.4 1.6-9.3-6.8-6.6 9.4-1.3z" fill="#ef6f91"/>
      <circle cx="20.5" cy="24.5" r="1.6" fill="#1e2340"/>
      <circle cx="27.5" cy="24.5" r="1.6" fill="#1e2340"/>
      <path d="M21.8 27.8c1 1.1 3.4 1.1 4.4 0" stroke="#1e2340" stroke-width="1.8" stroke-linecap="round" fill="none"/>
    `
  }
];

export const AVATAR_COUNT = AVATAR_SPECS.length;

export function createAvatar(avatarId: number, size = 40): SVGSVGElement {
  const spec = AVATAR_SPECS[Math.abs(avatarId) % AVATAR_SPECS.length];
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 48 48');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('mb-avatar-svg');
  svg.innerHTML = `<circle cx="24" cy="24" r="23" fill="${spec.bg}"/>${spec.inner}`;
  return svg;
}
