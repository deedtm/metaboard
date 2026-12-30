import type { GameModule, InteractionModule, LocalizedText } from './types.js';

export class GameRegistry {
  private readonly modules = new Map<string, GameModule<any, any>>();

  register<TState, TPublic>(mod: GameModule<TState, TPublic>): this {
    this.modules.set(mod.id, mod as GameModule<any, any>);
    return this;
  }

  get(id: string): GameModule<any, any> | undefined {
    return this.modules.get(id);
  }

  has(id: string): boolean {
    return this.modules.has(id);
  }

  unregister(id: string): boolean {
    return this.modules.delete(id);
  }

  require(id: string): GameModule<any, any> {
    const mod = this.modules.get(id);
    if (!mod) {
      throw new Error(`Unknown game module: "${id}"`);
    }
    return mod;
  }

  list(): GameModule<any, any>[] {
    return [...this.modules.values()];
  }

  resolveSettings(id: string, overrides?: Record<string, unknown>): Record<string, unknown> {
    const mod = this.require(id);
    const resolved: Record<string, unknown> = {};
    for (const def of mod.settingsSchema) {
      const candidate = overrides?.[def.key];
      if (candidate === undefined) {
        resolved[def.key] = def.defaultValue;
        continue;
      }
      if (def.type === 'select' && def.options) {
        const valid = def.options.some((o) => o.value === String(candidate));
        resolved[def.key] = valid ? String(candidate) : def.defaultValue;
      } else if (def.type === 'toggle') {
        resolved[def.key] = Boolean(candidate);
      } else if (def.type === 'number') {
        const n = Number(candidate);
        if (Number.isFinite(n)) {
          const min = def.min ?? -Infinity;
          const max = def.max ?? Infinity;
          resolved[def.key] = Math.min(max, Math.max(min, n));
        } else {
          resolved[def.key] = def.defaultValue;
        }
      }
    }
    return resolved;
  }
}

export class InteractionRegistry {
  private readonly modules = new Map<string, InteractionModule>();

  register(mod: InteractionModule): this {
    this.modules.set(mod.id, mod);
    return this;
  }

  get(id: string): InteractionModule | undefined {
    return this.modules.get(id);
  }

  has(id: string): boolean {
    return this.modules.has(id);
  }

  unregister(id: string): boolean {
    return this.modules.delete(id);
  }

  list(): InteractionModule[] {
    return [...this.modules.values()];
  }

  listCompatible(pool: readonly string[]): InteractionModule[] {
    const set = new Set(pool);
    return this.list().filter((mod) =>
      mod.sourceGames.some(
        (src) => set.has(src) && mod.targetGames.some((tgt) => tgt !== src && set.has(tgt))
      )
    );
  }
}

export function resolveGameRules(
  mod: GameModule<any, any>,
  rawSettings: Record<string, unknown> | undefined,
  registry: GameRegistry,
  playerCount?: number
): LocalizedText[] {
  const resolved = registry.resolveSettings(mod.id, rawSettings);
  if (mod.getRules) {
    return [...mod.getRules(resolved, playerCount)];
  }
  const out: LocalizedText[] = [...(mod.rules ?? [])];
  if (mod.modeRules) {
    for (const def of mod.settingsSchema) {
      const mapForKey = mod.modeRules[def.key];
      if (!mapForKey) continue;
      const valKey = String(resolved[def.key] ?? def.defaultValue);
      const extra = mapForKey[valKey];
      if (extra?.length) {
        out.push(...extra);
      }
    }
  }
  return out;
}
