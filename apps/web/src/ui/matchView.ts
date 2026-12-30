import type { GameRegistry } from '@metaboard/core';
import type { RoomSnapshot } from '@metaboard/proto';
import type { BoardViewMode, UserPrefs } from '../state/prefs.js';
import { getSeatAvatar } from '../state/prefs.js';
import { getClientGamePlugin } from '../games/index.js';
import { renderUnifiedBoard } from './boardView.js';
import { createAvatar, createIcon } from './icons.js';
import { UI, formatPlayerName, t } from '../i18n.js';
import { playUiTap, playUiToggle } from '../feedback/sound.js';
import type { RulesTab } from './rulesPanel.js';

export interface MatchViewCallbacks {
  onSendAction(action: unknown): void;
  onResignGame(gameId: string): void;
  onResignMatch(): void;
  onSetViewMode(mode: BoardViewMode): void;
  onSetPhantomOpacity(opacity: number): void;
  onToggleTheme(): void;
  onToggleSound(): void;
  onToggleHaptics(): void;
  onToggleHidePhantoms(hidden: boolean): void;
  onToggleMenu(open: boolean): void;
  onOpenRules(tab?: RulesTab): void;
  onShowResultsNow(): void;
  onDismissError(): void;
  onRerender(): void;
}

export interface MatchViewRefs {
  root: HTMLElement;
  bannerContainer: HTMLElement;
  splashContainer: HTMLElement;
  boardStage: HTMLElement;
}

export function renderMatchView(
  room: RoomSnapshot,
  registry: GameRegistry,
  prefs: UserPrefs,
  hidePhantoms: boolean,
  menuOpen: boolean,
  animateMenu: boolean,
  showResultsPauseBtn: boolean,
  isTransitioning: boolean,
  switchInAnim: boolean,
  errorText: string | null,
  cb: MatchViewCallbacks
): MatchViewRefs {
  const match = room.match!;
  const lang = prefs.lang;
  const activeId = match.activeGameId;
  const activeMod = activeId ? registry.get(activeId) : undefined;
  const activeSlot = activeId ? match.slots[activeId] : undefined;
  const activePlugin = activeId ? getClientGamePlugin(activeId) : undefined;
  const isSandbox = room.mode === 'sandbox';
  const isStandalone = match.config.pool.length === 1;

  const root = document.createElement('div');
  root.className = `mb-screen mb-match ${isStandalone ? 'is-standalone' : ''} ${isTransitioning ? 'is-transitioning' : ''}`;
  if (isTransitioning) {
    root.dataset.switchPreview = 'true';
  }
  if (activeMod) {
    root.style.setProperty('--active-accent', activeMod.accentColor);
  }

  // Top bar: Score | Pool strip (only when multi-game!) | Timer + Menu
  const topBar = document.createElement('header');
  topBar.className = 'mb-match-top';

  const isMultiPlayer = match.playerCount > 2;
  let standingsPop: HTMLElement | null = null;

  if (isStandalone && !isMultiPlayer) {
    const spacer = document.createElement('div');
    spacer.className = 'mb-top-spacer';
    topBar.appendChild(spacer);
  } else if (isMultiPlayer) {
    // Compact leader pill + expandable standings popover for 3–6P party games
    const leaderWrap = document.createElement('div');
    leaderWrap.className = 'mb-leader-wrap';

    const ranked = Array.from({ length: match.playerCount }, (_, s) => ({
      seat: s,
      score: match.scores[s] ?? 0
    })).sort((a, b) => b.score - a.score || a.seat - b.seat);
    const leader = ranked[0];

    const leaderBtn = document.createElement('button');
    leaderBtn.type = 'button';
    leaderBtn.className = 'mb-score-pill mb-leader-pill';
    leaderBtn.setAttribute('aria-label', t(UI.standingsTitle, lang));
    leaderBtn.setAttribute('aria-expanded', 'false');
    leaderBtn.appendChild(createAvatar(getSeatAvatar(leader.seat, room.yourSeat, prefs.avatarId, isSandbox), 22));
    const lNum = document.createElement('span');
    lNum.className = 'mb-sc-nums';
    lNum.textContent = `${leader.score} · ${match.playerCount}`;
    leaderBtn.append(lNum, createIcon('chevronDown', 14));

    standingsPop = document.createElement('div');
    standingsPop.className = 'mb-standings-pop';
    standingsPop.hidden = true;
    const standingsBackdrop = document.createElement('div');
    standingsBackdrop.className = 'mb-standings-backdrop';
    standingsBackdrop.hidden = true;
    ranked.forEach((entry, idx) => {
      const row = document.createElement('div');
      row.className = `mb-standings-row seat-${entry.seat}`;
      const rk = document.createElement('span');
      rk.className = 'mb-standings-rank';
      rk.textContent = `#${idx + 1}`;
      const av = createAvatar(getSeatAvatar(entry.seat, room.yourSeat, prefs.avatarId, isSandbox), 22);
      const nm = document.createElement('span');
      nm.className = 'mb-standings-name';
      nm.textContent = formatPlayerName(room.players[entry.seat], entry.seat, lang, isSandbox);
      const sc = document.createElement('span');
      sc.className = 'mb-standings-score';
      sc.textContent = String(entry.score);
      row.append(rk, av, nm, sc);
      standingsPop!.appendChild(row);
    });

    const closeStandings = () => {
      if (standingsPop) standingsPop.hidden = true;
      standingsBackdrop.hidden = true;
      leaderBtn.setAttribute('aria-expanded', 'false');
    };
    leaderBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      playUiTap(prefs.soundEnabled);
      const open = standingsPop!.hidden;
      standingsPop!.hidden = !open;
      standingsBackdrop.hidden = !open;
      leaderBtn.setAttribute('aria-expanded', String(open));
    });
    standingsBackdrop.addEventListener('click', closeStandings);
    root.addEventListener('click', closeStandings);

    leaderWrap.append(leaderBtn, standingsBackdrop, standingsPop);
    topBar.appendChild(leaderWrap);
  } else {
    const scoreBox = document.createElement('div');
    scoreBox.className = 'mb-score-pill';
    const a0 = getSeatAvatar(0, room.yourSeat, prefs.avatarId, isSandbox);
    const a1 = getSeatAvatar(1, room.yourSeat, prefs.avatarId, isSandbox);
    const sNums = document.createElement('span');
    sNums.className = 'mb-sc-nums';
    sNums.textContent = `${match.scores[0]}:${match.scores[1]}`;
    scoreBox.append(createAvatar(a0, 24), sNums, createAvatar(a1, 24));
    topBar.appendChild(scoreBox);
  }

  const boardStageWrap = document.createElement('div');
  boardStageWrap.className = 'mb-board-wrap';
  let spotlightGameId: string | null = null;

  const mountBoard = () => {
    boardStageWrap.innerHTML = '';
    const stage = renderUnifiedBoard({
      match,
      phase: room.phase,
      interactive: !isTransitioning,
      registry,
      yourSeat: room.yourSeat,
      isSandbox,
      soundEnabled: prefs.soundEnabled,
      myAvatarId: prefs.avatarId,
      viewMode: prefs.boardViewMode,
      hidePhantoms,
      spotlightGameId,
      lang,
      players: room.players,
      sendAction: cb.onSendAction,
      rerender: cb.onRerender
    });
    boardStageWrap.appendChild(stage);
  };

  if (isStandalone && activeMod && activePlugin) {
    // Authentic single-game header title from the game module itself
    const singleTitle = document.createElement('div');
    singleTitle.className = 'mb-standalone-title';
    singleTitle.appendChild(activePlugin.renderIcon(30));
    const nm = document.createElement('span');
    nm.textContent = t(activeMod.name, lang);
    singleTitle.appendChild(nm);
    topBar.appendChild(singleTitle);
  } else {
    const isDensePool = match.config.pool.length >= 6;
    const poolStrip = document.createElement('div');
    poolStrip.className = `mb-pool-strip ${isDensePool ? 'is-dense' : ''}`;

    for (const gameId of match.config.pool) {
      const mod = registry.require(gameId);
      const slot = match.slots[gameId];
      const plugin = getClientGamePlugin(gameId);
      const isActive = gameId === activeId;

      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = `mb-pool-pill ${isActive ? 'active' : ''} ${slot.finished ? 'finished' : ''}`;
      pill.style.setProperty('--pill-color', mod.accentColor);
      pill.title = t(mod.name, lang);
      pill.setAttribute('aria-label', t(mod.name, lang));

      if (plugin) {
        pill.appendChild(plugin.renderIcon(isDensePool ? 24 : 28));
      }
      if (isActive && !isDensePool) {
        const name = document.createElement('span');
        name.className = 'mb-pool-pill-name';
        name.textContent = t(mod.name, lang);
        pill.appendChild(name);
      }
      if (slot.finished && slot.seriesOutcome) {
        const winDot = document.createElement('span');
        winDot.className = `mb-win-dot seat-${slot.seriesOutcome.winnerSeat ?? 'draw'}`;
        pill.appendChild(winDot);
      } else if (slot.seriesBestOf > 1 && !isDensePool && match.playerCount <= 2) {
        const ser = document.createElement('span');
        ser.className = 'mb-pill-sub';
        ser.textContent = `${slot.seriesWins[0]}:${slot.seriesWins[1]}`;
        pill.appendChild(ser);
      }

      const showSpotlight = () => {
        if (!isActive) {
          spotlightGameId = gameId;
          mountBoard();
        }
      };
      const hideSpotlight = () => {
        if (spotlightGameId === gameId) {
          spotlightGameId = null;
          mountBoard();
        }
      };
      pill.addEventListener('mouseenter', showSpotlight);
      pill.addEventListener('mouseleave', hideSpotlight);
      pill.addEventListener('focus', showSpotlight);
      pill.addEventListener('blur', hideSpotlight);
      pill.addEventListener('click', () => {
        if (isActive) return;
        spotlightGameId = spotlightGameId === gameId ? null : gameId;
        mountBoard();
      });
      poolStrip.appendChild(pill);
    }
    topBar.appendChild(poolStrip);
  }

  const rightActions = document.createElement('div');
  rightActions.className = 'mb-match-top-right';

  if (room.turnDeadlineAt && room.phase === 'playing') {
    const timerEl = document.createElement('div');
    timerEl.className = 'mb-timer-pill';
    timerEl.appendChild(createIcon('clock', 14));
    const timerTxt = document.createElement('span');
    timerEl.appendChild(timerTxt);
    const updateTimer = () => {
      const rem = Math.max(0, Math.ceil((room.turnDeadlineAt! - Date.now()) / 1000));
      timerTxt.textContent = `${rem}`;
      timerEl.classList.toggle('danger', rem <= 5);
    };
    updateTimer();
    const iv = setInterval(() => {
      if (!timerEl.isConnected) {
        clearInterval(iv);
        return;
      }
      updateTimer();
    }, 250);
    rightActions.appendChild(timerEl);
  }

  const menuBtn = document.createElement('button');
  menuBtn.type = 'button';
  menuBtn.className = `mb-icon-pill mb-menu-btn ${menuOpen ? 'is-on' : ''}`;
  menuBtn.setAttribute('aria-label', t(UI.menuAria, lang));
  menuBtn.appendChild(createIcon('more', 20));
  menuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    playUiTap(prefs.soundEnabled);
    cb.onToggleMenu(!menuOpen);
  });
  rightActions.appendChild(menuBtn);

  topBar.appendChild(rightActions);
  root.appendChild(topBar);

  // Module-owned contextual HUD + turn indicator
  const statusBar = document.createElement('div');
  statusBar.className = 'mb-status-bar';

  let sidePanelEl: HTMLElement | null = null;
  if (activeSlot && activeMod) {
    const isMyTurn =
      room.phase === 'playing' &&
      !isTransitioning &&
      typeof room.yourSeat === 'number' &&
      activeSlot.expectedSeat === room.yourSeat;

    if (room.yourSeat === 'spectator') {
      const specPill = document.createElement('div');
      specPill.className = 'mb-spec-pill';
      specPill.appendChild(createIcon('eye', 14));
      const sTxt = document.createElement('span');
      sTxt.textContent = t(UI.spectatorBadge, lang);
      specPill.appendChild(sTxt);
      statusBar.appendChild(specPill);
    }

    if (room.phase === 'playing' && !activeSlot.finished) {
      const turnPill = document.createElement('div');
      turnPill.className = `mb-turn-pill seat-${activeSlot.expectedSeat} ${isMyTurn ? 'mine' : ''}`;
      turnPill.setAttribute('aria-live', 'polite');
      const dot = document.createElement('span');
      dot.className = `mb-turn-dot seat-${activeSlot.expectedSeat}`;
      const dotOverride = activePlugin?.getTurnDotStyle?.(activeSlot.expectedSeat);
      if (dotOverride) {
        dot.style.background = dotOverride.bg;
        if (dotOverride.border) {
          dot.style.boxShadow = `inset 0 0 0 1.5px ${dotOverride.border}`;
        }
      }
      const lbl = document.createElement('span');
      lbl.textContent = formatPlayerName(
        room.players[activeSlot.expectedSeat],
        activeSlot.expectedSeat,
        lang,
        isSandbox
      );
      turnPill.append(dot, lbl);
      statusBar.appendChild(turnPill);
    }

    if (match.config.dependentMode && match.config.interactionIds.length > 0) {
      const chaosBadge = document.createElement('button');
      chaosBadge.type = 'button';
      chaosBadge.className = 'mb-chaos-badge';
      chaosBadge.title = t(UI.chaosToggleDesc, lang);
      chaosBadge.setAttribute('aria-label', `${t(UI.rulesTabChaos, lang)} (${match.config.interactionIds.length})`);
      chaosBadge.appendChild(createIcon('zap', 13));
      const cCnt = document.createElement('span');
      cCnt.textContent = String(match.config.interactionIds.length);
      chaosBadge.appendChild(cCnt);
      chaosBadge.addEventListener('click', () => {
        playUiTap(prefs.soundEnabled);
        cb.onOpenRules('chaos');
      });
      statusBar.appendChild(chaosBadge);
    }

    if (activePlugin) {
      const boardFlipped =
        room.yourSeat === 1 &&
        match.config.pool.some((id) => Boolean(registry.get(id)?.flipForSeat1));
      const ctx = {
        slot: activeSlot,
        yourSeat: room.yourSeat,
        isMyTurn,
        isSandbox,
        lang,
        soundEnabled: prefs.soundEnabled,
        myAvatarId: prefs.avatarId,
        viewMode: prefs.boardViewMode,
        boardFlipped,
        players: room.players,
        sendAction: cb.onSendAction,
        rerender: cb.onRerender
      };
      const hud = activePlugin.renderHud?.(ctx);
      if (hud) {
        if (hud.dataset.showsTurn === 'true') {
          statusBar.querySelector('.mb-turn-pill')?.remove();
        }
        statusBar.appendChild(hud);
      }
      const hint = activePlugin.getStatusHint?.(ctx);
      if (hint) {
        const hintEl = document.createElement('span');
        hintEl.className = 'mb-hint-pill';
        hintEl.textContent = hint;
        statusBar.appendChild(hintEl);
      }
      const toolbar = activePlugin.renderToolbar?.(ctx);
      if (toolbar) {
        statusBar.appendChild(toolbar);
      }
      sidePanelEl = activePlugin.renderSidePanel?.(ctx) ?? null;
    }
  }

  const middle = document.createElement('div');
  middle.className = 'mb-match-middle';

  const center = document.createElement('div');
  center.className = 'mb-match-center';
  const bannerContainer = document.createElement('div');
  bannerContainer.className = 'mb-banner-layer';
  const splashContainer = document.createElement('div');
  splashContainer.className = 'mb-splash-layer';
  mountBoard();
  if (switchInAnim) {
    boardStageWrap.classList.add('mb-board-switch-in');
  }
  if (sidePanelEl) {
    center.appendChild(sidePanelEl);
  }
  center.append(boardStageWrap, bannerContainer, splashContainer);
  if (errorText) {
    const toast = document.createElement('button');
    toast.type = 'button';
    toast.className = 'mb-match-toast';
    toast.textContent = errorText;
    toast.addEventListener('click', cb.onDismissError);
    center.appendChild(toast);
  }
  middle.append(statusBar, center);
  root.appendChild(middle);

  // Bottom dock: multi-game layer controls OR post-final-move "Итоги" button
  const dock = document.createElement('footer');
  dock.className = 'mb-dock';

  if (showResultsPauseBtn) {
    const showBtn = document.createElement('button');
    showBtn.type = 'button';
    showBtn.className = 'mb-btn mb-btn-primary mb-show-results-btn';
    showBtn.appendChild(createIcon('trophy', 17));
    const lbl = document.createElement('span');
    lbl.textContent = t(UI.showResults, lang);
    showBtn.appendChild(lbl);
    showBtn.addEventListener('click', cb.onShowResultsNow);
    dock.appendChild(showBtn);
  } else {
    const gridGameCount = match.config.pool.filter((id) => {
      const kind = registry.require(id).surfaceRequirement.kind;
      return kind === 'grid' || kind === 'intersections';
    }).length;
    const showLayerControls = !isStandalone && match.baseSurface.kind === 'grid' && gridGameCount >= 2;

    if (showLayerControls) {
      const seg = document.createElement('div');
      seg.className = 'mb-segmented';

      const recBtn = document.createElement('button');
      recBtn.type = 'button';
      recBtn.className = `mb-seg-btn ${prefs.boardViewMode === 'recency' ? 'active' : ''}`;
      recBtn.setAttribute('aria-pressed', String(prefs.boardViewMode === 'recency'));
      recBtn.appendChild(createIcon('layers', 16));
      const recTxt = document.createElement('span');
      recTxt.textContent = t(UI.viewRecency, lang);
      recBtn.appendChild(recTxt);
      recBtn.addEventListener('click', () => {
        playUiToggle(prefs.soundEnabled, false);
        cb.onSetViewMode('recency');
      });

      const phBtn = document.createElement('button');
      phBtn.type = 'button';
      phBtn.className = `mb-seg-btn ${prefs.boardViewMode === 'phantom' ? 'active' : ''}`;
      phBtn.setAttribute('aria-pressed', String(prefs.boardViewMode === 'phantom'));
      phBtn.appendChild(createIcon('ghost', 16));
      const phTxt = document.createElement('span');
      phTxt.textContent = t(UI.viewPhantom, lang);
      phBtn.appendChild(phTxt);
      phBtn.addEventListener('click', () => {
        playUiToggle(prefs.soundEnabled, true);
        cb.onSetViewMode('phantom');
      });

      seg.append(recBtn, phBtn);
      dock.appendChild(seg);

      if (prefs.boardViewMode === 'phantom') {
        const eyeBtn = document.createElement('button');
        eyeBtn.type = 'button';
        eyeBtn.className = `mb-icon-pill ${hidePhantoms ? 'is-on' : ''}`;
        eyeBtn.setAttribute('aria-label', t(UI.hidePhantoms, lang));
        eyeBtn.setAttribute('aria-pressed', String(hidePhantoms));
        eyeBtn.appendChild(createIcon(hidePhantoms ? 'eyeOff' : 'eye', 19));
        eyeBtn.addEventListener('click', () => {
          playUiToggle(prefs.soundEnabled, !hidePhantoms);
          cb.onToggleHidePhantoms(!hidePhantoms);
        });
        dock.appendChild(eyeBtn);
      }
    }
  }
  root.appendChild(dock);

  if (menuOpen) {
    const backdrop = document.createElement('div');
    backdrop.className = 'mb-menu-backdrop';
    backdrop.addEventListener('click', () => cb.onToggleMenu(false));

    const pop = document.createElement('div');
    pop.className = `mb-menu-popover ${animateMenu ? '' : 'is-no-anim'}`;

    const rulesItem = buildMenuItem(
      'book',
      t(UI.matchRulesTitle, lang),
      null,
      false,
      () => {
        cb.onToggleMenu(false);
        cb.onOpenRules('games');
      }
    );
    const themeItem = buildMenuItem(
      prefs.theme === 'dark' ? 'sun' : 'moon',
      t(UI.themeLabel, lang),
      prefs.theme === 'dark' ? t(UI.themeDark, lang) : t(UI.themeLight, lang),
      false,
      () => cb.onToggleTheme()
    );
    const onLbl = t(UI.onShort, lang);
    const offLbl = t(UI.offShort, lang);
    const sfxItem = buildMenuItem(
      prefs.soundEnabled ? 'soundOn' : 'soundOff',
      t(UI.sound, lang),
      prefs.soundEnabled ? onLbl : offLbl,
      prefs.soundEnabled,
      () => cb.onToggleSound()
    );
    const vibItem = buildMenuItem(
      prefs.hapticsEnabled ? 'hapticsOn' : 'hapticsOff',
      t(UI.haptics, lang),
      prefs.hapticsEnabled ? onLbl : offLbl,
      prefs.hapticsEnabled,
      () => cb.onToggleHaptics()
    );
    pop.append(rulesItem, themeItem, sfxItem, vibItem);

    const gridGameCountForMenu = match.config.pool.filter((id) => {
      const kind = registry.require(id).surfaceRequirement.kind;
      return kind === 'grid' || kind === 'intersections';
    }).length;
    if (
      !isStandalone &&
      match.baseSurface.kind === 'grid' &&
      gridGameCountForMenu >= 2
    ) {
      const sliderWrap = document.createElement('div');
      sliderWrap.className = 'mb-menu-slider-row';
      const top = document.createElement('div');
      top.className = 'mb-menu-slider-top';
      const sLbl = document.createElement('span');
      sLbl.textContent = t(UI.phantomOpacity, lang);
      const sVal = document.createElement('span');
      sVal.className = 'mb-menu-slider-val';
      sVal.textContent = `${Math.round(prefs.phantomOpacity * 100)}%`;
      top.append(sLbl, sVal);

      const input = document.createElement('input');
      input.type = 'range';
      input.className = 'mb-range';
      input.min = '10';
      input.max = '75';
      input.step = '1';
      input.value = String(Math.round(prefs.phantomOpacity * 100));
      input.setAttribute('aria-label', t(UI.phantomOpacity, lang));
      input.addEventListener('click', (e) => e.stopPropagation());
      input.addEventListener('input', () => {
        const pct = Number(input.value);
        sVal.textContent = `${pct}%`;
        cb.onSetPhantomOpacity(pct / 100);
      });
      sliderWrap.append(top, input);
      pop.appendChild(sliderWrap);
    }

    if (activeId && room.yourSeat !== 'spectator' && room.phase === 'playing') {
      const div = document.createElement('div');
      div.className = 'mb-menu-divider';
      pop.appendChild(div);

      if (!isStandalone && !isTransitioning) {
        pop.appendChild(
          buildMenuItem(
            'flag',
            t(UI.resignGame, lang),
            null,
            false,
            () => {
              cb.onToggleMenu(false);
              cb.onResignGame(activeId);
            },
            true
          )
        );
      }
      pop.appendChild(
        buildMenuItem(
          'close',
          isStandalone ? t(UI.resignStandalone, lang) : t(UI.resignMatch, lang),
          null,
          false,
          () => {
            cb.onToggleMenu(false);
            cb.onResignMatch();
          },
          true
        )
      );
    }

    backdrop.appendChild(pop);
    root.appendChild(backdrop);
  }

  return { root, bannerContainer, splashContainer, boardStage: boardStageWrap };
}

function buildMenuItem(
  icon: Parameters<typeof createIcon>[0],
  label: string,
  badge: string | null,
  badgeOn: boolean,
  onClick: () => void,
  danger = false
): HTMLElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `mb-menu-item ${danger ? 'is-danger' : ''}`;
  btn.appendChild(createIcon(icon, 18));
  const txt = document.createElement('span');
  txt.className = 'mb-menu-item-label';
  txt.textContent = label;
  btn.appendChild(txt);
  if (badge) {
    const b = document.createElement('span');
    b.className = `mb-menu-badge ${badgeOn ? 'is-on' : ''}`;
    b.textContent = badge;
    btn.appendChild(b);
  }
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return btn;
}
