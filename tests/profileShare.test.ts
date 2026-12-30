import { describe, expect, it } from 'vitest';
import {
  buildPackShareUrl,
  buildProfileShareUrl,
  decodeSharePayload,
  parseShareInput,
  renderQrSvg,
  type PackSharePayload,
  type ProfileSharePayload
} from '../apps/web/src/state/profileShare.js';

describe('profileShare', () => {
  it('round-trips Cyrillic profile payload via share URL and raw token', () => {
    const payload: ProfileSharePayload = {
      v: 1,
      kind: 'profile',
      nickname: 'ЛисаИгроман',
      avatarId: 3,
      theme: 'dark',
      lang: 'ru',
      boardViewMode: 'phantom',
      phantomOpacity: 0.35,
      soundEnabled: false,
      hapticsEnabled: true,
      savedGameIds: ['custom-dots'],
      savedGames: [
        {
          id: 'custom-dots',
          bundleUrl: 'https://example.com/custom-dots.mjs',
          sha256: 'a'.repeat(64),
          name: { ru: 'Точки', en: 'Dots' },
          authorName: 'Dev',
          version: '1.0.0'
        }
      ],
      lastPool: ['chess', 'durak']
    };

    const url = buildProfileShareUrl('https://deedtm.github.io/metaboard/', payload);
    expect(url).toContain('?profile=');

    const decoded = parseShareInput(url);
    expect(decoded).toEqual(payload);

    const qsOnly = '?' + new URL(url).searchParams.toString();
    expect(parseShareInput(qsOnly)).toEqual(payload);
  });

  it('round-trips pack payload via URL', () => {
    const pack: PackSharePayload = {
      v: 1,
      kind: 'pack',
      title: 'Вечерний микс',
      gameIds: ['chess', 'durak', 'custom-dots'],
      communityEntries: [
        {
          id: 'custom-dots',
          bundleUrl: 'https://example.com/custom-dots.mjs',
          name: { ru: 'Точки', en: 'Dots' }
        }
      ]
    };
    const url = buildPackShareUrl('https://deedtm.github.io/metaboard/', pack);
    expect(parseShareInput(url)).toEqual(pack);
  });

  it('rejects malformed, javascript: URLs, and oversized tokens', () => {
    expect(decodeSharePayload('not!!!valid')).toBeNull();
    expect(decodeSharePayload('a'.repeat(9000))).toBeNull();
    expect(parseShareInput('https://example.com/?other=1')).toBeNull();

    const unsafe = Buffer.from(
      JSON.stringify({
        v: 1,
        kind: 'pack',
        gameIds: ['x'],
        communityEntries: [{ id: 'x', bundleUrl: 'javascript:alert(1)' }]
      })
    ).toString('base64url');
    const decoded = decodeSharePayload(unsafe) as PackSharePayload;
    expect(decoded.communityEntries).toBeUndefined();
  });

  it('renders crisp SVG QR markup', () => {
    const svg = renderQrSvg('https://deedtm.github.io/metaboard/?pack=abc');
    expect(svg).toContain('<svg');
    expect(svg).toContain('</svg>');
  });
});
