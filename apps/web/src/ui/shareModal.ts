import type { GameRegistry } from '@metaboard/core';
import {
  parseShareInput,
  renderQrSvg,
  type PackSharePayload,
  type ProfileSharePayload,
  type SharePayload
} from '../state/profileShare.js';
import type { UserPrefs } from '../state/prefs.js';
import { getClientGamePlugin } from '../games/index.js';
import { createIcon } from './icons.js';
import { UI, t } from '../i18n.js';
import { playUiSuccess, playUiTap } from '../feedback/sound.js';

function makeCopyBtn(url: string, prefs: UserPrefs): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'mb-btn mb-btn-primary mb-btn-full';
  const iconSlot = document.createElement('span');
  iconSlot.className = 'mb-copy-slot';
  iconSlot.appendChild(createIcon('copy', 18));
  const lbl = document.createElement('span');
  lbl.textContent = t(UI.copyLink, prefs.lang);
  btn.append(iconSlot, lbl);
  btn.addEventListener('click', () => {
    navigator.clipboard?.writeText(url).catch(() => {});
    playUiSuccess(prefs.soundEnabled);
    lbl.textContent = t(UI.copied, prefs.lang);
    iconSlot.innerHTML = '';
    iconSlot.appendChild(createIcon('check', 18));
    setTimeout(() => {
      lbl.textContent = t(UI.copyLink, prefs.lang);
      iconSlot.innerHTML = '';
      iconSlot.appendChild(createIcon('copy', 18));
    }, 1600);
  });
  return btn;
}

export function renderProfileTransferModal(
  shareUrl: string,
  prefs: UserPrefs,
  cb: {
    onImport(payload: SharePayload): void;
    onClose(): void;
  }
): HTMLElement {
  const lang = prefs.lang;
  const backdrop = document.createElement('div');
  backdrop.className = 'mb-modal-backdrop';
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) cb.onClose();
  });

  const modal = document.createElement('div');
  modal.className = 'mb-modal mb-share-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', t(UI.profileTransferTitle, lang));

  const head = document.createElement('div');
  head.className = 'mb-modal-head';
  const titleWrap = document.createElement('div');
  titleWrap.className = 'mb-rules-title-wrap';
  titleWrap.appendChild(createIcon('qr', 20));
  const title = document.createElement('h2');
  title.className = 'mb-modal-title';
  title.textContent = t(UI.profileTransferTitle, lang);
  titleWrap.appendChild(title);
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'mb-circle-icon-btn';
  closeBtn.setAttribute('aria-label', t(UI.cancel, lang));
  closeBtn.appendChild(createIcon('close', 18));
  closeBtn.addEventListener('click', cb.onClose);
  head.append(titleWrap, closeBtn);

  const desc = document.createElement('p');
  desc.className = 'mb-share-desc';
  desc.textContent = t(UI.profileTransferDesc, lang);

  const qrBox = document.createElement('div');
  qrBox.className = 'mb-qr-box';
  try {
    qrBox.innerHTML = renderQrSvg(shareUrl);
  } catch {
    qrBox.textContent = 'QR unavailable';
  }

  const copyBtn = makeCopyBtn(shareUrl, prefs);

  const divider = document.createElement('div');
  divider.className = 'mb-share-divider';

  const pasteRow = document.createElement('div');
  pasteRow.className = 'mb-share-paste-row';
  const pasteInput = document.createElement('input');
  pasteInput.type = 'text';
  pasteInput.className = 'mb-input';
  pasteInput.placeholder = t(UI.pasteTransferPlaceholder, lang);
  pasteInput.setAttribute('aria-label', t(UI.pasteTransferPlaceholder, lang));

  const importBtn = document.createElement('button');
  importBtn.type = 'button';
  importBtn.className = 'mb-btn mb-btn-tonal';
  importBtn.textContent = t(UI.importBtn, lang);

  const errEl = document.createElement('div');
  errEl.className = 'mb-error-note';
  errEl.hidden = true;

  const tryImport = () => {
    const parsed = parseShareInput(pasteInput.value);
    if (!parsed) {
      errEl.textContent = t(UI.invalidShareCode, lang);
      errEl.hidden = false;
      return;
    }
    errEl.hidden = true;
    playUiTap(prefs.soundEnabled);
    cb.onImport(parsed);
  };
  importBtn.addEventListener('click', tryImport);
  pasteInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') tryImport();
  });

  pasteRow.append(pasteInput, importBtn);
  modal.append(head, desc, qrBox, copyBtn, divider, pasteRow, errEl);
  backdrop.appendChild(modal);
  return backdrop;
}

export function renderPackShareModal(
  packUrl: string,
  gameIds: readonly string[],
  registry: GameRegistry,
  prefs: UserPrefs,
  onClose: () => void
): HTMLElement {
  const lang = prefs.lang;
  const backdrop = document.createElement('div');
  backdrop.className = 'mb-modal-backdrop';
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) onClose();
  });

  const modal = document.createElement('div');
  modal.className = 'mb-modal mb-share-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', t(UI.sharePackTitle, lang));

  const head = document.createElement('div');
  head.className = 'mb-modal-head';
  const titleWrap = document.createElement('div');
  titleWrap.className = 'mb-rules-title-wrap';
  titleWrap.appendChild(createIcon('share', 19));
  const title = document.createElement('h2');
  title.className = 'mb-modal-title';
  title.textContent = t(UI.sharePackTitle, lang);
  titleWrap.appendChild(title);
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'mb-circle-icon-btn';
  closeBtn.setAttribute('aria-label', t(UI.cancel, lang));
  closeBtn.appendChild(createIcon('close', 18));
  closeBtn.addEventListener('click', onClose);
  head.append(titleWrap, closeBtn);

  const desc = document.createElement('p');
  desc.className = 'mb-share-desc';
  desc.textContent = t(UI.sharePackDesc, lang);

  const chips = document.createElement('div');
  chips.className = 'mb-lobby-item-games';
  for (const id of gameIds) {
    const mod = registry.get(id);
    const chip = document.createElement('span');
    chip.className = 'mb-lobby-game-chip';
    const icon = getClientGamePlugin(id)?.renderIcon(18);
    if (icon) chip.appendChild(icon);
    const lbl = document.createElement('span');
    lbl.textContent = mod ? t(mod.name, lang) : id;
    chip.appendChild(lbl);
    chips.appendChild(chip);
  }

  const qrBox = document.createElement('div');
  qrBox.className = 'mb-qr-box';
  try {
    qrBox.innerHTML = renderQrSvg(packUrl);
  } catch {
    qrBox.textContent = 'QR unavailable';
  }

  const copyBtn = makeCopyBtn(packUrl, prefs);
  modal.append(head, desc, chips, qrBox, copyBtn);
  backdrop.appendChild(modal);
  return backdrop;
}

export function renderImportConfirmModal(
  payload: ProfileSharePayload | PackSharePayload,
  registry: GameRegistry,
  prefs: UserPrefs,
  cb: {
    onApply(): void;
    onCancel(): void;
  }
): HTMLElement {
  const lang = prefs.lang;
  const backdrop = document.createElement('div');
  backdrop.className = 'mb-modal-backdrop';
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) cb.onCancel();
  });

  const modal = document.createElement('div');
  modal.className = 'mb-modal mb-share-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');

  const head = document.createElement('div');
  head.className = 'mb-modal-head';
  const title = document.createElement('h2');
  title.className = 'mb-modal-title';
  title.textContent = t(
    payload.kind === 'profile' ? UI.importProfileTitle : UI.importPackTitle,
    lang
  );
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'mb-circle-icon-btn';
  closeBtn.setAttribute('aria-label', t(UI.cancel, lang));
  closeBtn.appendChild(createIcon('close', 18));
  closeBtn.addEventListener('click', cb.onCancel);
  head.append(title, closeBtn);

  const desc = document.createElement('p');
  desc.className = 'mb-share-desc';
  desc.textContent = t(
    payload.kind === 'profile' ? UI.importProfileDesc : UI.importPackDesc,
    lang
  );

  const preview = document.createElement('div');
  preview.className = 'mb-share-preview';
  if (payload.kind === 'profile') {
    const nick = document.createElement('div');
    nick.className = 'mb-share-preview-line';
    nick.textContent = `${t(UI.nicknamePlaceholder, lang)}: ${payload.nickname || '—'}`;
    const meta = document.createElement('div');
    meta.className = 'mb-share-preview-line is-muted';
    meta.textContent = `${payload.lang.toUpperCase()} · ${t(payload.theme === 'dark' ? UI.themeDark : UI.themeLight, lang)} · ${t(UI.catalogTabSaved, lang)}: ${payload.savedGameIds.length}`;
    preview.append(nick, meta);
  } else {
    const chips = document.createElement('div');
    chips.className = 'mb-lobby-item-games';
    for (const id of payload.gameIds) {
      const mod = registry.get(id);
      const ref = payload.communityEntries?.find((e) => e.id === id);
      const chip = document.createElement('span');
      chip.className = 'mb-lobby-game-chip';
      const icon = getClientGamePlugin(id)?.renderIcon(18);
      if (icon) chip.appendChild(icon);
      const lbl = document.createElement('span');
      lbl.textContent = mod ? t(mod.name, lang) : ref?.name ? t(ref.name, lang) : id;
      chip.appendChild(lbl);
      chips.appendChild(chip);
    }
    preview.appendChild(chips);
  }

  const actions = document.createElement('div');
  actions.className = 'mb-modal-actions mb-share-actions';
  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'mb-btn mb-btn-soft';
  cancelBtn.textContent = t(UI.cancel, lang);
  cancelBtn.addEventListener('click', cb.onCancel);
  const applyBtn = document.createElement('button');
  applyBtn.type = 'button';
  applyBtn.className = 'mb-btn mb-btn-primary';
  applyBtn.textContent = t(UI.apply, lang);
  applyBtn.addEventListener('click', () => {
    playUiSuccess(prefs.soundEnabled);
    cb.onApply();
  });
  actions.append(cancelBtn, applyBtn);

  modal.append(head, desc, preview, actions);
  backdrop.appendChild(modal);
  return backdrop;
}
