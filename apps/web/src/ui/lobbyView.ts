import {
  checkGamePoolCompatibility,
  formatBaseSurfaceLabel,
  isGameCompatibleWithPlayers,
  resolveBaseSurface,
  type GameRegistry,
  type InteractionRegistry,
  type MatchConfig,
  type RouletteMode
} from '@metaboard/core';
import type { RoomSnapshot } from '@metaboard/proto';
import { getSeatAvatar, type UserPrefs } from '../state/prefs.js';
import { OFFICIAL_GAME_IDS, getClientGamePlugin } from '../games/index.js';
import { createAvatar, createIcon } from './icons.js';
import { renderRulesContent } from './rulesPanel.js';
import { UI, formatPlayerName, t } from '../i18n.js';
import { playUiPop, playUiSuccess, playUiTap, playUiToggle } from '../feedback/sound.js';

export type LobbyPaneIndex = 0 | 1 | 2;

export interface LobbyViewCallbacks {
  onUpdateConfig(patch: Partial<MatchConfig>): void;
  onSetRoomAccess(patch: { isPublic?: boolean; maxPlayersLimit?: number | null }): void;
  onSetSandboxPlayers?(count: number): void;
  onToggleReady(ready: boolean): void;
  onStartMatch(): void;
  onLeave(): void;
  onPaneChange(pane: LobbyPaneIndex): void;
  onOpenGameSettings(gameId: string): void;
  onOpenClientSettings(): void;
  onOpenCatalog?(): void;
  onSharePack?(): void;
}

export type SettingsModalEl = HTMLElement & {
  __sync?: (nextRoom: RoomSnapshot, nextPrefs: UserPrefs) => void;
};

export type LobbyRootEl = HTMLElement & {
  __sync?: (nextRoom: RoomSnapshot, nextPrefs: UserPrefs) => void;
  __setPane?: (pane: LobbyPaneIndex) => void;
};

function computeAllSelectablePool(registry: GameRegistry, playerCount: number): string[] {
  const result: string[] = [];
  for (const mod of registry.list()) {
    if (!isGameCompatibleWithPlayers(mod, playerCount)) continue;
    const candidate = [...result, mod.id];
    if (resolveBaseSurface(candidate, registry).ok) {
      result.push(mod.id);
    }
  }
  return result;
}

function buildSelectRow(
  settingId: string,
  label: string,
  options: [string, string][],
  selected: string,
  disabled: boolean,
  onChange: (val: string) => void
): HTMLElement {
  const row = document.createElement('label');
  row.className = 'mb-setting-row';
  const span = document.createElement('span');
  span.className = 'mb-setting-label';
  span.textContent = label;
  const sel = document.createElement('select');
  sel.className = 'mb-select';
  sel.dataset.settingId = settingId;
  sel.disabled = disabled;
  for (const [val, txt] of options) {
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = txt;
    opt.selected = val === selected;
    sel.appendChild(opt);
  }
  sel.addEventListener('change', () => onChange(sel.value));
  row.append(span, sel);
  return row;
}

function buildSwitchRow(
  settingId: string,
  label: string,
  checked: boolean,
  disabled: boolean,
  onChange: (val: boolean) => void
): HTMLElement {
  const row = document.createElement('label');
  row.className = `mb-setting-row mb-switch-row ${disabled ? 'is-disabled' : ''}`;
  const span = document.createElement('span');
  span.className = 'mb-setting-label';
  span.textContent = label;
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.className = 'mb-switch';
  input.dataset.settingId = settingId;
  input.checked = checked;
  input.disabled = disabled;
  input.addEventListener('change', () => onChange(input.checked));
  row.append(span, input);
  return row;
}

function buildSwipeHintBtn(
  dir: 'left' | 'right',
  label: string,
  onClick: () => void
): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `mb-swipe-hint is-${dir}`;
  if (dir === 'left') {
    const arrow = document.createElement('span');
    arrow.className = 'mb-swipe-arrow';
    arrow.textContent = '‹';
    const txt = document.createElement('span');
    txt.textContent = label;
    btn.append(arrow, txt);
  } else {
    const txt = document.createElement('span');
    txt.textContent = label;
    const arrow = document.createElement('span');
    arrow.className = 'mb-swipe-arrow';
    arrow.textContent = '›';
    btn.append(txt, arrow);
  }
  btn.addEventListener('click', onClick);
  return btn;
}

export function renderLobbySettingsBody(
  room: RoomSnapshot,
  registry: GameRegistry,
  interactionRegistry: InteractionRegistry,
  prefs: UserPrefs,
  canEdit: boolean,
  cb: LobbyViewCallbacks
): HTMLElement {
  const lang = prefs.lang;
  const pool = room.config.pool;
  const isStandalonePool = pool.length === 1;
  const body = document.createElement('div');
  body.className = 'mb-settings-body';

  // Section 0: Lobby access (online only)
  if (room.mode === 'online') {
    const accessSec = document.createElement('div');
    accessSec.className = 'mb-settings-section';
    const accessTitle = document.createElement('div');
    accessTitle.className = 'mb-section-label';
    accessTitle.textContent = t(UI.lobbyAccessSection, lang);
    accessSec.appendChild(accessTitle);

    const publicBlock = document.createElement('div');
    publicBlock.className = 'mb-setting-block';
    const publicHint = document.createElement('div');
    publicHint.className = 'mb-setting-desc';
    publicHint.textContent = t(
      room.isPublic ? UI.publicLobbyOpenHint : UI.publicLobbyClosedHint,
      lang
    );
    publicBlock.appendChild(
      buildSwitchRow(
        'lobby:isPublic',
        t(UI.publicLobby, lang),
        room.isPublic,
        !canEdit,
        (checked) => {
          playUiToggle(prefs.soundEnabled, checked);
          publicHint.textContent = t(
            checked ? UI.publicLobbyOpenHint : UI.publicLobbyClosedHint,
            lang
          );
          cb.onSetRoomAccess({ isPublic: checked });
        }
      )
    );
    publicBlock.appendChild(publicHint);
    accessSec.appendChild(publicBlock);

    let poolCap = 6;
    if (pool.length > 0) {
      for (const id of pool) {
        const mod = registry.get(id);
        if (mod && mod.maxPlayers < poolCap) poolCap = mod.maxPlayers;
      }
      poolCap = Math.max(2, Math.min(6, poolCap));
    }
    if (poolCap > 2) {
      const minLimit = Math.max(2, room.players.length);
      const limitOptions: [string, string][] = [
        ['0', `${t(UI.maxPlayersAuto, lang)} (${poolCap})`]
      ];
      for (let n = minLimit; n <= poolCap; n += 1) {
        limitOptions.push([String(n), String(n)]);
      }
      const selectedLimit =
        room.maxPlayersLimit !== null &&
        room.maxPlayersLimit >= minLimit &&
        room.maxPlayersLimit <= poolCap
          ? String(room.maxPlayersLimit)
          : '0';
      accessSec.appendChild(
        buildSelectRow(
          'lobby:maxPlayersLimit',
          t(UI.maxPlayersLabel, lang),
          limitOptions,
          selectedLimit,
          !canEdit,
          (val) => {
            const n = Number(val);
            cb.onSetRoomAccess({ maxPlayersLimit: n > 0 ? n : null });
          }
        )
      );
    }

    body.appendChild(accessSec);
  }

  // Section 1: Match rules
  const matchSec = document.createElement('div');
  matchSec.className = 'mb-settings-section';
  const matchTitle = document.createElement('div');
  matchTitle.className = 'mb-section-label';
  matchTitle.textContent = t(UI.matchRules, lang);
  matchSec.appendChild(matchTitle);

  if (pool.length > 1) {
    matchSec.appendChild(
      buildSelectRow(
        'match:rouletteMode',
        t(UI.rouletteMode, lang),
        [
          ['bag', t(UI.rouletteBag, lang)],
          ['noRepeat', t(UI.rouletteNoRepeat, lang)],
          ['pureRandom', t(UI.roulettePure, lang)]
        ],
        room.config.rouletteMode,
        !canEdit,
        (val) => cb.onUpdateConfig({ rouletteMode: val as RouletteMode })
      )
    );
  }

  matchSec.appendChild(
    buildSelectRow(
      'match:turnTimerSec',
      t(UI.turnTimer, lang),
      [
        ['0', t(UI.timerOff, lang)],
        ['20', `20 ${t(UI.secShort, lang)}`],
        ['30', `30 ${t(UI.secShort, lang)}`],
        ['60', `60 ${t(UI.secShort, lang)}`]
      ],
      String(room.config.turnTimerSec ?? 0),
      !canEdit,
      (val) => {
        const n = Number(val);
        cb.onUpdateConfig({ turnTimerSec: n > 0 ? n : null });
      }
    )
  );

  if (pool.length > 1) {
    matchSec.appendChild(
      buildSwitchRow('match:paceSync', t(UI.paceSync, lang), room.config.paceSync, !canEdit, (checked) => {
        playUiToggle(prefs.soundEnabled, checked);
        cb.onUpdateConfig({ paceSync: checked });
      })
    );
    matchSec.appendChild(
      buildSwitchRow(
        'match:earlyMajorityWin',
        t(UI.earlyWin, lang),
        room.config.earlyMajorityWin,
        !canEdit,
        (checked) => {
          playUiToggle(prefs.soundEnabled, checked);
          cb.onUpdateConfig({ earlyMajorityWin: checked });
        }
      )
    );
  }

  body.appendChild(matchSec);

  // Section 2: Compatible Chaos links (description shown ONLY when link switch is ON)
  const compatIx = pool.length >= 2 ? interactionRegistry.listCompatible(pool) : [];
  if (compatIx.length > 0 && !isStandalonePool) {
    const chaosSec = document.createElement('div');
    chaosSec.className = 'mb-settings-section mb-chaos-section';
    const chaosTitle = document.createElement('div');
    chaosTitle.className = 'mb-section-label mb-chaos-sec-label';
    chaosTitle.appendChild(createIcon('zap', 14));
    const cTxt = document.createElement('span');
    cTxt.textContent = t(UI.chaosSection, lang);
    chaosTitle.appendChild(cTxt);
    chaosSec.appendChild(chaosTitle);

    const ixList = document.createElement('div');
    ixList.className = 'mb-ix-list';
    ixList.dataset.ixList = 'true';

    for (const ix of compatIx) {
      const isOn =
        room.config.dependentMode && room.config.interactionIds.includes(ix.id);

      const ixBlock = document.createElement('div');
      ixBlock.className = `mb-setting-block mb-ix-row ${isOn ? 'is-on' : ''}`;
      ixBlock.dataset.ixRow = ix.id;

      const row = document.createElement('label');
      row.className = `mb-setting-row mb-switch-row ${!canEdit ? 'is-disabled' : ''}`;

      const labelWrap = document.createElement('span');
      labelWrap.className = 'mb-ix-label-wrap';

      const emblems = document.createElement('span');
      emblems.className = 'mb-ix-emblems';
      const srcId = ix.sourceGames.find((g) => pool.includes(g)) ?? ix.sourceGames[0];
      const tgtId =
        ix.targetGames.find((g) => g !== srcId && pool.includes(g)) ?? ix.targetGames[0];
      const srcPlugin = srcId ? getClientGamePlugin(srcId) : undefined;
      const tgtPlugin = tgtId ? getClientGamePlugin(tgtId) : undefined;
      if (srcPlugin) emblems.appendChild(srcPlugin.renderIcon(26));
      const arrow = document.createElement('span');
      arrow.className = 'mb-ix-arrow';
      arrow.appendChild(createIcon('arrowRight', 14));
      emblems.appendChild(arrow);
      if (tgtPlugin) emblems.appendChild(tgtPlugin.renderIcon(26));

      const txt = document.createElement('span');
      txt.className = 'mb-setting-label';
      txt.textContent = t(ix.name, lang);
      labelWrap.append(emblems, txt);

      const input = document.createElement('input');
      input.type = 'checkbox';
      input.className = 'mb-switch';
      input.dataset.settingId = `ix:${ix.id}`;
      input.checked = isOn;
      input.disabled = !canEdit;

      const desc = document.createElement('div');
      desc.className = 'mb-setting-desc mb-ix-desc';
      desc.dataset.ixDesc = ix.id;
      desc.textContent = t(ix.description, lang);
      desc.hidden = !isOn;

      input.addEventListener('change', () => {
        playUiToggle(prefs.soundEnabled, input.checked);
        desc.hidden = !input.checked;
        ixBlock.classList.toggle('is-on', input.checked);
        const curSet = new Set(
          room.config.dependentMode
            ? room.config.interactionIds.filter((id) => compatIx.some((m) => m.id === id))
            : []
        );
        if (input.checked) curSet.add(ix.id);
        else curSet.delete(ix.id);
        const nextIds = [...curSet];
        cb.onUpdateConfig({
          dependentMode: nextIds.length > 0,
          interactionIds: nextIds
        });
      });

      row.append(labelWrap, input);
      ixBlock.append(row, desc);
      ixList.appendChild(ixBlock);
    }
    chaosSec.appendChild(ixList);
    body.appendChild(chaosSec);
  }

  return body;
}

export function renderGameSettingsModal(
  room: RoomSnapshot,
  gameId: string,
  registry: GameRegistry,
  prefs: UserPrefs,
  canEdit: boolean,
  onUpdateConfig: (patch: Partial<MatchConfig>) => void,
  onClose: () => void
): SettingsModalEl {
  let currentRoom = room;
  let currentPrefs = prefs;
  let currentCanEdit = canEdit;
  const lang = prefs.lang;
  const mod = registry.require(gameId);
  const plugin = getClientGamePlugin(gameId);

  const backdrop = document.createElement('div') as SettingsModalEl;
  backdrop.className = 'mb-modal-backdrop';
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) onClose();
  });

  const modal = document.createElement('div');
  modal.className = 'mb-modal mb-game-settings-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', `${t(mod.name, lang)} — ${t(UI.settingsTitle, lang)}`);

  const head = document.createElement('div');
  head.className = 'mb-modal-head';
  const titleWrap = document.createElement('div');
  titleWrap.className = 'mb-game-modal-title-wrap';
  if (plugin) titleWrap.appendChild(plugin.renderIcon(34));
  const title = document.createElement('h2');
  title.className = 'mb-modal-title';
  title.textContent = t(mod.name, lang);
  titleWrap.appendChild(title);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'mb-circle-icon-btn';
  closeBtn.setAttribute('aria-label', t(UI.cancel, lang));
  closeBtn.appendChild(createIcon('close', 18));
  closeBtn.addEventListener('click', onClose);
  head.append(titleWrap, closeBtn);
  modal.appendChild(head);

  const body = document.createElement('div');
  body.className = 'mb-settings-body mb-game-settings-body';

  const resolved = registry.resolveSettings(gameId, room.config.gameSettings[gameId]);
  for (const def of mod.settingsSchema) {
    const settingId = `game:${gameId}:${def.key}`;
    if (def.type === 'select' && def.options) {
      const selectedOpt = def.options.find((o) => o.value === String(resolved[def.key]));
      const wrap = document.createElement('div');
      wrap.className = 'mb-setting-block';
      const desc = document.createElement('div');
      desc.className = 'mb-setting-desc';
      desc.dataset.settingDesc = settingId;
      desc.textContent = selectedOpt?.description ? t(selectedOpt.description, lang) : '';
      desc.hidden = !desc.textContent;

      wrap.appendChild(
        buildSelectRow(
          settingId,
          t(def.label, lang),
          def.options.map((o) => [o.value, t(o.label, lang)]),
          String(resolved[def.key]),
          !canEdit,
          (val) => {
            const latestResolved = registry.resolveSettings(
              gameId,
              currentRoom.config.gameSettings[gameId]
            );
            const opt = def.options!.find((o) => o.value === val);
            const nextDesc = opt?.description ? t(opt.description, currentPrefs.lang) : '';
            desc.textContent = nextDesc;
            desc.hidden = !nextDesc;
            onUpdateConfig({
              gameSettings: {
                ...currentRoom.config.gameSettings,
                [gameId]: { ...latestResolved, [def.key]: val }
              }
            });
          }
        )
      );
      wrap.appendChild(desc);
      body.appendChild(wrap);
    } else if (def.type === 'toggle') {
      const wrap = document.createElement('div');
      wrap.className = 'mb-setting-block';
      wrap.appendChild(
        buildSwitchRow(
          settingId,
          t(def.label, lang),
          Boolean(resolved[def.key]),
          !canEdit,
          (checked) => {
            const latestResolved = registry.resolveSettings(
              gameId,
              currentRoom.config.gameSettings[gameId]
            );
            onUpdateConfig({
              gameSettings: {
                ...currentRoom.config.gameSettings,
                [gameId]: { ...latestResolved, [def.key]: checked }
              }
            });
          }
        )
      );
      if (def.description) {
        const desc = document.createElement('div');
        desc.className = 'mb-setting-desc';
        desc.textContent = t(def.description, lang);
        wrap.appendChild(desc);
      }
      body.appendChild(wrap);
    }
  }
  modal.appendChild(body);

  const doneBtn = document.createElement('button');
  doneBtn.type = 'button';
  doneBtn.className = 'mb-btn mb-btn-primary mb-btn-full';
  doneBtn.textContent = t(UI.save, lang);
  doneBtn.addEventListener('click', onClose);
  modal.appendChild(doneBtn);

  backdrop.appendChild(modal);

  backdrop.__sync = (nextRoom: RoomSnapshot, nextPrefs: UserPrefs) => {
    currentRoom = nextRoom;
    currentPrefs = nextPrefs;
    const myP = nextRoom.players.find((p) => p.seat === nextRoom.yourSeat);
    currentCanEdit = nextRoom.mode === 'sandbox' || Boolean(myP?.isHost);
    const disabled = !currentCanEdit;
    const latest = registry.resolveSettings(gameId, nextRoom.config.gameSettings[gameId]);
    for (const def of mod.settingsSchema) {
      const settingId = `game:${gameId}:${def.key}`;
      if (def.type === 'select' && def.options) {
        const el = backdrop.querySelector<HTMLSelectElement>(`select[data-setting-id="${settingId}"]`);
        const val = String(latest[def.key]);
        if (el) {
          if (el.value !== val) el.value = val;
          if (el.disabled !== disabled) el.disabled = disabled;
        }
        const descEl = backdrop.querySelector<HTMLElement>(`[data-setting-desc="${settingId}"]`);
        if (descEl) {
          const opt = def.options.find((o) => o.value === val);
          const nextDesc = opt?.description ? t(opt.description, currentPrefs.lang) : '';
          if (descEl.textContent !== nextDesc) descEl.textContent = nextDesc;
          descEl.hidden = !nextDesc;
        }
      } else if (def.type === 'toggle') {
        const el = backdrop.querySelector<HTMLInputElement>(`input[data-setting-id="${settingId}"]`);
        const checked = Boolean(latest[def.key]);
        if (el) {
          if (el.checked !== checked) el.checked = checked;
          if (el.disabled !== disabled) el.disabled = disabled;
          el.closest('.mb-switch-row')?.classList.toggle('is-disabled', disabled);
        }
      }
    }
  };

  return backdrop;
}

export function renderLobbyView(
  room: RoomSnapshot,
  registry: GameRegistry,
  interactionRegistry: InteractionRegistry,
  prefs: UserPrefs,
  errorText: string | null,
  activePane: LobbyPaneIndex,
  focusGameId: string | null,
  cb: LobbyViewCallbacks
): LobbyRootEl {
  const isSandbox = room.mode === 'sandbox';
  const myPlayer = room.players.find((p) => p.seat === room.yourSeat);
  const canEdit = isSandbox || Boolean(myPlayer?.isHost);
  const lang = prefs.lang;
  let currentPane: LobbyPaneIndex = activePane;

  const root = document.createElement('div') as LobbyRootEl;
  root.className = 'mb-screen mb-lobby mb-lobby-3col';
  root.dataset.activePane = String(currentPane);

  // Top header (always visible above panes)
  const header = document.createElement('div');
  header.className = 'mb-lobby-header';

  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.className = 'mb-icon-pill';
  backBtn.setAttribute('aria-label', t(UI.leave, lang));
  backBtn.appendChild(createIcon('back', 20));
  backBtn.addEventListener('click', () => {
    playUiTap(prefs.soundEnabled);
    cb.onLeave();
  });

  const codePill = document.createElement('button');
  codePill.type = 'button';
  codePill.className = `mb-room-code-pill ${isSandbox ? 'is-sandbox' : ''}`;
  if (isSandbox) {
    codePill.appendChild(createIcon('sandbox', 18));
    const lbl = document.createElement('span');
    lbl.textContent = t(UI.sandboxBtn, lang);
    codePill.appendChild(lbl);
    codePill.disabled = true;
  } else {
    const codeSpan = document.createElement('span');
    codeSpan.className = 'mb-room-code-text';
    codeSpan.textContent = room.code;
    const iconSlot = document.createElement('span');
    iconSlot.className = 'mb-copy-slot';
    iconSlot.appendChild(createIcon('copy', 17));
    codePill.append(codeSpan, iconSlot);
    codePill.addEventListener('click', () => {
      const url = new URL(location.href);
      url.searchParams.set('room', room.code);
      navigator.clipboard?.writeText(url.toString()).catch(() => {});
      playUiSuccess(prefs.soundEnabled);
      codePill.classList.add('is-copied');
      codeSpan.textContent = t(UI.copied, lang);
      iconSlot.innerHTML = '';
      iconSlot.appendChild(createIcon('check', 17));
      setTimeout(() => {
        codePill.classList.remove('is-copied');
        codeSpan.textContent = room.code;
        iconSlot.innerHTML = '';
        iconSlot.appendChild(createIcon('copy', 17));
      }, 1500);
    });
  }

  const headerRight = document.createElement('div');
  headerRight.className = 'mb-lobby-header-right';
  const clientSettingsBtn = document.createElement('button');
  clientSettingsBtn.type = 'button';
  clientSettingsBtn.className = 'mb-icon-pill mb-client-settings-btn';
  clientSettingsBtn.setAttribute('aria-label', t(UI.clientSettingsAria, lang));
  clientSettingsBtn.appendChild(createIcon('gear', 19));
  clientSettingsBtn.addEventListener('click', () => {
    playUiTap(prefs.soundEnabled);
    cb.onOpenClientSettings();
  });
  headerRight.appendChild(clientSettingsBtn);
  if (isSandbox) {
    header.append(backBtn, codePill, headerRight);
  } else {
    const codeGroup = document.createElement('div');
    codeGroup.className = 'mb-lobby-code-group';
    const visBtn = document.createElement('button');
    visBtn.type = 'button';
    visBtn.className = `mb-visibility-pill ${room.isPublic ? 'is-public' : ''}`;
    visBtn.disabled = !canEdit;
    visBtn.setAttribute(
      'aria-label',
      t(room.isPublic ? UI.publicBadge : UI.privateBadge, lang)
    );
    visBtn.setAttribute('aria-pressed', String(room.isPublic));
    visBtn.appendChild(createIcon(room.isPublic ? 'globe' : 'lock', 15));
    const visLbl = document.createElement('span');
    visLbl.textContent = t(room.isPublic ? UI.publicBadge : UI.privateBadge, lang);
    visBtn.appendChild(visLbl);
    if (canEdit) {
      visBtn.addEventListener('click', () => {
        playUiToggle(prefs.soundEnabled, !room.isPublic);
        cb.onSetRoomAccess({ isPublic: !room.isPublic });
      });
    }
    codeGroup.append(codePill, visBtn);
    header.append(backBtn, codeGroup, headerRight);
  }
  root.appendChild(header);

  // Horizontal swipe track on mobile / 3-column grid on desktop (>= 1180px)
  const viewport = document.createElement('div');
  viewport.className = 'mb-lobby-viewport';

  const track = document.createElement('div');
  track.className = 'mb-lobby-track';

  const applyPane = (pane: LobbyPaneIndex, notify = true) => {
    currentPane = pane;
    root.dataset.activePane = String(pane);
    track.style.setProperty('--lobby-pane', String(pane));
    if (notify) cb.onPaneChange(pane);
  };
  applyPane(currentPane, false);

  // --- PANE 0 (LEFT): Expanded Rules for all selected games ---
  const rulesPane = document.createElement('aside');
  rulesPane.className = 'mb-card mb-lobby-pane mb-lobby-pane-rules';
  rulesPane.setAttribute('aria-label', t(UI.rulesTitle, lang));

  const rulesHead = document.createElement('div');
  rulesHead.className = 'mb-pane-head';
  const rulesTitleWrap = document.createElement('div');
  rulesTitleWrap.className = 'mb-rules-title-wrap';
  rulesTitleWrap.appendChild(createIcon('book', 18));
  const rulesTitle = document.createElement('h2');
  rulesTitle.className = 'mb-pane-title';
  rulesTitle.textContent = t(UI.rulesTitle, lang);
  rulesTitleWrap.appendChild(rulesTitle);
  const rulesToGames = buildSwipeHintBtn('right', t(UI.swipeGamesHint, lang), () => {
    playUiTap(prefs.soundEnabled);
    applyPane(1);
  });
  rulesToGames.classList.add('mb-mobile-only-hint');
  rulesHead.append(rulesTitleWrap, rulesToGames);
  rulesPane.appendChild(rulesHead);

  const rulesBody = renderRulesContent({
    room,
    registry,
    interactionRegistry,
    prefs,
    mode: 'lobby',
    focusGameId
  });
  rulesPane.appendChild(rulesBody);

  // --- PANE 1 (CENTER): Players + Game Pool ---
  const centerPane = document.createElement('section');
  centerPane.className = 'mb-card mb-lobby-pane mb-lobby-pane-center mb-lobby-main';

  const swipeHintsRow = document.createElement('div');
  swipeHintsRow.className = 'mb-center-swipe-hints mb-mobile-only-hint';
  swipeHintsRow.append(
    buildSwipeHintBtn('left', t(UI.swipeRulesHint, lang), () => {
      playUiTap(prefs.soundEnabled);
      applyPane(0);
    }),
    buildSwipeHintBtn('right', t(UI.swipeSettingsHint, lang), () => {
      playUiTap(prefs.soundEnabled);
      applyPane(2);
    })
  );
  centerPane.appendChild(swipeHintsRow);

  // Sandbox party-size stepper (2–6 players)
  if (isSandbox && cb.onSetSandboxPlayers) {
    const stepperRow = document.createElement('div');
    stepperRow.className = 'mb-players-stepper-row';

    const stLabel = document.createElement('span');
    stLabel.className = 'mb-pool-head-label';
    stLabel.appendChild(createIcon('users', 16));
    const stTxt = document.createElement('span');
    stTxt.textContent = t(UI.playersLabel, lang);
    stLabel.appendChild(stTxt);

    const stepper = document.createElement('div');
    stepper.className = 'mb-stepper';

    const minusBtn = document.createElement('button');
    minusBtn.type = 'button';
    minusBtn.className = 'mb-stepper-btn';
    minusBtn.disabled = room.players.length <= 2;
    minusBtn.setAttribute('aria-label', t(UI.sandboxMinusAria, lang));
    minusBtn.appendChild(createIcon('minus', 16));
    minusBtn.addEventListener('click', () => {
      if (room.players.length <= 2) return;
      playUiToggle(prefs.soundEnabled, false);
      cb.onSetSandboxPlayers?.(room.players.length - 1);
    });

    const countVal = document.createElement('span');
    countVal.className = 'mb-stepper-val';
    countVal.textContent = String(room.players.length);

    const plusBtn = document.createElement('button');
    plusBtn.type = 'button';
    plusBtn.className = 'mb-stepper-btn';
    plusBtn.disabled = room.players.length >= 6;
    plusBtn.setAttribute('aria-label', t(UI.sandboxPlusAria, lang));
    plusBtn.appendChild(createIcon('plus', 16));
    plusBtn.addEventListener('click', () => {
      if (room.players.length >= 6) return;
      playUiToggle(prefs.soundEnabled, true);
      cb.onSetSandboxPlayers?.(room.players.length + 1);
    });

    stepper.append(minusBtn, countVal, plusBtn);
    stepperRow.append(stLabel, stepper);
    centerPane.appendChild(stepperRow);
  }

  // Players strip (2–6 seats)
  const targetSlots = isSandbox ? room.players.length : Math.max(2, room.players.length);
  const playersRow = document.createElement('div');
  playersRow.className = `mb-players-strip ${targetSlots > 2 ? 'is-multi' : ''}`;
  playersRow.dataset.playerCount = String(targetSlots);
  for (let seat = 0; seat < targetSlots; seat += 1) {
    const player = room.players.find((p) => p.seat === seat);
    if (player) {
      const tile = document.createElement('div');
      tile.className = `mb-player-tile seat-${seat} ${player.seat === room.yourSeat ? 'is-me' : ''}`;
      const avatarIdx = getSeatAvatar(seat, room.yourSeat, prefs.avatarId, isSandbox);
      tile.appendChild(createAvatar(avatarIdx, targetSlots > 2 ? 34 : 42));

      const meta = document.createElement('div');
      meta.className = 'mb-player-meta';
      const nameRow = document.createElement('div');
      nameRow.className = 'mb-player-name-row';
      const name = document.createElement('span');
      name.className = 'mb-player-name';
      name.textContent = formatPlayerName(player, seat, lang, isSandbox);
      nameRow.appendChild(name);
      if (player.isHost) {
        nameRow.appendChild(createIcon('crown', 15, 'mb-crown-icon'));
      }
      meta.appendChild(nameRow);
      tile.appendChild(meta);

      const dot = document.createElement('span');
      dot.className = `mb-status-dot ${player.connected ? (player.ready ? 'ready' : '') : 'offline'}`;
      dot.setAttribute(
        'aria-label',
        player.connected ? (player.ready ? t(UI.ready, lang) : '') : t(UI.disconnected, lang)
      );
      tile.appendChild(dot);
      playersRow.appendChild(tile);
    } else {
      const waitBtn = document.createElement('button');
      waitBtn.type = 'button';
      waitBtn.className = 'mb-player-tile is-empty';
      waitBtn.appendChild(createIcon('copy', 18));
      const txt = document.createElement('span');
      txt.textContent = t(UI.waitingOpponent, lang);
      waitBtn.appendChild(txt);
      waitBtn.addEventListener('click', () => codePill.click());
      playersRow.appendChild(waitBtn);
    }
  }
  centerPane.appendChild(playersRow);

  // Pool header + unlabeled select-all checkbox in corner + base surface pill
  const poolHead = document.createElement('div');
  poolHead.className = 'mb-pool-head';

  const poolLeft = document.createElement('div');
  poolLeft.className = 'mb-pool-head-left';
  const poolLabel = document.createElement('span');
  poolLabel.className = 'mb-pool-head-label';
  poolLabel.textContent = t(UI.gamePool, lang);
  poolLeft.appendChild(poolLabel);

  const headRight = document.createElement('div');
  headRight.className = 'mb-pool-head-right';

  if (room.config.pool.length > 0) {
    const surfaceRes = resolveBaseSurface(room.config.pool, registry);
    const surfacePill = document.createElement('span');
    surfacePill.className = 'mb-surface-badge';
    surfacePill.textContent = surfaceRes.ok
      ? surfaceRes.surface.kind === 'cardTable'
        ? t(UI.cardTableShort, lang)
        : surfaceRes.surface.kind === 'grid'
          ? `${t(UI.baseSurfaceShort, lang)}: ${surfaceRes.surface.rows}×${surfaceRes.surface.cols}`
          : t(formatBaseSurfaceLabel(surfaceRes.surface), lang)
      : t(surfaceRes.reason, lang);
    headRight.appendChild(surfacePill);
  }

  // Unlabeled corner select-all checkbox (compatible games available in this mode)
  const selectableAll = computeAllSelectablePool(registry, Math.max(2, room.players.length)).filter(
    (id) => isSandbox || OFFICIAL_GAME_IDS.has(id) || Boolean(room.serverGameIds?.includes(id))
  );
  const allSelected =
    selectableAll.length > 0 && selectableAll.every((id) => room.config.pool.includes(id));
  const someSelected = room.config.pool.length > 0 && !allSelected;

  const chkWrap = document.createElement('label');
  chkWrap.className = `mb-select-all-wrap ${!canEdit ? 'is-disabled' : ''}`;
  const selectAllChk = document.createElement('input');
  selectAllChk.type = 'checkbox';
  selectAllChk.className = 'mb-select-all-chk';
  selectAllChk.checked = allSelected;
  selectAllChk.indeterminate = someSelected;
  selectAllChk.disabled = !canEdit;
  selectAllChk.setAttribute('aria-label', t(UI.selectAllGamesAria, lang));
  selectAllChk.addEventListener('change', () => {
    if (!canEdit) return;
    if (allSelected) {
      playUiToggle(prefs.soundEnabled, false);
      cb.onUpdateConfig({ pool: [], dependentMode: false, interactionIds: [] });
    } else {
      playUiToggle(prefs.soundEnabled, true);
      cb.onUpdateConfig({ pool: selectableAll });
    }
  });
  chkWrap.appendChild(selectAllChk);
  if (cb.onSharePack && room.config.pool.length > 0) {
    const shareBtn = document.createElement('button');
    shareBtn.type = 'button';
    shareBtn.className = 'mb-pool-mini-btn';
    shareBtn.setAttribute('aria-label', t(UI.sharePackBtn, lang));
    shareBtn.appendChild(createIcon('share', 15));
    shareBtn.addEventListener('click', () => {
      playUiTap(prefs.soundEnabled);
      cb.onSharePack?.();
    });
    headRight.appendChild(shareBtn);
  }
  if (cb.onOpenCatalog) {
    const catBtn = document.createElement('button');
    catBtn.type = 'button';
    catBtn.className = 'mb-pool-mini-btn';
    catBtn.setAttribute('aria-label', t(UI.catalogBtn, lang));
    catBtn.appendChild(createIcon('store', 15));
    catBtn.addEventListener('click', () => {
      playUiTap(prefs.soundEnabled);
      cb.onOpenCatalog?.();
    });
    headRight.appendChild(catBtn);
  }

  headRight.appendChild(chkWrap);

  poolHead.append(poolLeft, headRight);
  centerPane.appendChild(poolHead);

  // Game Pool tiles (official first, optional community section below)
  const allMods = registry.list();
  const officialMods = allMods.filter((m) => OFFICIAL_GAME_IDS.has(m.id));
  const communityMods = allMods.filter((m) => !OFFICIAL_GAME_IDS.has(m.id));
  const poolGrid = document.createElement('div');
  poolGrid.className = `mb-pool-grid ${officialMods.length >= 7 ? 'is-wide' : ''}`;

  const appendGameTile = (grid: HTMLElement, mod: (typeof allMods)[number], isCommunity: boolean) => {
    const selected = room.config.pool.includes(mod.id);
    const onlineSupported = isSandbox || Boolean(room.serverGameIds?.includes(mod.id));
    const sandboxBlocked = isCommunity && !onlineSupported;
    const compat = selected
      ? { compatible: true, conflictsWith: [] as string[], reason: undefined }
      : checkGamePoolCompatibility(room.config.pool, mod.id, registry, Math.max(2, room.players.length));
    const isConflicting = (!selected && !compat.compatible) || sandboxBlocked;
    const plugin = getClientGamePlugin(mod.id);

    const tileWrap = document.createElement('div');
    tileWrap.className = `mb-pool-tile ${selected ? 'selected' : ''} ${isConflicting ? 'conflicting' : ''}`;
    tileWrap.style.setProperty('--tile-color', mod.accentColor);

    const mainHit = document.createElement('button');
    mainHit.type = 'button';
    mainHit.className = 'mb-pool-hit';
    mainHit.disabled = !canEdit || isConflicting;

    const iconWrap = document.createElement('span');
    iconWrap.className = 'mb-pool-icon';
    if (plugin) {
      iconWrap.appendChild(plugin.renderIcon(58));
    }

    const name = document.createElement('span');
    name.className = 'mb-pool-name';
    name.textContent = t(mod.name, lang);
    mainHit.append(iconWrap, name);

    if (sandboxBlocked) {
      const tag = document.createElement('span');
      tag.className = 'mb-pool-conflict';
      tag.textContent = t(UI.sandboxOnlyTag, lang);
      mainHit.appendChild(tag);
    } else if (isConflicting) {
      const conflict = document.createElement('span');
      conflict.className = 'mb-pool-conflict';
      if (compat.conflictsWith.length > 0) {
        conflict.textContent = `${t(UI.incompatiblePool, lang)}: ${compat.conflictsWith
          .map((id) => {
            const c = registry.get(id);
            return c ? t(c.name, lang) : id;
          })
          .join(', ')}`;
      } else if (compat.reason) {
        conflict.textContent = t(compat.reason, lang);
      } else {
        conflict.textContent = `${t(UI.maxPlayersTag, lang)} ${mod.maxPlayers}`;
      }
      mainHit.appendChild(conflict);
    }

    mainHit.addEventListener('click', () => {
      if (!canEdit || isConflicting) return;
      const cur = new Set(room.config.pool);
      if (cur.has(mod.id)) {
        cur.delete(mod.id);
        playUiToggle(prefs.soundEnabled, false);
      } else {
        cur.add(mod.id);
        playUiToggle(prefs.soundEnabled, true);
      }
      cb.onUpdateConfig({ pool: [...cur] });
    });
    tileWrap.appendChild(mainHit);

    if (selected) {
      const check = document.createElement('span');
      check.className = 'mb-tile-check';
      check.appendChild(createIcon('check', 13));
      tileWrap.appendChild(check);

      if (mod.settingsSchema.length > 0) {
        const subGear = document.createElement('button');
        subGear.type = 'button';
        subGear.className = 'mb-tile-gear';
        subGear.setAttribute('aria-label', `${t(mod.name, lang)} — ${t(UI.settingsTitle, lang)}`);
        subGear.appendChild(createIcon('gear', 15));
        subGear.addEventListener('click', (e) => {
          e.stopPropagation();
          playUiTap(prefs.soundEnabled);
          cb.onOpenGameSettings(mod.id);
        });
        tileWrap.appendChild(subGear);
      }
    }

    grid.appendChild(tileWrap);
  };

  for (const mod of officialMods) {
    appendGameTile(poolGrid, mod, false);
  }
  centerPane.appendChild(poolGrid);

  if (communityMods.length > 0) {
    const commHead = document.createElement('div');
    commHead.className = 'mb-pool-subhead';
    commHead.textContent = t(UI.communityGamesSection, lang);
    const commGrid = document.createElement('div');
    commGrid.className = 'mb-pool-grid';
    for (const mod of communityMods) {
      appendGameTile(commGrid, mod, true);
    }
    centerPane.append(commHead, commGrid);
  }

  if (room.config.pool.length === 0) {
    const emptyHint = document.createElement('div');
    emptyHint.className = 'mb-pool-empty-hint';
    emptyHint.textContent = t(UI.lobbySelectGamesHint, lang);
    centerPane.appendChild(emptyHint);
  }

  if (errorText) {
    const err = document.createElement('div');
    err.className = 'mb-error-note';
    err.appendChild(createIcon('alert', 16));
    const txt = document.createElement('span');
    txt.textContent = errorText;
    err.appendChild(txt);
    centerPane.appendChild(err);
  }

  // --- PANE 2 (RIGHT): Match Settings & Chaos ONLY ---
  const settingsPane = document.createElement('aside');
  settingsPane.className = 'mb-card mb-lobby-pane mb-lobby-pane-settings';
  settingsPane.setAttribute('aria-label', t(UI.matchSettingsTitle, lang));

  const settingsHead = document.createElement('div');
  settingsHead.className = 'mb-pane-head';
  const settingsToGames = buildSwipeHintBtn('left', t(UI.swipeGamesHint, lang), () => {
    playUiTap(prefs.soundEnabled);
    applyPane(1);
  });
  settingsToGames.classList.add('mb-mobile-only-hint');
  const settingsTitleWrap = document.createElement('div');
  settingsTitleWrap.className = 'mb-rules-title-wrap';
  settingsTitleWrap.appendChild(createIcon('gear', 18));
  const settingsTitle = document.createElement('h2');
  settingsTitle.className = 'mb-pane-title';
  settingsTitle.textContent = t(UI.matchSettingsTitle, lang);
  settingsTitleWrap.appendChild(settingsTitle);
  settingsHead.append(settingsToGames, settingsTitleWrap);
  settingsPane.appendChild(settingsHead);

  const settingsBody = renderLobbySettingsBody(
    room,
    registry,
    interactionRegistry,
    prefs,
    canEdit,
    cb
  );
  settingsPane.appendChild(settingsBody);

  track.append(rulesPane, centerPane, settingsPane);
  viewport.appendChild(track);
  root.appendChild(viewport);

  // Horizontal swipe gesture handling on mobile (< 1180px)
  let touchStartX: number | null = null;
  let touchStartY: number | null = null;
  let touchBlocked = false;
  viewport.addEventListener(
    'touchstart',
    (e) => {
      if (window.innerWidth >= 1180 || e.touches.length !== 1) return;
      const target = e.target as HTMLElement | null;
      touchBlocked = Boolean(
        target?.closest('input[type="range"], select, input[type="checkbox"], button.mb-stepper-btn')
      );
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
    },
    { passive: true }
  );
  viewport.addEventListener(
    'touchend',
    (e) => {
      if (touchBlocked || touchStartX === null || touchStartY === null || e.changedTouches.length !== 1) {
        touchStartX = null;
        touchStartY = null;
        return;
      }
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      touchStartX = null;
      touchStartY = null;
      if (window.innerWidth >= 1180) return;
      if (Math.abs(dx) > Math.abs(dy) * 1.4 && Math.abs(dx) > 42) {
        if (dx > 0 && currentPane > 0) {
          applyPane((currentPane - 1) as LobbyPaneIndex);
        } else if (dx < 0 && currentPane < 2) {
          applyPane((currentPane + 1) as LobbyPaneIndex);
        }
      }
    },
    { passive: true }
  );

  // Pinned bottom Start / Ready CTA bar across ALL panes with ready/total counter
  const ctaBar = document.createElement('div');
  ctaBar.className = 'mb-lobby-cta-bar';
  const totalPlayers = room.players.length;
  const readyCount = room.players.filter((p) => p.ready).length;
  const countLabel = `${readyCount}/${totalPlayers}`;

  if (canEdit) {
    const startBtn = document.createElement('button');
    startBtn.type = 'button';
    startBtn.className = 'mb-btn mb-btn-primary mb-btn-lg mb-btn-full mb-lobby-cta-btn';
    startBtn.appendChild(createIcon('play', 19));
    const lbl = document.createElement('span');
    lbl.textContent = `${t(UI.startMatch, lang)} (${countLabel})`;
    startBtn.appendChild(lbl);
    startBtn.disabled =
      room.config.pool.length === 0 || (!isSandbox && room.players.length < 2);
    if (!startBtn.disabled) startBtn.classList.add('is-ready-pulse');
    startBtn.addEventListener('click', () => {
      playUiPop(prefs.soundEnabled);
      cb.onStartMatch();
    });
    ctaBar.appendChild(startBtn);
  } else if (myPlayer) {
    const readyBtn = document.createElement('button');
    readyBtn.type = 'button';
    readyBtn.className = `mb-btn mb-btn-lg mb-btn-full mb-lobby-cta-btn ${myPlayer.ready ? 'mb-btn-soft' : 'mb-btn-primary'}`;
    readyBtn.appendChild(createIcon('check', 19));
    const lbl = document.createElement('span');
    lbl.textContent = `${t(UI.ready, lang)} (${countLabel})`;
    readyBtn.appendChild(lbl);
    readyBtn.addEventListener('click', () => {
      playUiToggle(prefs.soundEnabled, !myPlayer.ready);
      cb.onToggleReady(!myPlayer.ready);
    });
    ctaBar.appendChild(readyBtn);
  }
  root.appendChild(ctaBar);

  root.__setPane = (pane: LobbyPaneIndex) => applyPane(pane, false);

  return root;
}
