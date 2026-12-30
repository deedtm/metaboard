import type { GameRegistry } from './registry.js';
import type { GameModule, LocalizedText, ResolvedBaseSurface, SurfaceRequirement } from './types.js';

export function isGameCompatibleWithPlayers(mod: GameModule, playerCount: number): boolean {
  return playerCount >= mod.minPlayers && playerCount <= mod.maxPlayers;
}

export type ResolveSurfaceResult =
  | { ok: true; surface: ResolvedBaseSurface }
  | { ok: false; conflictsWith: string[]; reason: LocalizedText };

export interface CompatibilityResult {
  compatible: boolean;
  conflictsWith: string[];
  reason?: LocalizedText;
}

interface GridBounds {
  minRows: number;
  maxRows: number;
  minCols: number;
  maxCols: number;
  preferredRows: number;
  preferredCols: number;
  gridStyle: 'checkered' | 'plain';
  isIntersection: boolean;
}

function toGridBounds(req: SurfaceRequirement): GridBounds | null {
  if (req.kind === 'grid') {
    return {
      minRows: req.minRows,
      maxRows: req.maxRows,
      minCols: req.minCols,
      maxCols: req.maxCols,
      preferredRows: req.preferredRows,
      preferredCols: req.preferredCols,
      gridStyle: req.gridStyle ?? 'plain',
      isIntersection: false
    };
  }
  if (req.kind === 'intersections') {
    const rows = Math.max(1, req.rows - 1);
    const cols = Math.max(1, req.cols - 1);
    return {
      minRows: rows,
      maxRows: rows,
      minCols: cols,
      maxCols: cols,
      preferredRows: rows,
      preferredCols: cols,
      gridStyle: 'plain',
      isIntersection: true
    };
  }
  return null;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function resolveBaseSurface(
  pool: readonly string[],
  registry: GameRegistry
): ResolveSurfaceResult {
  if (pool.length === 0) {
    return {
      ok: false,
      conflictsWith: [],
      reason: {
        ru: 'Выберите хотя бы одну игру',
        en: 'Select at least one game'
      }
    };
  }

  const uniquePool = [...new Set(pool)];
  const customEntries: { id: string; customId: string; label: LocalizedText }[] = [];
  const gridEntries: { id: string; bounds: GridBounds }[] = [];

  for (const id of uniquePool) {
    const mod = registry.require(id);
    const req = mod.surfaceRequirement;
    if (req.kind === 'overlay') {
      continue;
    }
    if (req.kind === 'custom') {
      customEntries.push({ id, customId: req.customId, label: req.label });
      continue;
    }
    const bounds = toGridBounds(req);
    if (bounds) {
      gridEntries.push({ id, bounds });
    }
  }

  if (customEntries.length === 0 && gridEntries.length === 0) {
    return { ok: true, surface: { kind: 'cardTable' } };
  }

  if (customEntries.length > 0) {
    const first = customEntries[0];
    const diffCustom = customEntries.filter((e) => e.customId !== first.customId);
    if (gridEntries.length > 0 || diffCustom.length > 0) {
      const conflictIds = [
        ...gridEntries.map((e) => e.id),
        ...diffCustom.map((e) => e.id)
      ];
      return {
        ok: false,
        conflictsWith: conflictIds,
        reason: {
          ru: `Особое поле «${first.label.ru}» несовместимо с выбранными играми`,
          en: `Custom surface "${first.label.en}" conflicts with selected games`
        }
      };
    }
    return {
      ok: true,
      surface: {
        kind: 'custom',
        customId: first.customId,
        label: first.label
      }
    };
  }

  let minRows = 1;
  let maxRows = Infinity;
  let minCols = 1;
  let maxCols = Infinity;
  let gridStyle: 'checkered' | 'plain' = 'plain';
  let hasIntersections = false;

  for (const { bounds } of gridEntries) {
    minRows = Math.max(minRows, bounds.minRows);
    maxRows = Math.min(maxRows, bounds.maxRows);
    minCols = Math.max(minCols, bounds.minCols);
    maxCols = Math.min(maxCols, bounds.maxCols);
    if (bounds.gridStyle === 'checkered') gridStyle = 'checkered';
    if (bounds.isIntersection) hasIntersections = true;
  }

  if (minRows > maxRows || minCols > maxCols) {
    return {
      ok: false,
      conflictsWith: gridEntries.map((e) => e.id),
      reason: {
        ru: 'Несовместимые размеры игрового поля',
        en: 'Incompatible board dimensions'
      }
    };
  }

  const fixedRows = gridEntries.find((e) => e.bounds.minRows === e.bounds.maxRows);
  const fixedCols = gridEntries.find((e) => e.bounds.minCols === e.bounds.maxCols);
  const rows = clamp(
    fixedRows ? fixedRows.bounds.minRows : gridEntries[0].bounds.preferredRows,
    minRows,
    maxRows
  );
  const cols = clamp(
    fixedCols ? fixedCols.bounds.minCols : gridEntries[0].bounds.preferredCols,
    minCols,
    maxCols
  );

  return {
    ok: true,
    surface: {
      kind: 'grid',
      rows,
      cols,
      gridStyle,
      hasIntersections
    }
  };
}

export function checkGamePoolCompatibility(
  selectedPool: readonly string[],
  candidateId: string,
  registry: GameRegistry,
  playerCount = 2
): CompatibilityResult {
  const candidateMod = registry.get(candidateId);
  if (candidateMod && !isGameCompatibleWithPlayers(candidateMod, playerCount)) {
    const tooFew = playerCount < candidateMod.minPlayers;
    return {
      compatible: false,
      conflictsWith: [],
      reason: tooFew
        ? {
            ru: `От ${candidateMod.minPlayers} игр.`,
            en: `Min ${candidateMod.minPlayers}P`
          }
        : {
            ru: `До ${candidateMod.maxPlayers} игр.`,
            en: `Max ${candidateMod.maxPlayers}P`
          }
    };
  }
  if (selectedPool.length === 0 || selectedPool.includes(candidateId)) {
    return { compatible: true, conflictsWith: [] };
  }

  const combined = resolveBaseSurface([...selectedPool, candidateId], registry);
  if (combined.ok) {
    return { compatible: true, conflictsWith: [] };
  }

  const conflictsWith: string[] = [];
  for (const existingId of selectedPool) {
    const pairCheck = resolveBaseSurface([existingId, candidateId], registry);
    if (!pairCheck.ok) {
      conflictsWith.push(existingId);
    }
  }

  return {
    compatible: false,
    conflictsWith: conflictsWith.length > 0 ? conflictsWith : combined.conflictsWith,
    reason: combined.reason
  };
}

export function formatBaseSurfaceLabel(surface: ResolvedBaseSurface): LocalizedText {
  if (surface.kind === 'cardTable') {
    return { ru: 'Карточный стол (без сетки)', en: 'Card table (no grid)' };
  }
  if (surface.kind === 'custom') {
    return surface.label;
  }
  const styleRu = surface.gridStyle === 'checkered' ? ' (шахматная)' : '';
  const styleEn = surface.gridStyle === 'checkered' ? ' (checkered)' : '';
  const intRu = surface.hasIntersections ? ` + пересечения ${surface.rows + 1}×${surface.cols + 1}` : '';
  const intEn = surface.hasIntersections ? ` + ${surface.rows + 1}×${surface.cols + 1} intersections` : '';
  return {
    ru: `Сетка ${surface.rows}×${surface.cols}${styleRu}${intRu}`,
    en: `Grid ${surface.rows}×${surface.cols}${styleEn}${intEn}`
  };
}
