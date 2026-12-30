import crypto from 'node:crypto';
import {
  scanBundleSecurity,
  validateGameModule,
  validateInteractionModule,
  type CatalogGameEntry,
  type CatalogIndex,
  type GameModule,
  type GameRegistry,
  type InteractionModule,
  type InteractionRegistry
} from '@metaboard/core';

export const DEFAULT_SERVER_CATALOG_URL =
  'https://deedtm.github.io/metaboard-catalog/index.json';

interface LoadedBundleMeta {
  entry: CatalogGameEntry;
  sha256: string;
  interactionIds: string[];
}

interface CommunityBundleExport {
  module?: GameModule<any, any>;
  ui?: { id?: string };
  styles?: string;
  interactions?: InteractionModule[];
}

export interface ServerCatalogLoaderOptions {
  catalogUrl: string;
  gameRegistry: GameRegistry;
  interactionRegistry: InteractionRegistry;
  officialGameIds: ReadonlySet<string>;
}

export interface ServerCatalogLoader {
  refresh(force?: boolean): Promise<void>;
  ensureGamesLoaded(pool: readonly string[]): Promise<void>;
  getEntry(gameId: string): CatalogGameEntry | undefined;
  listLoadedIds(): string[];
}

const REFRESH_COOLDOWN_MS = 15_000;
const FETCH_TIMEOUT_MS = 10_000;

export function createServerCatalogLoader(
  opts: ServerCatalogLoaderOptions
): ServerCatalogLoader {
  const loaded = new Map<string, LoadedBundleMeta>();
  let inflight: Promise<void> | null = null;
  let lastRefreshAt = 0;

  async function fetchTextWithTimeout(url: string): Promise<string> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} fetching ${url}`);
      }
      return await res.text();
    } finally {
      clearTimeout(timer);
    }
  }

  async function loadEntry(entry: CatalogGameEntry): Promise<void> {
    if (!entry || typeof entry.id !== 'string' || !entry.id.trim()) return;
    if (opts.officialGameIds.has(entry.id)) return;
    if (typeof entry.bundleUrl !== 'string' || typeof entry.sha256 !== 'string') return;
    if (!/^[a-f0-9]{64}$/i.test(entry.sha256)) return;

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(entry.bundleUrl.trim());
    } catch {
      return;
    }
    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') return;

    const normalizedHash = entry.sha256.toLowerCase();
    const existing = loaded.get(entry.id);
    if (existing && existing.sha256 === normalizedHash && opts.gameRegistry.has(entry.id)) {
      existing.entry = entry;
      return;
    }

    const sourceText = await fetchTextWithTimeout(parsedUrl.href);
    const actualHash = crypto.createHash('sha256').update(sourceText).digest('hex').toLowerCase();
    if (actualHash !== normalizedHash) {
      throw new Error(`SHA-256 mismatch for "${entry.id}" (expected ${normalizedHash}, got ${actualHash})`);
    }

    const securityIssues = scanBundleSecurity(sourceText);
    if (securityIssues.length > 0) {
      throw new Error(
        `Security scan blocked "${entry.id}": ${securityIssues.map((i) => i.code).join(', ')}`
      );
    }

    const dataUrl = `data:text/javascript;base64,${Buffer.from(sourceText, 'utf8').toString('base64')}`;
    const imported = (await import(/* @vite-ignore */ dataUrl)) as {
      default?: CommunityBundleExport;
      gameBundle?: CommunityBundleExport;
    };
    const bundle = imported.default ?? imported.gameBundle;
    if (!bundle?.module || !bundle?.ui) {
      throw new Error(`Bundle "${entry.id}" must export default { module, ui }`);
    }
    if (bundle.module.id !== entry.id || opts.officialGameIds.has(bundle.module.id)) {
      throw new Error(`Bundle id mismatch for "${entry.id}" (got "${String(bundle.module.id)}")`);
    }

    const report = validateGameModule(bundle.module);
    if (!report.ok) {
      throw new Error(
        `Invalid game module "${entry.id}": ${report.errors.map((e) => e.message).join('; ')}`
      );
    }

    if (existing) {
      for (const ixId of existing.interactionIds) {
        opts.interactionRegistry.unregister(ixId);
      }
    }

    opts.gameRegistry.register(bundle.module);

    const registeredIxIds: string[] = [];
    if (Array.isArray(bundle.interactions)) {
      for (const ix of bundle.interactions) {
        const ixReport = validateInteractionModule(ix);
        if (!ixReport.ok) {
          console.warn(
            `[catalog] Skipping invalid interaction in "${entry.id}": ${ixReport.errors.map((e) => e.message).join('; ')}`
          );
          continue;
        }
        if (!opts.interactionRegistry.has(ix.id)) {
          opts.interactionRegistry.register(ix);
          registeredIxIds.push(ix.id);
        }
      }
    }

    loaded.set(entry.id, {
      entry,
      sha256: normalizedHash,
      interactionIds: registeredIxIds
    });
  }

  async function doRefresh(): Promise<void> {
    const raw = await fetchTextWithTimeout(opts.catalogUrl);
    const parsed = JSON.parse(raw) as Partial<CatalogIndex>;
    if (parsed.schemaVersion !== 1 || !Array.isArray(parsed.games)) {
      throw new Error('Invalid catalog index (expected schemaVersion: 1 and games[])');
    }

    const activeIds = new Set<string>();
    for (const entry of parsed.games) {
      if (!entry || typeof entry.id !== 'string' || opts.officialGameIds.has(entry.id)) continue;
      activeIds.add(entry.id);
      try {
        await loadEntry(entry);
      } catch (err) {
        console.warn(`[catalog] Failed to load "${entry.id}":`, err instanceof Error ? err.message : String(err));
      }
    }

    for (const [id, meta] of [...loaded.entries()]) {
      if (!activeIds.has(id)) {
        opts.gameRegistry.unregister(id);
        for (const ixId of meta.interactionIds) {
          opts.interactionRegistry.unregister(ixId);
        }
        loaded.delete(id);
      }
    }
    lastRefreshAt = Date.now();
  }

  async function refresh(force = false): Promise<void> {
    if (inflight) return inflight;
    if (!force && lastRefreshAt > 0 && Date.now() - lastRefreshAt < REFRESH_COOLDOWN_MS) {
      return;
    }
    inflight = doRefresh()
      .catch((err) => {
        console.warn('[catalog] Refresh error:', err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        inflight = null;
      });
    return inflight;
  }

  async function ensureGamesLoaded(pool: readonly string[]): Promise<void> {
    const hasMissing = pool.some((id) => !opts.gameRegistry.has(id));
    if (hasMissing) {
      await refresh(false);
    }
  }

  return {
    refresh,
    ensureGamesLoaded,
    getEntry(gameId: string) {
      return loaded.get(gameId)?.entry;
    },
    listLoadedIds() {
      return [...loaded.keys()];
    }
  };
}
