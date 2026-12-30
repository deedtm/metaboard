import type { Card, DurakPublicState, Suit } from '@metaboard/core';
import type { ClientGameContext, ClientGamePlugin } from './types.js';
import { UI, formatPlayerName, replacePlayerTokens, t } from '../i18n.js';
import { createIcon } from '../ui/icons.js';
import { attachPointerDrag, shouldSuppressPostDragClick } from '../ui/drag.js';
import { playUiError } from '../feedback/sound.js';

const RED_SUITS = new Set<Suit>(['H', 'D']);

let selectedDefenseCardId: string | null = null;
let selectedPlayCardIds: string[] = [];
let rejectedCardIds = new Set<string>();
let rejectMessage: string | null = null;
let rejectTimer: ReturnType<typeof setTimeout> | null = null;
let prevTableAttackIds = new Set<string>();
let prevTableDefenseIds = new Set<string>();
let prevTrackedSeq = -1;
let newlyPlayedAttacks = new Set<string>();
let newlyPlayedDefenses = new Set<string>();

function createDurakEmblem(size = 28): HTMLElement {
  const wrap = document.createElement('span');
  wrap.className = 'mb-game-emblem';
  wrap.style.width = `${size}px`;
  wrap.style.height = `${size}px`;
  wrap.innerHTML = `<svg viewBox="0 0 40 40" width="${size}" height="${size}" aria-hidden="true">
    <rect x="7" y="8" width="16" height="23" rx="4" transform="rotate(-12 15 19)" fill="#cceee9" stroke="#fff" stroke-width="1.8"/>
    <rect x="16" y="8" width="17" height="24" rx="4" transform="rotate(8 24 20)" fill="#fffdf8" stroke="#df5f43" stroke-width="2"/>
    <path d="M24.5 14.5l4.2 5.2-4.2 5.2-4.2-5.2z" transform="rotate(8 24 20)" fill="#df5f43"/>
  </svg>`;
  return wrap;
}

function suitSvg(suit: Suit, size = 16): string {
  if (suit === 'H') {
    return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path d="M12 20.5S4 15.2 4 9.5a4.5 4.5 0 0 1 8-2.8 4.5 4.5 0 0 1 8 2.8c0 5.7-8 11-8 11z" fill="currentColor"/></svg>`;
  }
  if (suit === 'D') {
    return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path d="M12 3l7.5 9L12 21 4.5 12 12 3z" fill="currentColor"/></svg>`;
  }
  if (suit === 'C') {
    return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><circle cx="12" cy="8" r="4" fill="currentColor"/><circle cx="8" cy="13.5" r="3.8" fill="currentColor"/><circle cx="16" cy="13.5" r="3.8" fill="currentColor"/><path d="M10.5 14h3l1.2 6.5h-5.4L10.5 14z" fill="currentColor"/></svg>`;
  }
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path d="M12 3c-3 4-7.5 6.8-7.5 11A4.5 4.5 0 0 0 12 16.8 4.5 4.5 0 0 0 19.5 14C19.5 9.8 15 7 12 3z" fill="currentColor"/><path d="M10.5 15.5h3l1.2 5.5h-5.4l1.2-5.5z" fill="currentColor"/></svg>`;
}

function rankLabel(rank: number): string {
  if (rank === 11) return 'J';
  if (rank === 12) return 'Q';
  if (rank === 13) return 'K';
  if (rank === 14) return 'A';
  return String(rank);
}

function canCardBeat(attack: Card, defense: Card, trumpSuit: Suit): boolean {
  if (defense.suit === attack.suit) return defense.rank > attack.rank;
  return defense.suit === trumpSuit && attack.suit !== trumpSuit;
}

function clearReject(): void {
  if (rejectTimer) {
    clearTimeout(rejectTimer);
    rejectTimer = null;
  }
  rejectedCardIds = new Set();
  rejectMessage = null;
}

function triggerRejectMany(cardIds: string[], msg: string, ctx: ClientGameContext): void {
  clearReject();
  rejectedCardIds = new Set(cardIds);
  rejectMessage = msg;
  playUiError(ctx.soundEnabled);
  rejectTimer = setTimeout(() => {
    clearReject();
    ctx.rerender();
  }, 1350);
  ctx.rerender();
}

function triggerReject(cardId: string, msg: string, ctx: ClientGameContext): void {
  triggerRejectMany([cardId], msg, ctx);
}

function trySubmitPlayCards(
  cardIds: string[],
  state: DurakPublicState,
  tableRanks: Set<number>,
  ctx: ClientGameContext
): void {
  const uniqueIds = [...new Set(cardIds)];
  if (uniqueIds.length === 0) return;
  const cards = uniqueIds
    .map((id) => state.myHand.find((c) => c.id === id))
    .filter((c): c is Card => Boolean(c));
  if (cards.length !== uniqueIds.length) return;

  const defCount = state.handCounts[state.defenderSeat] ?? 0;
  if (state.phase === 'attack') {
    const firstRank = cards[0].rank;
    if (!cards.every((c) => c.rank === firstRank)) {
      triggerRejectMany(uniqueIds, t(UI.cardSameRankRequired, ctx.lang), ctx);
      return;
    }
    if (cards.length > Math.min(state.maxThrowIns, defCount)) {
      triggerRejectMany(uniqueIds, t(UI.cardCannotThrowMore, ctx.lang), ctx);
      return;
    }
    selectedPlayCardIds = [];
    clearReject();
    ctx.sendAction({ type: 'attack', cardIds: uniqueIds });
    return;
  }

  if (state.phase === 'throwIn') {
    const remainingSlots = Math.min(state.maxThrowIns - state.table.length, defCount);
    if (remainingSlots <= 0 || cards.length > remainingSlots) {
      triggerRejectMany(uniqueIds, t(UI.cardCannotThrowMore, ctx.lang), ctx);
      return;
    }
    const badIds = cards.filter((c) => !tableRanks.has(c.rank)).map((c) => c.id);
    if (badIds.length > 0) {
      triggerRejectMany(badIds, t(UI.cardWrongRank, ctx.lang), ctx);
      return;
    }
    selectedPlayCardIds = [];
    clearReject();
    ctx.sendAction({ type: 'throw', cardIds: uniqueIds });
  }
}

function syncTableAnimations(state: DurakPublicState, seq: number): void {
  if (seq === prevTrackedSeq) return;
  const atk = new Set<string>();
  const def = new Set<string>();
  newlyPlayedAttacks = new Set();
  newlyPlayedDefenses = new Set();
  for (const pair of state.table) {
    atk.add(pair.attack.id);
    if (prevTrackedSeq >= 0 && !prevTableAttackIds.has(pair.attack.id)) {
      newlyPlayedAttacks.add(pair.attack.id);
    }
    if (pair.defense) {
      def.add(pair.defense.id);
      if (prevTrackedSeq >= 0 && !prevTableDefenseIds.has(pair.defense.id)) {
        newlyPlayedDefenses.add(pair.defense.id);
      }
    }
  }
  prevTableAttackIds = atk;
  prevTableDefenseIds = def;
  prevTrackedSeq = seq;
  if (newlyPlayedAttacks.size > 0 || newlyPlayedDefenses.size > 0) {
    queueMicrotask(() => {
      if (prevTrackedSeq === seq) {
        newlyPlayedAttacks = new Set();
        newlyPlayedDefenses = new Set();
      }
    });
  }
}

function renderCard(
  card: Card,
  isTrump: boolean,
  options: {
    clickable: boolean;
    selected?: boolean;
    rejected?: boolean;
    onTable?: boolean;
    animClass?: string;
  }
): HTMLElement {
  const el = document.createElement('button');
  el.type = 'button';
  el.dataset.cardId = card.id;
  el.className = `dk-card ${RED_SUITS.has(card.suit) ? 'dk-red' : 'dk-black'}`;
  if (isTrump) el.classList.add('dk-trump');
  if (options.clickable) el.classList.add('dk-clickable');
  if (options.selected) el.classList.add('dk-selected');
  if (options.rejected) el.classList.add('dk-card-reject');
  if (options.onTable) el.classList.add('dk-on-table');
  if (options.animClass) el.classList.add(options.animClass);
  el.disabled = !options.clickable;

  const corner = document.createElement('span');
  corner.className = 'dk-corner';
  corner.innerHTML = `<span class="dk-rank">${rankLabel(card.rank)}</span><span class="dk-corner-suit">${suitSvg(card.suit, 11)}</span>`;

  const center = document.createElement('span');
  center.className = 'dk-suit';
  center.innerHTML = suitSvg(card.suit, 22);

  el.append(corner, center);
  return el;
}

export const durakUiPlugin: ClientGamePlugin = {
  id: 'durak',
  watermarkSvg:
    '<rect x="3" y="5" width="10" height="14" rx="2" transform="rotate(-10 8 12)" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="10" y="4" width="10" height="14" rx="2" transform="rotate(9 15 11)" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M15 8.5l2 2.7-2 2.7-2-2.7z" transform="rotate(9 15 11)" stroke="none"/>',

  renderIcon(size = 28): HTMLElement {
    return createDurakEmblem(size);
  },

  resetUiState(): void {
    selectedDefenseCardId = null;
    selectedPlayCardIds = [];
    clearReject();
    prevTableAttackIds = new Set();
    prevTableDefenseIds = new Set();
    newlyPlayedAttacks = new Set();
    newlyPlayedDefenses = new Set();
    prevTrackedSeq = -1;
  },

  renderOverlay(ctx: ClientGameContext): HTMLElement {
    const state = ctx.slot.publicState as DurakPublicState;

    const overlay = document.createElement('div');
    // Respect viewMode: 'recency' = zero dimming over background board; 'phantom' = soft gentle veil
    overlay.className = `dk-overlay dk-mode-${ctx.viewMode}`;

    // Consume table animations immediately (no curtain in online or sandbox!)
    syncTableAnimations(state, ctx.slot.lastTouchedSeq);
    if (selectedDefenseCardId && (state.phase !== 'defend' || !ctx.isMyTurn || state.outcome)) {
      selectedDefenseCardId = null;
    }
    if (!ctx.isMyTurn || state.phase === 'defend' || state.outcome) {
      selectedPlayCardIds = [];
    } else if (selectedPlayCardIds.length > 0) {
      const handSet = new Set(state.myHand.map((c) => c.id));
      selectedPlayCardIds = selectedPlayCardIds.filter((id) => handSet.has(id));
    }

    const playerCount = state.handCounts.length;
    const isMulti = playerCount > 2;
    const oppSeat = typeof ctx.yourSeat === 'number' ? (ctx.yourSeat === 0 ? 1 : 0) : 1;

    const topBar = document.createElement('div');
    topBar.className = 'dk-top';

    const oppBox = document.createElement('div');
    oppBox.className = `dk-opp-hand ${isMulti ? 'is-multi' : ''}`;
    if (isMulti) {
      for (let s = 0; s < playerCount; s += 1) {
        if (s === ctx.yourSeat) continue;
        const isDef = s === state.defenderSeat;
        const chip = document.createElement('span');
        chip.className = `dk-opp-chip seat-${s} ${isDef ? 'is-defender' : ''} ${s === ctx.slot.expectedSeat ? 'is-turn' : ''}`;
        const dot = document.createElement('span');
        dot.className = `dk-opp-dot seat-${s}`;
        const nm = document.createElement('span');
        nm.className = 'dk-opp-name';
        nm.textContent = formatPlayerName(ctx.players?.[s], s, ctx.lang, ctx.isSandbox);
        const cnt = document.createElement('span');
        cnt.className = 'dk-opp-cnt';
        cnt.textContent = String(state.handCounts[s] ?? 0);
        if (isDef) {
          chip.append(createIcon('shield', 11, 'dk-def-shield'), dot, nm, cnt);
        } else {
          chip.append(dot, nm, cnt);
        }
        oppBox.appendChild(chip);
      }
    } else if (ctx.yourSeat === 'spectator' && !state.outcome) {
      const bothBadge = document.createElement('span');
      bothBadge.className = 'dk-count-pill dk-spec-counts';
      bothBadge.textContent = `${state.handCounts[0] ?? 0} : ${state.handCounts[1] ?? 0}`;
      oppBox.appendChild(bothBadge);
    } else {
      const revealedOppHand =
        state.outcome && state.revealedHands ? state.revealedHands[oppSeat] : null;
      if (revealedOppHand && revealedOppHand.length > 0) {
        for (const card of revealedOppHand.slice(0, 6)) {
          const rev = renderCard(card, card.suit === state.trumpSuit, {
            clickable: false,
            onTable: true
          });
          rev.classList.add('dk-opp-revealed-card');
          oppBox.appendChild(rev);
        }
      } else {
        const oppCount = state.handCounts[oppSeat] ?? 0;
        const shownBacks = Math.min(oppCount, 7);
        for (let i = 0; i < shownBacks; i += 1) {
          const back = document.createElement('div');
          back.className = 'dk-card-back';
          oppBox.appendChild(back);
        }
        const oppBadge = document.createElement('span');
        oppBadge.className = 'dk-count-pill';
        oppBadge.textContent = `${oppCount}`;
        oppBox.appendChild(oppBadge);
      }
    }

    const deckBox = document.createElement('div');
    deckBox.className = 'dk-deck';

    const trumpBadge = document.createElement('span');
    trumpBadge.className = `dk-trump-badge ${RED_SUITS.has(state.trumpSuit) ? 'dk-red' : 'dk-black'}`;
    trumpBadge.innerHTML = `<span class="dk-trump-rank">${state.trumpCard ? rankLabel(state.trumpCard.rank) : ''}</span>${suitSvg(state.trumpSuit, 14)}`;

    if (state.deckCount > 0) {
      const stack = document.createElement('div');
      stack.className = 'dk-deck-stack';
      const stackBack = document.createElement('div');
      stackBack.className = 'dk-card-back dk-deck-top';
      stackBack.textContent = String(state.deckCount);
      stack.append(trumpBadge, stackBack);
      deckBox.appendChild(stack);
    } else {
      deckBox.appendChild(trumpBadge);
    }

    topBar.append(oppBox, deckBox);
    overlay.appendChild(topBar);

    // Center table — defending card overlaps cleanly ON TOP of attacking card (Item 12)
    const tableEl = document.createElement('div');
    tableEl.className = 'dk-table';
    const tableRanks = new Set<number>();
    for (const pair of state.table) {
      tableRanks.add(pair.attack.rank);
      if (pair.defense) tableRanks.add(pair.defense.rank);
    }
    const isPlayPhase = state.phase === 'attack' || state.phase === 'throwIn';
    if (ctx.isMyTurn && isPlayPhase && selectedPlayCardIds.length > 0) {
      tableEl.classList.add('is-drop-ready');
      tableEl.addEventListener('click', (e) => {
        if ((e.target as HTMLElement | null)?.closest('.dk-card')) return;
        trySubmitPlayCards([...selectedPlayCardIds], state, tableRanks, ctx);
      });
    }
    const uncoveredIndices = state.table
      .map((p, i) => (p.defense === null ? i : -1))
      .filter((i) => i >= 0);

    if (state.table.length === 0) {
      if (state.lastBoutResult) {
        const slotHint = document.createElement('div');
        slotHint.className = 'dk-table-empty';
        slotHint.textContent = ctx.players
          ? replacePlayerTokens(t(state.lastBoutResult, ctx.lang), ctx.players, ctx.lang, ctx.isSandbox)
          : t(state.lastBoutResult, ctx.lang);
        tableEl.appendChild(slotHint);
      }
    } else {
      state.table.forEach((pair, idx) => {
        const pairEl = document.createElement('div');
        pairEl.className = `dk-pair ${pair.defense ? 'is-defended' : ''}`;
        pairEl.dataset.pairIndex = String(idx);
        const atk = renderCard(pair.attack, pair.attack.suit === state.trumpSuit, {
          clickable: pair.defense === null && selectedDefenseCardId !== null && ctx.isMyTurn,
          onTable: true,
          animClass: newlyPlayedAttacks.has(pair.attack.id) ? 'dk-anim-play' : undefined
        });
        atk.classList.add('dk-atk-card');
        if (pair.defense === null && selectedDefenseCardId !== null && ctx.isMyTurn) {
          atk.addEventListener('click', () => {
            const cardId = selectedDefenseCardId!;
            const cardObj = state.myHand.find((c) => c.id === cardId);
            if (!cardObj || !canCardBeat(pair.attack, cardObj, state.trumpSuit)) {
              selectedDefenseCardId = null;
              triggerReject(cardId, t(UI.cardDoesNotBeat, ctx.lang), ctx);
              return;
            }
            selectedDefenseCardId = null;
            clearReject();
            ctx.sendAction({ type: 'defend', pairIndex: idx, cardId });
          });
        }
        pairEl.appendChild(atk);
        if (pair.defense) {
          const def = renderCard(pair.defense, pair.defense.suit === state.trumpSuit, {
            clickable: false,
            onTable: true,
            animClass: newlyPlayedDefenses.has(pair.defense.id) ? 'dk-anim-defend' : undefined
          });
          def.classList.add('dk-def-card');
          pairEl.appendChild(def);
        }
        tableEl.appendChild(pairEl);
      });
    }
    overlay.appendChild(tableEl);

    const actionsBar = document.createElement('div');
    actionsBar.className = 'dk-actions';

    // Post-attempt rejection feedback toast anchored above actions bar (zero layout shift!)
    if (rejectMessage) {
      const toast = document.createElement('div');
      toast.className = 'dk-reject-toast';
      toast.setAttribute('role', 'alert');
      toast.textContent = rejectMessage;
      actionsBar.appendChild(toast);
    }
    if (ctx.isMyTurn && isPlayPhase && selectedPlayCardIds.length > 0) {
      const playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'mb-btn mb-btn-primary dk-play-selected-btn';
      const baseLbl = t(state.phase === 'attack' ? UI.playCards : UI.throwCards, ctx.lang);
      playBtn.textContent =
        selectedPlayCardIds.length > 1 ? `${baseLbl} (${selectedPlayCardIds.length})` : baseLbl;
      playBtn.addEventListener('click', () => {
        trySubmitPlayCards([...selectedPlayCardIds], state, tableRanks, ctx);
      });
      actionsBar.appendChild(playBtn);
    }
    if (ctx.isMyTurn && state.canBito) {
      const bitoBtn = document.createElement('button');
      bitoBtn.type = 'button';
      bitoBtn.className = 'mb-btn mb-btn-primary';
      bitoBtn.appendChild(createIcon('check', 16));
      const lbl = document.createElement('span');
      lbl.textContent = t(UI.bito, ctx.lang);
      bitoBtn.appendChild(lbl);
      bitoBtn.addEventListener('click', () => {
        selectedDefenseCardId = null;
        selectedPlayCardIds = [];
        clearReject();
        ctx.sendAction({ type: 'bito' });
      });
      actionsBar.appendChild(bitoBtn);
    }
    if (ctx.isMyTurn && state.canTake) {
      const takeBtn = document.createElement('button');
      takeBtn.type = 'button';
      takeBtn.className = 'mb-btn mb-btn-danger';
      takeBtn.textContent = t(UI.take, ctx.lang);
      takeBtn.addEventListener('click', () => {
        selectedDefenseCardId = null;
        clearReject();
        ctx.sendAction({ type: 'take' });
      });
      actionsBar.appendChild(takeBtn);
    }
    if (ctx.isMyTurn && state.canTransfer && selectedDefenseCardId) {
      const selCard = state.myHand.find((c) => c.id === selectedDefenseCardId);
      if (selCard && state.table[0] && selCard.rank === state.table[0].attack.rank) {
        const trBtn = document.createElement('button');
        trBtn.type = 'button';
        trBtn.className = 'mb-btn mb-btn-tonal';
        trBtn.appendChild(createIcon('swap', 16));
        const lbl = document.createElement('span');
        lbl.textContent = t(UI.transfer, ctx.lang);
        trBtn.appendChild(lbl);
        trBtn.addEventListener('click', () => {
          const cid = selectedDefenseCardId!;
          selectedDefenseCardId = null;
          clearReject();
          ctx.sendAction({ type: 'transfer', cardId: cid });
        });
        actionsBar.appendChild(trBtn);
      }
    }
    overlay.appendChild(actionsBar);

    // Item 7: ZERO pre-hints! Every card in hand looks identical & clickable on your turn.
    const handEl = document.createElement('div');
    handEl.className = 'dk-hand';
    const count = state.myHand.length;
    handEl.style.setProperty(
      '--fan-overlap',
      count <= 6 ? '-6px' : count <= 9 ? '-18px' : '-28px'
    );

    state.myHand.forEach((card, idx) => {
      const clickable = ctx.isMyTurn;
      const isSelected = isPlayPhase
        ? selectedPlayCardIds.includes(card.id)
        : selectedDefenseCardId === card.id;
      const isRejected = rejectedCardIds.has(card.id);
      const cardEl = renderCard(card, card.suit === state.trumpSuit, {
        clickable,
        selected: isSelected,
        rejected: isRejected
      });
      const mid = (count - 1) / 2;
      const angle = count <= 1 ? 0 : ((idx - mid) / Math.max(1, mid)) * Math.min(8, count * 1.1);
      const arcY = Math.abs(idx - mid) * (count <= 6 ? 1.5 : 1);
      cardEl.style.setProperty('--fan-rot', `${angle.toFixed(1)}deg`);
      cardEl.style.setProperty('--fan-y', `${arcY.toFixed(1)}px`);
      cardEl.style.zIndex = String(isSelected || isRejected ? 40 : idx + 1);

      if (clickable) {
        const clearDkDrag = () => {
          tableEl.classList.remove('is-drop-ready');
          tableEl.querySelectorAll('.mb-drop-hover').forEach((el) => el.classList.remove('mb-drop-hover'));
        };

        attachPointerDrag(cardEl, {
          createGhost: () => {
            const dragCount =
              isPlayPhase && selectedPlayCardIds.includes(card.id)
                ? selectedPlayCardIds.length
                : 1;
            const g = renderCard(card, card.suit === state.trumpSuit, {
              clickable: false,
              onTable: true
            });
            g.style.transform = 'rotate(4deg) scale(1.06)';
            if (dragCount > 1) {
              const badge = document.createElement('span');
              badge.className = 'dk-drag-count';
              badge.textContent = `×${dragCount}`;
              g.appendChild(badge);
            }
            return g;
          },
          onStart: () => {
            // Keep zero pre-hints: just show soft neutral readiness on the table surface
            tableEl.classList.add('is-drop-ready');
          },
          onMove: (x, y) => {
            tableEl.querySelectorAll('.mb-drop-hover').forEach((el) => el.classList.remove('mb-drop-hover'));
            const hitPair = document
              .elementFromPoint(x, y)
              ?.closest<HTMLElement>('.dk-pair:not(.is-defended)');
            if (hitPair && state.phase === 'defend') {
              hitPair.classList.add('mb-drop-hover');
            }
          },
          onDrop: (x, y) => {
            clearDkDrag();
            const elAtPoint = document.elementFromPoint(x, y);
            const hitTable = elAtPoint?.closest('.dk-table');
            if (!hitTable) return;

            if (isPlayPhase) {
              const dragIds = selectedPlayCardIds.includes(card.id)
                ? [...selectedPlayCardIds]
                : [card.id];
              trySubmitPlayCards(dragIds, state, tableRanks, ctx);
              return;
            }

            // defend phase: evaluate dropped card ONLY after the player drops it!
            const hitPair = elAtPoint?.closest<HTMLElement>('.dk-pair:not(.is-defended)');
            const targetIdx = hitPair
              ? Number(hitPair.dataset.pairIndex)
              : uncoveredIndices.length === 1
                ? uncoveredIndices[0]
                : -1;
            const canTr =
              state.canTransfer &&
              state.table[0] !== undefined &&
              card.rank === state.table[0].attack.rank;

            // Dropped on empty table space while transfer is legal: transfer cleanly!
            if (!hitPair && canTr) {
              selectedDefenseCardId = null;
              clearReject();
              ctx.sendAction({ type: 'transfer', cardId: card.id });
              return;
            }

            if (targetIdx >= 0 && state.table[targetIdx]) {
              if (canCardBeat(state.table[targetIdx].attack, card, state.trumpSuit)) {
                selectedDefenseCardId = null;
                clearReject();
                ctx.sendAction({ type: 'defend', pairIndex: targetIdx, cardId: card.id });
                return;
              }
              if (canTr) {
                selectedDefenseCardId = null;
                clearReject();
                ctx.sendAction({ type: 'transfer', cardId: card.id });
                return;
              }
              triggerReject(card.id, t(UI.cardDoesNotBeat, ctx.lang), ctx);
              return;
            }

            if (canTr) {
              selectedDefenseCardId = null;
              clearReject();
              ctx.sendAction({ type: 'transfer', cardId: card.id });
              return;
            }

            triggerReject(card.id, t(UI.cardDoesNotBeat, ctx.lang), ctx);
          },
          onCancel: clearDkDrag
        });

        cardEl.addEventListener('click', () => {
          if (shouldSuppressPostDragClick()) return;
          if (isPlayPhase) {
            if (selectedPlayCardIds.includes(card.id)) {
              selectedPlayCardIds = selectedPlayCardIds.filter((id) => id !== card.id);
            } else {
              selectedPlayCardIds = [...selectedPlayCardIds, card.id];
            }
            ctx.rerender();
            return;
          }

          // defend phase: evaluate only AFTER the player tries to play the card!
          const canTr =
            state.canTransfer &&
            state.table[0] !== undefined &&
            card.rank === state.table[0].attack.rank;
          const beatableIdx = uncoveredIndices.filter((pi) =>
            canCardBeat(state.table[pi].attack, card, state.trumpSuit)
          );

          if (beatableIdx.length === 0 && !canTr) {
            triggerReject(card.id, t(UI.cardDoesNotBeat, ctx.lang), ctx);
            return;
          }

          if (beatableIdx.length === 0 && canTr) {
            selectedDefenseCardId = null;
            clearReject();
            ctx.sendAction({ type: 'transfer', cardId: card.id });
            return;
          }

          if (canTr && selectedDefenseCardId !== card.id) {
            selectedDefenseCardId = card.id;
            ctx.rerender();
            return;
          }

          if (uncoveredIndices.length === 1 && !canTr) {
            selectedDefenseCardId = null;
            clearReject();
            ctx.sendAction({ type: 'defend', pairIndex: uncoveredIndices[0], cardId: card.id });
            return;
          }

          selectedDefenseCardId = selectedDefenseCardId === card.id ? null : card.id;
          ctx.rerender();
        });
      }
      handEl.appendChild(cardEl);
    });

    if (ctx.yourSeat === 'spectator' && !state.outcome) {
      const spec = document.createElement('div');
      spec.className = 'dk-spectator-note';
      spec.textContent = t(UI.spectatorsHidden, ctx.lang);
      handEl.appendChild(spec);
    }

    overlay.appendChild(handEl);
    return overlay;
  },

  renderHud(ctx: ClientGameContext): HTMLElement {
    const state = ctx.slot.publicState as DurakPublicState;
    const pill = document.createElement('span');
    pill.className = 'mb-hint-pill';
    pill.textContent =
      state.phase === 'attack'
        ? t(UI.phaseAttack, ctx.lang)
        : state.phase === 'defend'
          ? t(UI.phaseDefend, ctx.lang)
          : t(UI.phaseThrowIn, ctx.lang);
    return pill;
  },

  getStatusHint(): string | null {
    return null;
  }
};
