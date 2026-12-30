export type ConnectionFailureReason = 'likely_blocked' | 'timeout' | 'server_down' | 'offline';

export interface ConnectionHint {
  reason: ConnectionFailureReason;
  hasCustomServer: boolean;
}

export interface ConnectionDiagDeps {
  fetchImpl?: typeof fetch;
  isOnline?: () => boolean;
  originProbeUrl?: string;
  timeoutMs?: number;
}

type FetchProbeResult =
  | { ok: true; res: Response }
  | { ok: false; timedOut: boolean };

export function deriveHealthUrl(wsUrl: string): string | null {
  try {
    const parsed = new URL(wsUrl);
    if (parsed.protocol === 'wss:') {
      parsed.protocol = 'https:';
    } else if (parsed.protocol === 'ws:') {
      parsed.protocol = 'http:';
    } else if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    const basePath = parsed.pathname.replace(/\/+$/, '');
    parsed.pathname = `${basePath}/health`;
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return null;
  }
}

function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  return (err as { name?: unknown }).name === 'AbortError';
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<FetchProbeResult> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    const res = await fetchImpl(url, { ...init, signal: controller.signal });
    return { ok: true, res };
  } catch (err) {
    return { ok: false, timedOut: timedOut || isAbortError(err) };
  } finally {
    clearTimeout(timer);
  }
}

export async function diagnoseConnectionFailure(
  wsUrl: string,
  deps: ConnectionDiagDeps = {}
): Promise<ConnectionFailureReason> {
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const isOnline =
    deps.isOnline ?? (() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
  const originProbeUrl = deps.originProbeUrl ?? './';
  const timeoutMs = deps.timeoutMs ?? 4000;

  if (!isOnline()) {
    return 'offline';
  }

  const healthUrl = deriveHealthUrl(wsUrl);
  if (!healthUrl) {
    return 'likely_blocked';
  }

  const probeOriginOnline = async (): Promise<boolean> => {
    const res = await fetchWithTimeout(
      fetchImpl,
      originProbeUrl,
      { method: 'HEAD', cache: 'no-store' },
      Math.min(timeoutMs, 3000)
    );
    return res.ok;
  };

  const corsProbe = await fetchWithTimeout(
    fetchImpl,
    healthUrl,
    { method: 'GET', mode: 'cors', cache: 'no-store' },
    timeoutMs
  );

  if (corsProbe.ok) {
    return corsProbe.res.ok ? 'likely_blocked' : 'server_down';
  }

  if (corsProbe.timedOut) {
    const online = await probeOriginOnline();
    return online ? 'timeout' : 'offline';
  }

  const [noCorsProbe, originOnline] = await Promise.all([
    fetchWithTimeout(
      fetchImpl,
      healthUrl,
      { method: 'GET', mode: 'no-cors', cache: 'no-store' },
      Math.min(timeoutMs, 3000)
    ),
    probeOriginOnline()
  ]);

  if (noCorsProbe.ok) {
    return 'server_down';
  }
  if (!originOnline) {
    return 'offline';
  }
  return 'likely_blocked';
}
