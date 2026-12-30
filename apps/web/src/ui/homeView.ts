import { pickRandomNickname, type UserPrefs } from '../state/prefs.js';
import { UI, t } from '../i18n.js';
import { AVATAR_COUNT, createAvatar, createBrandMark, createIcon } from './icons.js';
import { playUiPop, playUiTap, playUiToggle } from '../feedback/sound.js';

export interface HomeViewCallbacks {
  onCreateRoom(nickname: string): void;
  onJoinRoom(code: string, nickname: string): void;
  onOpenSandbox(): void;
  onOpenCatalog(): void;
  onUpdatePrefs(patch: Partial<UserPrefs>, rerender?: boolean): void;
  onOpenClientSettings(): void;
}

export function createConnectHintEl(hint: { title: string; desc: string }): HTMLElement {
  const box = document.createElement('div');
  box.className = 'mb-connect-hint';
  box.setAttribute('role', 'alert');
  box.appendChild(createIcon('alert', 18));
  const body = document.createElement('div');
  body.className = 'mb-connect-hint-body';
  const title = document.createElement('div');
  title.className = 'mb-connect-hint-title';
  title.textContent = hint.title;
  const desc = document.createElement('div');
  desc.className = 'mb-connect-hint-desc';
  desc.textContent = hint.desc;
  body.append(title, desc);
  box.appendChild(body);
  return box;
}

export function renderHomeView(
  prefs: UserPrefs,
  statusText: string | null,
  errorText: string | null,
  cb: HomeViewCallbacks,
  connectHint: { title: string; desc: string } | null = null,
  sidePanel: HTMLElement | null = null,
  savedCommunityCount = 0
): HTMLElement {
  const root = document.createElement('div');
  root.className = 'mb-screen mb-home';

  const topRow = document.createElement('div');
  topRow.className = 'mb-home-top';

  const themeBtn = document.createElement('button');
  themeBtn.type = 'button';
  themeBtn.className = 'mb-icon-pill';
  themeBtn.setAttribute('aria-label', t(UI.themeLabel, prefs.lang));
  themeBtn.appendChild(createIcon(prefs.theme === 'dark' ? 'sun' : 'moon', 19));
  themeBtn.addEventListener('click', () => {
    const nextTheme = prefs.theme === 'dark' ? 'light' : 'dark';
    playUiToggle(prefs.soundEnabled, nextTheme === 'light');
    cb.onUpdatePrefs({ theme: nextTheme }, true);
  });

  const sfxBtn = document.createElement('button');
  sfxBtn.type = 'button';
  sfxBtn.className = `mb-icon-pill ${!prefs.soundEnabled ? 'is-muted' : ''}`;
  sfxBtn.setAttribute('aria-label', t(UI.sound, prefs.lang));
  sfxBtn.appendChild(createIcon(prefs.soundEnabled ? 'soundOn' : 'soundOff', 19));
  sfxBtn.addEventListener('click', () => {
    const next = !prefs.soundEnabled;
    if (next) playUiToggle(true, true);
    cb.onUpdatePrefs({ soundEnabled: next }, true);
  });

  const langBtn = document.createElement('button');
  langBtn.type = 'button';
  langBtn.className = 'mb-icon-pill mb-lang-pill';
  langBtn.setAttribute('aria-label', t(UI.langAria, prefs.lang));
  langBtn.textContent = prefs.lang === 'ru' ? 'RU' : 'EN';
  langBtn.addEventListener('click', () => {
    playUiTap(prefs.soundEnabled);
    cb.onUpdatePrefs({ lang: prefs.lang === 'ru' ? 'en' : 'ru' }, true);
  });

  const clientSettingsBtn = document.createElement('button');
  clientSettingsBtn.type = 'button';
  clientSettingsBtn.className = 'mb-icon-pill';
  clientSettingsBtn.setAttribute('aria-label', t(UI.clientSettingsAria, prefs.lang));
  clientSettingsBtn.appendChild(createIcon('gear', 19));
  clientSettingsBtn.addEventListener('click', () => {
    playUiTap(prefs.soundEnabled);
    cb.onOpenClientSettings();
  });

  topRow.append(themeBtn, sfxBtn, langBtn, clientSettingsBtn);
  root.appendChild(topRow);

  const layout = document.createElement('div');
  layout.className = 'mb-home-layout';

  const mainCol = document.createElement('div');
  mainCol.className = 'mb-home-main';

  // Persistent hero brand mark (never restarted when typing nickname or picking avatar!)
  const hero = document.createElement('div');
  hero.className = 'mb-hero';
  hero.appendChild(createBrandMark(58));

  const logo = document.createElement('h1');
  logo.className = 'mb-logo';
  logo.innerHTML = 'Meta<span class="mb-logo-accent">Board</span>';
  hero.appendChild(logo);
  mainCol.appendChild(hero);

  const card = document.createElement('div');
  card.className = 'mb-card mb-home-card';

  const identityRow = document.createElement('div');
  identityRow.className = 'mb-identity-row';

  let currentAvatarId = prefs.avatarId;
  const avatarBtn = document.createElement('button');
  avatarBtn.type = 'button';
  avatarBtn.className = 'mb-avatar-btn';
  avatarBtn.setAttribute('aria-label', t(UI.avatarAria, prefs.lang));
  avatarBtn.appendChild(createAvatar(currentAvatarId, 46));
  avatarBtn.addEventListener('click', () => {
    playUiPop(prefs.soundEnabled);
    currentAvatarId = (currentAvatarId + 1) % AVATAR_COUNT;
    avatarBtn.innerHTML = '';
    avatarBtn.appendChild(createAvatar(currentAvatarId, 46));
    avatarBtn.classList.remove('mb-pop-once');
    void avatarBtn.offsetWidth;
    avatarBtn.classList.add('mb-pop-once');
    // Update preference WITHOUT re-rendering the screen or restarting hero animations!
    cb.onUpdatePrefs({ avatarId: currentAvatarId }, false);
  });

  const nickInput = document.createElement('input');
  nickInput.type = 'text';
  nickInput.maxLength = 20;
  nickInput.className = 'mb-input mb-nick-input';
  nickInput.placeholder = t(UI.nicknamePlaceholder, prefs.lang);
  nickInput.setAttribute('aria-label', t(UI.nicknamePlaceholder, prefs.lang));
  nickInput.value = prefs.nickname;
  nickInput.addEventListener('input', () => {
    // CRITICAL: Keep DOM intact so focus & caret NEVER drop while typing!
    cb.onUpdatePrefs({ nickname: nickInput.value }, false);
  });

  const diceBtn = document.createElement('button');
  diceBtn.type = 'button';
  diceBtn.className = 'mb-circle-icon-btn';
  diceBtn.setAttribute('aria-label', t(UI.randomNameAria, prefs.lang));
  diceBtn.appendChild(createIcon('dice', 19));
  diceBtn.addEventListener('click', () => {
    playUiPop(prefs.soundEnabled);
    const name = pickRandomNickname(prefs.lang);
    nickInput.value = name;
    diceBtn.classList.remove('mb-spin-once');
    void diceBtn.offsetWidth;
    diceBtn.classList.add('mb-spin-once');
    cb.onUpdatePrefs({ nickname: name }, false);
  });

  identityRow.append(avatarBtn, nickInput, diceBtn);

  const createBtn = document.createElement('button');
  createBtn.type = 'button';
  createBtn.className = 'mb-btn mb-btn-primary mb-btn-lg mb-btn-full';
  createBtn.appendChild(createIcon('play', 19));
  const createLbl = document.createElement('span');
  createLbl.textContent = t(UI.createRoom, prefs.lang);
  createBtn.appendChild(createLbl);
  createBtn.addEventListener('click', () => {
    const nickname =
      nickInput.value.trim() || (prefs.lang === 'ru' ? 'Игрок' : 'Player');
    cb.onCreateRoom(nickname);
  });

  const joinRow = document.createElement('div');
  joinRow.className = 'mb-join-row';
  const codeInput = document.createElement('input');
  codeInput.type = 'text';
  codeInput.maxLength = 6;
  codeInput.className = 'mb-input mb-code-input';
  codeInput.placeholder = t(UI.roomCodePlaceholder, prefs.lang);
  codeInput.setAttribute('aria-label', t(UI.roomCodePlaceholder, prefs.lang));

  const joinBtn = document.createElement('button');
  joinBtn.type = 'button';
  joinBtn.className = 'mb-btn mb-btn-tonal mb-join-btn';
  joinBtn.setAttribute('aria-label', t(UI.joinRoom, prefs.lang));
  joinBtn.appendChild(createIcon('arrowRight', 21));

  const doJoin = () => {
    const code = codeInput.value.trim().toUpperCase();
    if (!code) {
      codeInput.focus();
      return;
    }
    const nickname =
      nickInput.value.trim() || (prefs.lang === 'ru' ? 'Игрок' : 'Player');
    cb.onJoinRoom(code, nickname);
  };
  joinBtn.addEventListener('click', doJoin);
  codeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') doJoin();
  });
  joinRow.append(codeInput, joinBtn);

  card.append(identityRow, createBtn, joinRow);

  if (statusText) {
    const st = document.createElement('div');
    st.className = 'mb-status-note';
    st.textContent = statusText;
    card.appendChild(st);
  }
  if (connectHint) {
    card.appendChild(createConnectHintEl(connectHint));
  }
  if (errorText) {
    const err = document.createElement('div');
    err.className = 'mb-error-note';
    err.appendChild(createIcon('alert', 16));
    const txt = document.createElement('span');
    txt.textContent = errorText;
    err.appendChild(txt);
    card.appendChild(err);
  }

  mainCol.appendChild(card);

  const secondaryRow = document.createElement('div');
  secondaryRow.className = 'mb-home-secondary-row';

  const sandboxBtn = document.createElement('button');
  sandboxBtn.type = 'button';
  sandboxBtn.className = 'mb-ghost-pill';
  sandboxBtn.appendChild(createIcon('sandbox', 18));
  const sbLbl = document.createElement('span');
  sbLbl.textContent = t(UI.sandboxBtn, prefs.lang);
  sandboxBtn.appendChild(sbLbl);
  sandboxBtn.addEventListener('click', () => {
    playUiTap(prefs.soundEnabled);
    cb.onOpenSandbox();
  });

  const catalogBtn = document.createElement('button');
  catalogBtn.type = 'button';
  catalogBtn.className = 'mb-ghost-pill';
  catalogBtn.appendChild(createIcon('store', 18));
  const catLbl = document.createElement('span');
  catLbl.textContent = t(UI.catalogBtn, prefs.lang);
  catalogBtn.appendChild(catLbl);
  if (savedCommunityCount > 0) {
    const cnt = document.createElement('span');
    cnt.className = 'mb-lobbies-count';
    cnt.textContent = String(savedCommunityCount);
    catalogBtn.appendChild(cnt);
  }
  catalogBtn.addEventListener('click', () => {
    playUiTap(prefs.soundEnabled);
    cb.onOpenCatalog();
  });

  secondaryRow.append(sandboxBtn, catalogBtn);
  mainCol.appendChild(secondaryRow);

  layout.appendChild(mainCol);
  if (sidePanel) {
    layout.appendChild(sidePanel);
  }
  root.appendChild(layout);

  return root;
}
