import { describe, expect, it, vi } from 'vitest';
import {
  deriveHealthUrl,
  diagnoseConnectionFailure
} from '../apps/web/src/state/connectionDiag.js';
import { formatConnectionHint } from '../apps/web/src/i18n.js';

function makeAbortError(): Error {
  const err = new Error('The operation was aborted');
  err.name = 'AbortError';
  return err;
}

describe('deriveHealthUrl', () => {
  it('converts wss with subpath to https /health', () => {
    expect(deriveHealthUrl('wss://syncchess.duckdns.org:8443/metaboard')).toBe(
      'https://syncchess.duckdns.org:8443/metaboard/health'
    );
  });

  it('strips trailing slashes, query, and hash', () => {
    expect(deriveHealthUrl('wss://example.com/app///?foo=1#bar')).toBe(
      'https://example.com/app/health'
    );
  });

  it('converts ws root url to http /health', () => {
    expect(deriveHealthUrl('ws://localhost:8080')).toBe('http://localhost:8080/health');
  });

  it('returns null for invalid or unsupported urls', () => {
    expect(deriveHealthUrl('not a url')).toBeNull();
    expect(deriveHealthUrl('ftp://example.com/ws')).toBeNull();
  });
});

describe('diagnoseConnectionFailure', () => {
  const wsUrl = 'wss://syncchess.duckdns.org:8443/metaboard';

  it('returns offline when navigator reports offline', async () => {
    const fetchImpl = vi.fn();
    const reason = await diagnoseConnectionFailure(wsUrl, {
      isOnline: () => false,
      fetchImpl: fetchImpl as unknown as typeof fetch
    });
    expect(reason).toBe('offline');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('returns likely_blocked when health responds 200 OK (only WS failed)', async () => {
    const fetchImpl = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
    const reason = await diagnoseConnectionFailure(wsUrl, {
      isOnline: () => true,
      fetchImpl: fetchImpl as unknown as typeof fetch
    });
    expect(reason).toBe('likely_blocked');
  });

  it('returns server_down when health responds 503', async () => {
    const fetchImpl = vi.fn(async () => new Response('bad gateway', { status: 503 }));
    const reason = await diagnoseConnectionFailure(wsUrl, {
      isOnline: () => true,
      fetchImpl: fetchImpl as unknown as typeof fetch
    });
    expect(reason).toBe('server_down');
  });

  it('returns server_down when cors fails but no-cors returns opaque response', async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.mode === 'cors') throw new TypeError('Failed to fetch');
      if (init?.mode === 'no-cors') return new Response(null, { status: 200 });
      return new Response(null, { status: 200 });
    });
    const reason = await diagnoseConnectionFailure(wsUrl, {
      isOnline: () => true,
      fetchImpl: fetchImpl as unknown as typeof fetch
    });
    expect(reason).toBe('server_down');
  });

  it('returns likely_blocked when cors and no-cors fail while origin responds', async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'HEAD') return new Response(null, { status: 200 });
      throw new TypeError('ERR_BLOCKED_BY_CLIENT');
    });
    const reason = await diagnoseConnectionFailure(wsUrl, {
      isOnline: () => true,
      fetchImpl: fetchImpl as unknown as typeof fetch
    });
    expect(reason).toBe('likely_blocked');
  });

  it('returns offline when cors, no-cors, and origin probe all fail', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    const reason = await diagnoseConnectionFailure(wsUrl, {
      isOnline: () => true,
      fetchImpl: fetchImpl as unknown as typeof fetch
    });
    expect(reason).toBe('offline');
  });

  it('returns timeout when cors times out and origin responds', async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'HEAD') return new Response(null, { status: 200 });
      throw makeAbortError();
    });
    const reason = await diagnoseConnectionFailure(wsUrl, {
      isOnline: () => true,
      fetchImpl: fetchImpl as unknown as typeof fetch
    });
    expect(reason).toBe('timeout');
  });

  it('returns offline when cors times out and origin probe fails', async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'HEAD') throw new TypeError('Offline');
      throw makeAbortError();
    });
    const reason = await diagnoseConnectionFailure(wsUrl, {
      isOnline: () => true,
      fetchImpl: fetchImpl as unknown as typeof fetch
    });
    expect(reason).toBe('offline');
  });
});

describe('formatConnectionHint', () => {
  it('mentions adblock and free subdomain for default server in RU and EN', () => {
    const ru = formatConnectionHint({ reason: 'likely_blocked', hasCustomServer: false }, 'ru');
    expect(ru.desc.toLowerCase()).toContain('адблок');
    expect(ru.desc.toLowerCase()).toContain('бесплатный поддомен');
    expect(ru.desc.toLowerCase()).not.toContain('duckdns');

    const en = formatConnectionHint({ reason: 'likely_blocked', hasCustomServer: false }, 'en');
    expect(en.desc.toLowerCase()).toContain('ad blocker');
    expect(en.desc.toLowerCase()).toContain('free subdomain');
    expect(en.desc.toLowerCase()).not.toContain('duckdns');
  });

  it('omits free subdomain mention for custom server URL', () => {
    const ru = formatConnectionHint({ reason: 'likely_blocked', hasCustomServer: true }, 'ru');
    expect(ru.desc.toLowerCase()).toContain('адблок');
    expect(ru.desc.toLowerCase()).toContain('настройках');
    expect(ru.desc.toLowerCase()).not.toContain('поддомен');

    const en = formatConnectionHint({ reason: 'timeout', hasCustomServer: true }, 'en');
    expect(en.desc.toLowerCase()).toContain('settings');
    expect(en.desc.toLowerCase()).not.toContain('free subdomain');
  });
});
