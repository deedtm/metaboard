import type { GameRegistry } from '@metaboard/core';
import type { RoomSnapshot } from '@metaboard/proto';
import { getSeatAvatar, type UserPrefs } from '../state/prefs.js';
import { getClientGamePlugin } from '../games/index.js';
import { createAvatar, createIcon } from './icons.js';
import { UI, formatPlayerName, replacePlayerTokens, t } from '../i18n.js';

export function renderResultModal(
  room: RoomSnapshot,
  registry: GameRegistry,
  prefs: UserPrefs,
  cb: {
    onRematch(): void;
    onBackToLobby(): void;
    onLeave(): void;
  }
): HTMLElement {
  const match = room.match!;
  const lang = prefs.lang;
  const isSandbox = room.mode === 'sandbox';
  const isStandalone = match.config.pool.length === 1;
  const isHost =
    isSandbox ||
    Boolean(room.players.find((p) => p.seat === room.yourSeat)?.isHost);

  const backdrop = document.createElement('div');
  backdrop.className = 'mb-modal-backdrop';

  const modal = document.createElement('div');
  modal.className = 'mb-modal mb-result-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');

  const hero = document.createElement('div');
  hero.className = 'mb-result-hero';
  if (match.winnerSeat === null) {
    hero.appendChild(createIcon('handshake', 42, 'mb-result-icon-svg'));
  } else {
    hero.appendChild(createIcon('trophy', 42, 'mb-result-icon-svg is-gold'));
  }

  const title = document.createElement('h2');
  title.className = 'mb-modal-title';
  if (match.winnerSeat === null) {
    title.textContent = t(UI.draw, lang);
  } else {
    title.textContent = formatPlayerName(
      room.players[match.winnerSeat],
      match.winnerSeat,
      lang,
      isSandbox
    );
  }

  const reasonEl = document.createElement('div');
  reasonEl.className = 'mb-result-reason';
  if (match.finishReason) {
    reasonEl.textContent = replacePlayerTokens(
      t(match.finishReason, lang),
      room.players,
      lang,
      isSandbox
    );
  }

  const actions = document.createElement('div');
  actions.className = 'mb-modal-actions';

  if (isHost) {
    const rematchBtn = document.createElement('button');
    rematchBtn.type = 'button';
    rematchBtn.className = 'mb-btn mb-btn-primary mb-btn-full';
    rematchBtn.appendChild(createIcon('refresh', 18));
    const rLbl = document.createElement('span');
    rLbl.textContent = t(UI.rematch, lang);
    rematchBtn.appendChild(rLbl);
    rematchBtn.addEventListener('click', cb.onRematch);

    const lobbyBtn = document.createElement('button');
    lobbyBtn.type = 'button';
    lobbyBtn.className = 'mb-btn mb-btn-soft mb-btn-full';
    lobbyBtn.textContent = t(UI.backToLobby, lang);
    lobbyBtn.addEventListener('click', cb.onBackToLobby);

    actions.append(rematchBtn, lobbyBtn);
  }

  const leaveBtn = document.createElement('button');
  leaveBtn.type = 'button';
  leaveBtn.className = 'mb-btn mb-btn-ghost mb-btn-full';
  leaveBtn.textContent = t(UI.leave, lang);
  leaveBtn.addEventListener('click', cb.onLeave);
  actions.appendChild(leaveBtn);

  modal.append(hero, title);
  if (reasonEl.textContent) {
    modal.appendChild(reasonEl);
  }

  if (!isStandalone || match.playerCount > 2) {
    if (match.playerCount > 2) {
      const board = document.createElement('div');
      board.className = 'mb-leaderboard';
      const ranked = Array.from({ length: match.playerCount }, (_, s) => ({
        seat: s,
        score: match.scores[s] ?? 0
      })).sort((a, b) => b.score - a.score || a.seat - b.seat);
      ranked.forEach((entry, idx) => {
        const row = document.createElement('div');
        row.className = `mb-leaderboard-row ${idx === 0 && match.winnerSeat === entry.seat ? 'is-winner' : ''} seat-${entry.seat}`;
        const rk = document.createElement('span');
        rk.className = 'mb-leaderboard-rank';
        rk.textContent = `#${idx + 1}`;
        const av = createAvatar(getSeatAvatar(entry.seat, room.yourSeat, prefs.avatarId, isSandbox), 28);
        const nm = document.createElement('span');
        nm.className = 'mb-leaderboard-name';
        nm.textContent = formatPlayerName(room.players[entry.seat], entry.seat, lang, isSandbox);
        const sc = document.createElement('span');
        sc.className = 'mb-leaderboard-score';
        sc.textContent = String(entry.score);
        row.append(rk, av, nm, sc);
        board.appendChild(row);
      });
      modal.appendChild(board);
    } else {
      const scoreRow = document.createElement('div');
      scoreRow.className = 'mb-result-score-row';
      const a0 = getSeatAvatar(0, room.yourSeat, prefs.avatarId, isSandbox);
      const a1 = getSeatAvatar(1, room.yourSeat, prefs.avatarId, isSandbox);
      const score = document.createElement('span');
      score.className = 'mb-modal-score';
      score.textContent = `${match.scores[0]} : ${match.scores[1]}`;
      scoreRow.append(createAvatar(a0, 36), score, createAvatar(a1, 36));
      modal.appendChild(scoreRow);
    }

    if (!isStandalone) {
      const breakdown = document.createElement('div');
      breakdown.className = 'mb-result-list';
      for (const gameId of match.config.pool) {
        const mod = registry.require(gameId);
        const slot = match.slots[gameId];
        const plugin = getClientGamePlugin(gameId);
        const row = document.createElement('div');
        row.className = 'mb-result-row';

        const left = document.createElement('span');
        left.className = 'mb-result-game';
        if (plugin) left.appendChild(plugin.renderIcon(28));
        const nm = document.createElement('span');
        nm.textContent = t(mod.name, lang);
        left.appendChild(nm);

        const outcome = document.createElement('span');
        outcome.className = 'mb-result-badge';
        if (slot.finished && slot.seriesOutcome) {
          outcome.textContent =
            slot.seriesOutcome.winnerSeat === null
              ? '½:½'
              : formatPlayerName(
                  room.players[slot.seriesOutcome.winnerSeat],
                  slot.seriesOutcome.winnerSeat,
                  lang,
                  isSandbox
                );
          outcome.classList.add(slot.seriesOutcome.winnerSeat === null ? 'is-draw' : 'is-won');
        } else {
          outcome.textContent = '—';
          outcome.classList.add('is-skipped');
        }
        row.append(left, outcome);
        breakdown.appendChild(row);
      }

      modal.appendChild(breakdown);
    }
  }

  modal.appendChild(actions);
  backdrop.appendChild(modal);
  return backdrop;
}
