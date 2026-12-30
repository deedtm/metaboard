import {
  resolveGameRules,
  type GameModule,
  type GameRegistry,
  type InteractionModule,
  type InteractionRegistry
} from '@metaboard/core';
import type { RoomSnapshot } from '@metaboard/proto';
import type { UserPrefs } from '../state/prefs.js';
import { getClientGamePlugin } from '../games/index.js';
import { createIcon } from './icons.js';
import { UI, t } from '../i18n.js';
import { playUiTap, playUiToggle } from '../feedback/sound.js';

export type RulesTab = 'games' | 'chaos';

export interface RulesPanelOptions {
  room: RoomSnapshot;
  registry: GameRegistry;
  interactionRegistry: InteractionRegistry;
  prefs: UserPrefs;
  open: boolean;
  tab: RulesTab;
  animateOpen: boolean;
  focusGameId?: string | null;
  openGameIds?: ReadonlySet<string> | null;
  onOpen(tab?: RulesTab): void;
  onClose(): void;
  onSelectTab(tab: RulesTab): void;
}

export interface RulesContentOptions {
  room: RoomSnapshot;
  registry: GameRegistry;
  interactionRegistry: InteractionRegistry;
  prefs: UserPrefs;
  mode: 'lobby' | 'match';
  tab?: RulesTab;
  focusGameId?: string | null;
  openGameIds?: ReadonlySet<string> | null;
}

function resolvePrimaryModeLabel(
  mod: GameModule,
  rawSettings: Record<string, unknown> | undefined,
  registry: GameRegistry,
  lang: 'ru' | 'en',
  playerCount: number
): string | null {
  const resolved = registry.resolveSettings(mod.id, rawSettings);
  if (mod.getActiveModeLabel) {
    const custom = mod.getActiveModeLabel(resolved, playerCount);
    if (custom) return t(custom, lang);
  }
  const firstSelect = mod.settingsSchema.find((d) => d.type === 'select' && d.options?.length);
  if (!firstSelect || !firstSelect.options) return null;
  const val = String(resolved[firstSelect.key] ?? firstSelect.defaultValue);
  const opt = firstSelect.options.find((o) => o.value === val);
  return opt ? t(opt.label, lang) : null;
}

function buildIxCard(
  ix: InteractionModule,
  pool: readonly string[],
  lang: 'ru' | 'en',
  active: boolean,
  showStatusPill: boolean
): HTMLElement {
  const card = document.createElement('div');
  card.className = `mb-rules-ix-card ${active ? '' : 'is-inactive'}`;

  const top = document.createElement('div');
  top.className = 'mb-rules-ix-top';

  const emblems = document.createElement('span');
  emblems.className = 'mb-ix-emblems';
  const srcId = ix.sourceGames.find((g) => pool.includes(g)) ?? ix.sourceGames[0];
  const tgtId =
    ix.targetGames.find((g) => g !== srcId && pool.includes(g)) ?? ix.targetGames[0];
  const srcPlugin = srcId ? getClientGamePlugin(srcId) : undefined;
  const tgtPlugin = tgtId ? getClientGamePlugin(tgtId) : undefined;
  if (srcPlugin) emblems.appendChild(srcPlugin.renderIcon(24));
  const arrow = document.createElement('span');
  arrow.className = 'mb-ix-arrow';
  arrow.appendChild(createIcon('arrowRight', 13));
  emblems.appendChild(arrow);
  if (tgtPlugin) emblems.appendChild(tgtPlugin.renderIcon(24));

  const title = document.createElement('span');
  title.className = 'mb-rules-ix-title';
  title.textContent = t(ix.name, lang);

  top.append(emblems, title);

  if (showStatusPill) {
    const pill = document.createElement('span');
    pill.className = `mb-rules-status-pill ${active ? 'is-on' : ''}`;
    pill.textContent = active ? t(UI.onShort, lang) : t(UI.offShort, lang);
    top.appendChild(pill);
  }

  const desc = document.createElement('div');
  desc.className = 'mb-rules-ix-desc';
  desc.textContent = t(ix.description, lang);

  card.append(top, desc);
  return card;
}

function buildGameDetails(
  gameId: string,
  mod: GameModule,
  rawSettings: Record<string, unknown> | undefined,
  registry: GameRegistry,
  lang: 'ru' | 'en',
  activeGameId: string | null,
  shouldOpen: boolean,
  playerCount: number
): HTMLDetailsElement {
  const plugin = getClientGamePlugin(gameId);
  const details = document.createElement('details');
  details.className = `mb-rules-game ${gameId === activeGameId ? 'is-active' : ''}`;
  details.dataset.rulesGameId = gameId;
  if (shouldOpen) details.open = true;

  const summary = document.createElement('summary');
  summary.className = 'mb-rules-game-sum';
  if (plugin) summary.appendChild(plugin.renderIcon(30));

  const nameCol = document.createElement('span');
  nameCol.className = 'mb-rules-game-name-col';

  const name = document.createElement('span');
  name.className = 'mb-rules-game-name';
  name.textContent = t(mod.name, lang);
  nameCol.appendChild(name);

  const modeLabel = resolvePrimaryModeLabel(mod, rawSettings, registry, lang, playerCount);
  if (modeLabel) {
    const modeSub = document.createElement('span');
    modeSub.className = 'mb-rules-game-mode';
    modeSub.textContent = modeLabel;
    nameCol.appendChild(modeSub);
  }

  summary.appendChild(nameCol);

  if (gameId === activeGameId) {
    const now = document.createElement('span');
    now.className = 'mb-rules-now-pill';
    now.textContent = t(UI.rulesActiveNow, lang);
    summary.appendChild(now);
  }

  summary.appendChild(createIcon('chevronDown', 16, 'mb-rules-chevron'));
  details.appendChild(summary);

  const list = document.createElement('ul');
  list.className = 'mb-rules-bullets';
  const resolvedRules = resolveGameRules(mod, rawSettings, registry, playerCount);
  const items = resolvedRules.length ? resolvedRules : [mod.description];
  for (const bullet of items) {
    const li = document.createElement('li');
    li.textContent = t(bullet, lang);
    list.appendChild(li);
  }
  details.appendChild(list);
  return details;
}

function buildMatchSettingsChips(
  room: RoomSnapshot,
  lang: 'ru' | 'en'
): HTMLElement {
  const match = room.match!;
  const cfg = match.config;
  const wrap = document.createElement('div');
  wrap.className = 'mb-rules-match-meta';

  const addChip = (label: string, val: string) => {
    const chip = document.createElement('span');
    chip.className = 'mb-rules-meta-chip';
    const l = document.createElement('span');
    l.className = 'mb-rules-meta-lbl';
    l.textContent = label;
    const v = document.createElement('strong');
    v.textContent = val;
    chip.append(l, v);
    wrap.appendChild(chip);
  };

  if (match.baseSurface.kind === 'grid') {
    addChip(t(UI.baseSurfaceShort, lang), `${match.baseSurface.rows}×${match.baseSurface.cols}`);
  } else if (match.baseSurface.kind === 'cardTable') {
    addChip(t(UI.baseSurfaceShort, lang), t(UI.cardTableShort, lang));
  }

  if (cfg.pool.length > 1) {
    const rotLabel =
      cfg.rouletteMode === 'bag'
        ? t(UI.rouletteBag, lang)
        : cfg.rouletteMode === 'noRepeat'
          ? t(UI.rouletteNoRepeat, lang)
          : t(UI.roulettePure, lang);
    addChip(t(UI.matchRotationLabel, lang), rotLabel);
    if (cfg.earlyMajorityWin) addChip(t(UI.matchMajorityLabel, lang), t(UI.onShort, lang));
    if (cfg.paceSync) addChip(t(UI.matchPaceSyncLabel, lang), t(UI.onShort, lang));
  }

  addChip(
    t(UI.matchTimerLabel, lang),
    cfg.turnTimerSec ? `${cfg.turnTimerSec} ${t(UI.secShort, lang)}` : t(UI.timerOff, lang)
  );

  return wrap;
}

export function renderRulesContent(opts: RulesContentOptions): HTMLElement {
  const { room, registry, interactionRegistry, prefs, mode, focusGameId, openGameIds } = opts;
  const lang = prefs.lang;
  const isMatch = mode === 'match' && Boolean(room.match);
  const config = isMatch ? room.match!.config : room.config;
  const playerCount = isMatch ? room.match!.playerCount : Math.max(2, room.players.length);
  const pool = config.pool;
  const activeGameId = isMatch ? room.match!.activeGameId : null;
  const tab: RulesTab = opts.tab ?? 'games';

  const compatibleIx = pool.length >= 2 ? interactionRegistry.listCompatible(pool) : [];
  const activeIxIds = new Set(
    config.dependentMode
      ? config.interactionIds.filter((id) => compatibleIx.some((m) => m.id === id))
      : []
  );

  const body = document.createElement('div');
  body.className = 'mb-rules-body';
  body.dataset.rulesTabBody = isMatch ? tab : 'lobby';

  if (mode === 'lobby') {
    if (pool.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'mb-rules-empty';
      empty.textContent = t(UI.lobbyEmptyRulesHint, lang);
      body.appendChild(empty);
      return body;
    }

    if (pool.length > 1) {
      const overview = document.createElement('div');
      overview.className = 'mb-rules-overview';
      overview.textContent = t(UI.rulesMatchOverview, lang);
      body.appendChild(overview);
    }

    for (const gameId of pool) {
      const mod = registry.get(gameId);
      if (!mod) continue;
      // In Lobby setup, ALL selected games are expanded by default!
      body.appendChild(
        buildGameDetails(
          gameId,
          mod,
          config.gameSettings[gameId],
          registry,
          lang,
          null,
          true,
          playerCount
        )
      );
    }

    const activeLinks = compatibleIx.filter((ix) => activeIxIds.has(ix.id));
    if (activeLinks.length > 0) {
      const chaosHeader = document.createElement('div');
      chaosHeader.className = 'mb-rules-chaos-subhead';
      chaosHeader.appendChild(createIcon('zap', 14));
      const chTxt = document.createElement('span');
      chTxt.textContent = `${t(UI.rulesTabChaos, lang)} · ${activeLinks.length}`;
      chaosHeader.appendChild(chTxt);
      body.appendChild(chaosHeader);

      for (const ix of activeLinks) {
        body.appendChild(buildIxCard(ix, pool, lang, true, false));
      }
    }
    return body;
  }

  // Match-only content: show compact match settings summary + ONLY games/chaos of THIS match
  if (tab === 'games') {
    body.appendChild(buildMatchSettingsChips(room, lang));

    if (pool.length > 1) {
      const overview = document.createElement('div');
      overview.className = 'mb-rules-overview';
      overview.textContent = t(UI.rulesMatchOverview, lang);
      body.appendChild(overview);
    }

    const orderedPool =
      activeGameId && pool.includes(activeGameId)
        ? [activeGameId, ...pool.filter((id) => id !== activeGameId)]
        : [...pool];
    const defaultOpenId = activeGameId ?? (focusGameId && orderedPool.includes(focusGameId) ? focusGameId : orderedPool[0]);

    for (const gameId of orderedPool) {
      const mod = registry.get(gameId);
      if (!mod) continue;
      const shouldOpen = openGameIds ? openGameIds.has(gameId) : gameId === defaultOpenId;
      body.appendChild(
        buildGameDetails(
          gameId,
          mod,
          config.gameSettings[gameId],
          registry,
          lang,
          activeGameId,
          shouldOpen,
          playerCount
        )
      );
    }
  } else {
    const activeLinks = compatibleIx.filter((ix) => activeIxIds.has(ix.id));
    for (const ix of activeLinks) {
      body.appendChild(buildIxCard(ix, pool, lang, true, false));
    }
  }

  return body;
}

export function renderRulesHost(opts: RulesPanelOptions): HTMLElement {
  const {
    room,
    registry,
    interactionRegistry,
    prefs,
    open,
    animateOpen,
    focusGameId,
    openGameIds
  } = opts;
  const lang = prefs.lang;
  const isMatch = Boolean(room.match && (room.phase === 'playing' || room.phase === 'finished'));
  const config = isMatch ? room.match!.config : room.config;
  const playerCount = isMatch ? room.match!.playerCount : Math.max(2, room.players.length);
  const pool = config.pool;

  const compatibleIx = pool.length >= 2 ? interactionRegistry.listCompatible(pool) : [];
  const activeIxIds = new Set(
    config.dependentMode
      ? config.interactionIds.filter((id) => compatibleIx.some((m) => m.id === id))
      : []
  );
  const activeIxCount = activeIxIds.size;
  const hasChaosTab = activeIxCount > 0;
  const effectiveTab: RulesTab = opts.tab === 'chaos' && hasChaosTab ? 'chaos' : 'games';

  const host = document.createElement('div');
  host.className = `mb-rules-host ${open ? 'is-open' : 'is-closed'}`;

  // Never show a floating right-edge button — Rules open strictly from the '...' menu during a match!
  if (!open) {
    return host;
  }

  const layer = document.createElement('div');
  layer.className = 'mb-rules-layer';
  layer.addEventListener('click', (e) => {
    if (e.target === layer) {
      playUiTap(prefs.soundEnabled);
      opts.onClose();
    }
  });

  const panel = document.createElement('aside');
  panel.className = `mb-rules-panel ${animateOpen ? '' : 'is-no-anim'}`;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', window.innerWidth < 1180 ? 'true' : 'false');
  panel.setAttribute('aria-label', t(isMatch ? UI.matchRulesTitle : UI.rulesTitle, lang));

  const head = document.createElement('div');
  head.className = 'mb-rules-head';
  const titleWrap = document.createElement('div');
  titleWrap.className = 'mb-rules-title-wrap';
  titleWrap.appendChild(createIcon('book', 19));
  const title = document.createElement('h2');
  title.className = 'mb-rules-title';
  title.textContent = t(isMatch ? UI.matchRulesTitle : UI.rulesTitle, lang);
  titleWrap.appendChild(title);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'mb-circle-icon-btn';
  closeBtn.setAttribute('aria-label', t(UI.cancel, lang));
  closeBtn.appendChild(createIcon('close', 18));
  closeBtn.addEventListener('click', () => {
    playUiTap(prefs.soundEnabled);
    opts.onClose();
  });
  head.append(titleWrap, closeBtn);
  panel.appendChild(head);

  if (hasChaosTab) {
    const tabs = document.createElement('div');
    tabs.className = 'mb-rules-tabs';
    tabs.setAttribute('role', 'tablist');

    const gamesTabBtn = document.createElement('button');
    gamesTabBtn.type = 'button';
    gamesTabBtn.className = `mb-rules-tab ${effectiveTab === 'games' ? 'active' : ''}`;
    gamesTabBtn.setAttribute('role', 'tab');
    gamesTabBtn.setAttribute('aria-selected', String(effectiveTab === 'games'));
    gamesTabBtn.dataset.rulesTab = 'games';
    gamesTabBtn.textContent = t(UI.rulesTabGames, lang);
    gamesTabBtn.addEventListener('click', () => {
      if (effectiveTab === 'games') return;
      playUiToggle(prefs.soundEnabled, false);
      opts.onSelectTab('games');
    });

    const chaosTabBtn = document.createElement('button');
    chaosTabBtn.type = 'button';
    chaosTabBtn.className = `mb-rules-tab ${effectiveTab === 'chaos' ? 'active' : ''}`;
    chaosTabBtn.setAttribute('role', 'tab');
    chaosTabBtn.setAttribute('aria-selected', String(effectiveTab === 'chaos'));
    chaosTabBtn.dataset.rulesTab = 'chaos';
    chaosTabBtn.appendChild(createIcon('zap', 14));
    const cTxt = document.createElement('span');
    cTxt.textContent = t(UI.rulesTabChaos, lang);
    chaosTabBtn.appendChild(cTxt);
    const cntPill = document.createElement('span');
    cntPill.className = 'mb-rules-tab-count';
    cntPill.textContent = String(activeIxCount);
    chaosTabBtn.appendChild(cntPill);
    chaosTabBtn.addEventListener('click', () => {
      if (effectiveTab === 'chaos') return;
      playUiToggle(prefs.soundEnabled, true);
      opts.onSelectTab('chaos');
    });

    tabs.append(gamesTabBtn, chaosTabBtn);
    panel.appendChild(tabs);
  }

  panel.appendChild(
    renderRulesContent({
      room,
      registry,
      interactionRegistry,
      prefs,
      mode: isMatch ? 'match' : 'lobby',
      tab: effectiveTab,
      focusGameId,
      openGameIds
    })
  );
  layer.appendChild(panel);
  host.appendChild(layer);
  return host;
}
