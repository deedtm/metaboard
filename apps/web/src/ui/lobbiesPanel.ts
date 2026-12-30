import type { GameRegistry, InteractionRegistry } from '@metaboard/core';
import type { PublicLobbySummary } from '@metaboard/proto';
import {
  countActiveLobbyFilters,
  createDefaultLobbyFilter,
  filterPublicLobbies,
  type LobbyCapacityFilter,
  type LobbyChaosFilter,
  type LobbyFilterState
} from '../state/lobbyBrowser.js';
import type { UserPrefs } from '../state/prefs.js';
import { getClientGamePlugin } from '../games/index.js';
import { createIcon } from './icons.js';
import { UI, t } from '../i18n.js';
import { playUiTap, playUiToggle } from '../feedback/sound.js';

export interface LobbiesPanelState {
  lobbies: PublicLobbySummary[];
  loading: boolean;
  error: boolean;
  filter: LobbyFilterState;
  filtersOpen: boolean;
}

export interface LobbiesPanelCallbacks {
  onJoinLobby(code: string): void;
  onRefresh(): void;
  onFilterChange(nextFilter: LobbyFilterState): void;
  onToggleFilters(open: boolean): void;
}

export type LobbiesPanelEl = HTMLElement & {
  __updateList?: (
    lobbies: PublicLobbySummary[],
    loading: boolean,
    error: boolean
  ) => void;
};

function makeFilterChip(
  label: string,
  active: boolean,
  onClick: () => void,
  iconEl?: Node
): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `mb-filter-chip ${active ? 'is-active' : ''}`;
  btn.setAttribute('aria-pressed', String(active));
  if (iconEl) btn.appendChild(iconEl);
  const txt = document.createElement('span');
  txt.textContent = label;
  btn.appendChild(txt);
  btn.addEventListener('click', onClick);
  return btn;
}

export function renderLobbiesPanel(
  initialState: LobbiesPanelState,
  registry: GameRegistry,
  interactionRegistry: InteractionRegistry,
  prefs: UserPrefs,
  cb: LobbiesPanelCallbacks
): LobbiesPanelEl {
  const lang = prefs.lang;
  let lobbies = initialState.lobbies;
  let loading = initialState.loading;
  let error = initialState.error;
  let filter: LobbyFilterState = {
    ...initialState.filter,
    gameIds: [...initialState.filter.gameIds],
    chaosIds: [...initialState.filter.chaosIds]
  };
  let filtersOpen = initialState.filtersOpen;

  const root = document.createElement('aside') as LobbiesPanelEl;
  root.className = 'mb-card mb-lobbies-panel';
  root.setAttribute('aria-label', t(UI.openLobbiesTitle, lang));

  // Header
  const head = document.createElement('div');
  head.className = 'mb-lobbies-head';

  const titleWrap = document.createElement('div');
  titleWrap.className = 'mb-lobbies-title-wrap';
  titleWrap.appendChild(createIcon('globe', 18));
  const title = document.createElement('h2');
  title.className = 'mb-pane-title';
  title.textContent = t(UI.openLobbiesTitle, lang);
  const countBadge = document.createElement('span');
  countBadge.className = 'mb-lobbies-count';
  titleWrap.append(title, countBadge);

  const headActions = document.createElement('div');
  headActions.className = 'mb-lobbies-head-actions';

  const filterBtn = document.createElement('button');
  filterBtn.type = 'button';
  filterBtn.className = `mb-circle-icon-btn mb-lobbies-tool-btn ${filtersOpen ? 'is-on' : ''}`;
  filterBtn.setAttribute('aria-label', t(UI.lobbiesFiltersAria, lang));
  filterBtn.setAttribute('aria-expanded', String(filtersOpen));
  filterBtn.appendChild(createIcon('filter', 17));
  const filterBadge = document.createElement('span');
  filterBadge.className = 'mb-filter-badge';
  filterBadge.hidden = true;
  filterBtn.appendChild(filterBadge);

  const refreshBtn = document.createElement('button');
  refreshBtn.type = 'button';
  refreshBtn.className = 'mb-circle-icon-btn mb-lobbies-tool-btn';
  refreshBtn.setAttribute('aria-label', t(UI.lobbiesRefreshAria, lang));
  refreshBtn.appendChild(createIcon('refresh', 17));
  refreshBtn.addEventListener('click', () => {
    playUiTap(prefs.soundEnabled);
    refreshBtn.classList.remove('mb-spin-once');
    void refreshBtn.offsetWidth;
    refreshBtn.classList.add('mb-spin-once');
    cb.onRefresh();
  });

  headActions.append(filterBtn, refreshBtn);
  head.append(titleWrap, headActions);
  root.appendChild(head);

  // Search bar
  const searchRow = document.createElement('div');
  searchRow.className = 'mb-lobbies-search-row';
  searchRow.appendChild(createIcon('search', 16, 'mb-lobbies-search-icon'));
  const searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.className = 'mb-input mb-lobbies-search';
  searchInput.placeholder = t(UI.lobbiesSearchPlaceholder, lang);
  searchInput.setAttribute('aria-label', t(UI.lobbiesSearchPlaceholder, lang));
  searchInput.value = filter.query;

  const clearSearchBtn = document.createElement('button');
  clearSearchBtn.type = 'button';
  clearSearchBtn.className = 'mb-lobbies-search-clear';
  clearSearchBtn.setAttribute('aria-label', t(UI.lobbiesClearFilters, lang));
  clearSearchBtn.appendChild(createIcon('close', 14));
  clearSearchBtn.hidden = !filter.query;
  searchRow.append(searchInput, clearSearchBtn);
  root.appendChild(searchRow);

  // Collapsible filters drawer
  const filtersDrawer = document.createElement('div');
  filtersDrawer.className = 'mb-lobbies-filters';
  filtersDrawer.hidden = !filtersOpen;
  root.appendChild(filtersDrawer);

  // Scrollable list
  const listEl = document.createElement('div');
  listEl.className = 'mb-lobbies-list';
  root.appendChild(listEl);

  const emitFilter = (next: LobbyFilterState) => {
    filter = next;
    cb.onFilterChange(next);
    updateBadgeAndControls();
    renderList();
  };

  const updateBadgeAndControls = () => {
    const activeCount = countActiveLobbyFilters(filter);
    filterBadge.textContent = String(activeCount);
    filterBadge.hidden = activeCount === 0;
    filterBtn.classList.toggle('is-on', filtersOpen || activeCount > 0);
    filterBtn.setAttribute('aria-expanded', String(filtersOpen));
    filtersDrawer.hidden = !filtersOpen;
    clearSearchBtn.hidden = !filter.query;
  };

  const renderFilters = () => {
    filtersDrawer.innerHTML = '';

    // 1. Seats / capacity
    const seatsGroup = document.createElement('div');
    seatsGroup.className = 'mb-filter-group';
    const seatsLabel = document.createElement('div');
    seatsLabel.className = 'mb-filter-label';
    seatsLabel.textContent = t(UI.lobbiesFilterSeats, lang);
    const seatsChips = document.createElement('div');
    seatsChips.className = 'mb-filter-chips';

    seatsChips.appendChild(
      makeFilterChip(t(UI.lobbiesOnlyWithSpace, lang), filter.onlyWithSpace, () => {
        playUiToggle(prefs.soundEnabled, !filter.onlyWithSpace);
        emitFilter({ ...filter, onlyWithSpace: !filter.onlyWithSpace });
        renderFilters();
      })
    );

    const caps: [LobbyCapacityFilter, string][] = [
      ['any', t(UI.lobbiesCapAny, lang)],
      ['2', t(UI.lobbiesCap2, lang)],
      ['3+', t(UI.lobbiesCapMulti, lang)]
    ];
    for (const [val, label] of caps) {
      seatsChips.appendChild(
        makeFilterChip(label, filter.capacity === val, () => {
          playUiTap(prefs.soundEnabled);
          emitFilter({ ...filter, capacity: val });
          renderFilters();
        })
      );
    }
    seatsGroup.append(seatsLabel, seatsChips);
    filtersDrawer.appendChild(seatsGroup);

    // 2. Games
    const gamesGroup = document.createElement('div');
    gamesGroup.className = 'mb-filter-group';
    const gamesLabel = document.createElement('div');
    gamesLabel.className = 'mb-filter-label';
    gamesLabel.textContent = t(UI.lobbiesFilterGames, lang);
    const gamesChips = document.createElement('div');
    gamesChips.className = 'mb-filter-chips';
    for (const mod of registry.list()) {
      const active = filter.gameIds.includes(mod.id);
      const icon = getClientGamePlugin(mod.id)?.renderIcon(18);
      gamesChips.appendChild(
        makeFilterChip(
          t(mod.name, lang),
          active,
          () => {
            playUiToggle(prefs.soundEnabled, !active);
            const nextIds = active
              ? filter.gameIds.filter((id) => id !== mod.id)
              : [...filter.gameIds, mod.id];
            emitFilter({ ...filter, gameIds: nextIds });
            renderFilters();
          },
          icon
        )
      );
    }
    gamesGroup.append(gamesLabel, gamesChips);
    filtersDrawer.appendChild(gamesGroup);

    // 3. Chaos mode + specific chaos links
    const chaosGroup = document.createElement('div');
    chaosGroup.className = 'mb-filter-group';
    const chaosLabel = document.createElement('div');
    chaosLabel.className = 'mb-filter-label';
    chaosLabel.textContent = t(UI.lobbiesFilterChaos, lang);
    const chaosChips = document.createElement('div');
    chaosChips.className = 'mb-filter-chips';

    const chaosModes: [LobbyChaosFilter, string][] = [
      ['any', t(UI.lobbiesChaosAny, lang)],
      ['none', t(UI.lobbiesChaosNone, lang)],
      ['any_chaos', t(UI.lobbiesChaosOn, lang)]
    ];
    for (const [val, label] of chaosModes) {
      chaosChips.appendChild(
        makeFilterChip(label, filter.chaosMode === val, () => {
          playUiTap(prefs.soundEnabled);
          emitFilter({
            ...filter,
            chaosMode: val,
            chaosIds: val === 'none' ? [] : filter.chaosIds
          });
          renderFilters();
        })
      );
    }

    for (const ix of interactionRegistry.list()) {
      const active = filter.chaosIds.includes(ix.id);
      chaosChips.appendChild(
        makeFilterChip(
          t(ix.name, lang),
          active,
          () => {
            playUiToggle(prefs.soundEnabled, !active);
            const nextIds = active
              ? filter.chaosIds.filter((id) => id !== ix.id)
              : [...filter.chaosIds, ix.id];
            emitFilter({
              ...filter,
              chaosMode: nextIds.length > 0 && filter.chaosMode === 'none' ? 'any' : filter.chaosMode,
              chaosIds: nextIds
            });
            renderFilters();
          },
          createIcon('zap', 13)
        )
      );
    }
    chaosGroup.append(chaosLabel, chaosChips);
    filtersDrawer.appendChild(chaosGroup);

    if (countActiveLobbyFilters(filter) > 0 || filter.query.trim()) {
      const resetRow = document.createElement('div');
      resetRow.className = 'mb-filter-reset-row';
      const resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'mb-filter-reset-btn';
      resetBtn.textContent = t(UI.lobbiesClearFilters, lang);
      resetBtn.addEventListener('click', () => {
        playUiTap(prefs.soundEnabled);
        searchInput.value = '';
        emitFilter(createDefaultLobbyFilter());
        renderFilters();
      });
      resetRow.appendChild(resetBtn);
      filtersDrawer.appendChild(resetRow);
    }
  };

  const renderList = () => {
    listEl.innerHTML = '';
    const filtered = filterPublicLobbies(lobbies, filter, registry, interactionRegistry);
    countBadge.textContent = String(filtered.length);

    if (loading && lobbies.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'mb-lobbies-empty';
      empty.textContent = t(UI.lobbiesLoading, lang);
      listEl.appendChild(empty);
      return;
    }

    if (error && lobbies.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'mb-lobbies-empty is-error';
      empty.appendChild(createIcon('alert', 18));
      const msg = document.createElement('span');
      msg.textContent = t(UI.lobbiesLoadError, lang);
      empty.appendChild(msg);
      listEl.appendChild(empty);
      return;
    }

    if (lobbies.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'mb-lobbies-empty';
      const et = document.createElement('div');
      et.className = 'mb-lobbies-empty-title';
      et.textContent = t(UI.lobbiesEmptyTitle, lang);
      const ed = document.createElement('div');
      ed.className = 'mb-lobbies-empty-desc';
      ed.textContent = t(UI.lobbiesEmptyDesc, lang);
      empty.append(et, ed);
      listEl.appendChild(empty);
      return;
    }

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'mb-lobbies-empty';
      const et = document.createElement('div');
      et.className = 'mb-lobbies-empty-title';
      et.textContent = t(UI.lobbiesNoMatches, lang);
      const resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'mb-filter-reset-btn';
      resetBtn.textContent = t(UI.lobbiesClearFilters, lang);
      resetBtn.addEventListener('click', () => {
        playUiTap(prefs.soundEnabled);
        searchInput.value = '';
        emitFilter(createDefaultLobbyFilter());
        renderFilters();
      });
      empty.append(et, resetBtn);
      listEl.appendChild(empty);
      return;
    }

    for (const lobby of filtered) {
      const isFull = lobby.playerCount >= lobby.maxPlayers;
      const item = document.createElement('button');
      item.type = 'button';
      item.className = `mb-lobby-item ${isFull ? 'is-full' : ''}`;
      item.dataset.lobbyCode = lobby.code;
      item.disabled = isFull;
      item.setAttribute(
        'aria-label',
        `${lobby.hostNickname} ${lobby.code} ${lobby.playerCount}/${lobby.maxPlayers} ${t(isFull ? UI.lobbiesFull : UI.lobbiesJoin, lang)}`
      );

      // Top row: host + code + timer + seats
      const top = document.createElement('div');
      top.className = 'mb-lobby-item-top';

      const idWrap = document.createElement('div');
      idWrap.className = 'mb-lobby-item-id';
      const hostEl = document.createElement('span');
      hostEl.className = 'mb-lobby-item-host';
      hostEl.textContent = lobby.hostNickname;
      const codeEl = document.createElement('span');
      codeEl.className = 'mb-lobby-item-code';
      codeEl.textContent = lobby.code;
      idWrap.append(hostEl, codeEl);

      const metaWrap = document.createElement('div');
      metaWrap.className = 'mb-lobby-item-meta';
      if (lobby.turnTimerSec) {
        const timerPill = document.createElement('span');
        timerPill.className = 'mb-lobby-item-timer';
        timerPill.appendChild(createIcon('clock', 12));
        const tVal = document.createElement('span');
        tVal.textContent = `${lobby.turnTimerSec}${t(UI.secShort, lang)}`;
        timerPill.appendChild(tVal);
        metaWrap.appendChild(timerPill);
      }

      const seatsPill = document.createElement('span');
      seatsPill.className = `mb-lobby-item-seats ${isFull ? 'is-full' : ''}`;
      seatsPill.appendChild(createIcon('users', 13));
      const sVal = document.createElement('span');
      sVal.textContent = `${lobby.playerCount}/${lobby.maxPlayers}`;
      seatsPill.appendChild(sVal);
      metaWrap.appendChild(seatsPill);

      top.append(idWrap, metaWrap);
      item.appendChild(top);

      // Games strip
      const gamesRow = document.createElement('div');
      gamesRow.className = 'mb-lobby-item-games';
      if (lobby.pool.length === 0) {
        const none = document.createElement('span');
        none.className = 'mb-lobby-item-muted';
        none.textContent = t(UI.lobbiesNoGamesYet, lang);
        gamesRow.appendChild(none);
      } else {
        for (const gameId of lobby.pool) {
          const mod = registry.get(gameId);
          const chip = document.createElement('span');
          chip.className = 'mb-lobby-game-chip';
          const icon = getClientGamePlugin(gameId)?.renderIcon(18);
          if (icon) chip.appendChild(icon);
          const name = document.createElement('span');
          name.textContent = mod ? t(mod.name, lang) : gameId;
          chip.appendChild(name);
          gamesRow.appendChild(chip);
        }
      }
      item.appendChild(gamesRow);

      // Chaos strip
      if (lobby.dependentMode && lobby.interactionIds.length > 0) {
        const chaosRow = document.createElement('div');
        chaosRow.className = 'mb-lobby-item-chaos';
        for (const ixId of lobby.interactionIds) {
          const ix = interactionRegistry.get(ixId);
          const chip = document.createElement('span');
          chip.className = 'mb-lobby-chaos-chip';
          chip.appendChild(createIcon('zap', 12));
          const name = document.createElement('span');
          name.textContent = ix ? t(ix.name, lang) : ixId;
          chip.appendChild(name);
          chaosRow.appendChild(chip);
        }
        item.appendChild(chaosRow);
      }

      if (!isFull) {
        item.addEventListener('click', () => {
          playUiTap(prefs.soundEnabled);
          cb.onJoinLobby(lobby.code);
        });
      }

      listEl.appendChild(item);
    }
  };

  searchInput.addEventListener('input', () => {
    emitFilter({ ...filter, query: searchInput.value });
  });
  clearSearchBtn.addEventListener('click', () => {
    searchInput.value = '';
    searchInput.focus();
    emitFilter({ ...filter, query: '' });
  });
  filterBtn.addEventListener('click', () => {
    playUiTap(prefs.soundEnabled);
    filtersOpen = !filtersOpen;
    cb.onToggleFilters(filtersOpen);
    updateBadgeAndControls();
  });

  renderFilters();
  updateBadgeAndControls();
  renderList();

  root.__updateList = (nextLobbies, nextLoading, nextError) => {
    lobbies = nextLobbies;
    loading = nextLoading;
    error = nextError;
    renderList();
  };

  return root;
}
