import type { Lang, LocalizedText } from '@metaboard/core';
import type { ConnectionHint } from './state/connectionDiag.js';

export function t(text: LocalizedText, lang: Lang): string {
  return text[lang] ?? text.ru;
}

export function formatPlayerName(
  player: { nickname: string } | undefined,
  seat: number,
  lang: Lang,
  isSandbox = false
): string {
  const fallback = `${lang === 'ru' ? 'Игрок' : 'Player'} ${seat + 1}`;
  if (!player) return fallback;
  if (isSandbox && lang === 'en') {
    const ruMatch = /^Игрок ([1-6])$/.exec(player.nickname);
    if (ruMatch) return `Player ${ruMatch[1]}`;
  }
  return player.nickname || fallback;
}

const SEAT_TOKEN_RE = /(?<![A-Za-zА-Яа-яЁё0-9])(Игрок|Player|И|P)\s?([1-6])(?![A-Za-zА-Яа-яЁё0-9])/g;

export function replacePlayerTokens(
  text: string,
  players: readonly { nickname: string }[],
  lang: Lang,
  isSandbox = false
): string {
  return text.replace(SEAT_TOKEN_RE, (tok, _prefix: string, digit: string) => {
    const seat = Number(digit) - 1;
    if (!Number.isInteger(seat) || seat < 0 || seat >= players.length) return tok;
    return formatPlayerName(players[seat], seat, lang, isSandbox);
  });
}

export const UI = {
  nicknamePlaceholder: {
    ru: 'Ник',
    en: 'Name'
  },
  createRoom: {
    ru: 'Создать',
    en: 'Create'
  },
  joinRoom: {
    ru: 'Войти',
    en: 'Join'
  },
  roomCodePlaceholder: {
    ru: 'Код',
    en: 'Code'
  },
  sandboxBtn: {
    ru: 'Песочница',
    en: 'Sandbox'
  },
  copied: {
    ru: 'Скопировано',
    en: 'Copied'
  },
  waitingOpponent: {
    ru: 'Ждём друга',
    en: 'Waiting…'
  },
  settingsTitle: {
    ru: 'Настройки',
    en: 'Settings'
  },
  gamePool: {
    ru: 'Игры',
    en: 'Games'
  },
  baseSurfaceShort: {
    ru: 'Поле',
    en: 'Board'
  },
  incompatiblePool: {
    ru: 'Конфликт',
    en: 'Conflict'
  },
  gameModesTitle: {
    ru: 'Режимы игр',
    en: 'Game modes'
  },
  matchRules: {
    ru: 'Матч',
    en: 'Match'
  },
  rouletteMode: {
    ru: 'Ротация',
    en: 'Rotation'
  },
  rouletteBag: {
    ru: 'Мешок',
    en: 'Bag'
  },
  rouletteNoRepeat: {
    ru: 'Без повторов',
    en: 'No repeats'
  },
  roulettePure: {
    ru: 'Случайно',
    en: 'Random'
  },
  paceSync: {
    ru: 'Серии быстрых игр',
    en: 'Fast-game series'
  },
  earlyWin: {
    ru: 'До большинства',
    en: 'Majority win'
  },
  turnTimer: {
    ru: 'Таймер',
    en: 'Timer'
  },
  timerOff: {
    ru: 'Выкл',
    en: 'Off'
  },
  ready: {
    ru: 'Готов',
    en: 'Ready'
  },
  startMatch: {
    ru: 'Начать',
    en: 'Start'
  },
  leave: {
    ru: 'Выйти',
    en: 'Leave'
  },
  viewRecency: {
    ru: 'Наложение',
    en: 'Overlay'
  },
  viewPhantom: {
    ru: 'Фантомы',
    en: 'Ghosts'
  },
  hidePhantoms: {
    ru: 'Чистый вид',
    en: 'Clean view'
  },
  sound: {
    ru: 'Звук',
    en: 'Sound'
  },
  haptics: {
    ru: 'Вибрация',
    en: 'Haptics'
  },
  resignGame: {
    ru: 'Сдать игру',
    en: 'Forfeit game'
  },
  resignMatch: {
    ru: 'Сдать матч',
    en: 'Forfeit match'
  },
  resignStandalone: {
    ru: 'Сдаться',
    en: 'Resign'
  },
  langAria: {
    ru: 'Язык',
    en: 'Language'
  },
  rematch: {
    ru: 'Реванш',
    en: 'Rematch'
  },
  backToLobby: {
    ru: 'В лобби',
    en: 'Lobby'
  },
  yourTurn: {
    ru: 'Твой ход',
    en: 'Your turn'
  },
  opponentTurn: {
    ru: 'Ход друга',
    en: 'Friend’s turn'
  },
  playerTurn: {
    ru: 'Игрок',
    en: 'Player'
  },
  matchOver: {
    ru: 'Конец матча',
    en: 'Match over'
  },
  draw: {
    ru: 'Ничья',
    en: 'Draw'
  },
  serverModalTitle: {
    ru: 'Сервер',
    en: 'Server'
  },
  serverPlaceholder: {
    ru: 'Встроенный',
    en: 'Default'
  },
  save: {
    ru: 'Готово',
    en: 'Done'
  },
  cancel: {
    ru: 'Закрыть',
    en: 'Close'
  },
  connecting: {
    ru: 'Подключаемся…',
    en: 'Connecting…'
  },
  disconnected: {
    ru: 'Повтор связи…',
    en: 'Reconnecting…'
  },
  connectBlockedTitle: {
    ru: 'Похоже, подключение заблокировано',
    en: 'Connection looks blocked'
  },
  connectBlockedDefaultDesc: {
    ru: 'Попробуйте отключить адблок или VPN. По умолчанию для связи с сервером используется бесплатный поддомен, поэтому блокировщики иногда ограничивают доступ к нему.',
    en: 'Try disabling your ad blocker or VPN. By default, a free subdomain is used to connect to the server, so blockers sometimes restrict it.'
  },
  connectBlockedCustomTitle: {
    ru: 'Нет доступа к серверу',
    en: 'Can’t reach the server'
  },
  connectBlockedCustomDesc: {
    ru: 'Попробуйте отключить адблок / VPN или проверьте адрес сервера в настройках.',
    en: 'Try disabling your ad blocker / VPN or check the server address in settings.'
  },
  connectTimeoutTitle: {
    ru: 'Сервер не отвечает',
    en: 'Server isn’t responding'
  },
  connectTimeoutDefaultDesc: {
    ru: 'Попробуйте отключить адблок или VPN — по умолчанию для связи с сервером используется бесплатный поддомен, и фильтры могут его блокировать.',
    en: 'Try disabling your ad blocker or VPN — a free subdomain is used by default to connect to the server, and filters may block it.'
  },
  connectTimeoutCustomDesc: {
    ru: 'Проверьте адрес сервера в настройках или попробуйте отключить адблок / VPN.',
    en: 'Check the server address in settings or try disabling your ad blocker / VPN.'
  },
  connectServerDownTitle: {
    ru: 'Сервер временно недоступен',
    en: 'Server temporarily unavailable'
  },
  connectServerDownDesc: {
    ru: 'Подождите немного и попробуйте снова.',
    en: 'Wait a moment and try again.'
  },
  connectOfflineTitle: {
    ru: 'Нет подключения к интернету',
    en: 'No internet connection'
  },
  connectOfflineDesc: {
    ru: 'Проверьте сеть и попробуйте снова.',
    en: 'Check your network and try again.'
  },
  lobbyAccessSection: {
    ru: 'Доступ',
    en: 'Lobby access'
  },
  publicLobby: {
    ru: 'Открытое лобби',
    en: 'Open lobby'
  },
  publicLobbyOpenHint: {
    ru: 'Видно всем в списке в главном меню',
    en: 'Visible in the main menu lobby list'
  },
  publicLobbyClosedHint: {
    ru: 'Вход только по коду комнаты',
    en: 'Invite code only'
  },
  publicBadge: {
    ru: 'Открытое',
    en: 'Open'
  },
  privateBadge: {
    ru: 'Закрытое',
    en: 'Private'
  },
  maxPlayersLabel: {
    ru: 'Мест',
    en: 'Max players'
  },
  maxPlayersAuto: {
    ru: 'Авто',
    en: 'Auto'
  },
  openLobbiesTitle: {
    ru: 'Открытые лобби',
    en: 'Open lobbies'
  },
  lobbiesSearchPlaceholder: {
    ru: 'Поиск: код, хост, игры, хаос…',
    en: 'Search code, host, games, chaos…'
  },
  lobbiesFiltersAria: {
    ru: 'Фильтры',
    en: 'Filters'
  },
  lobbiesRefreshAria: {
    ru: 'Обновить список',
    en: 'Refresh list'
  },
  lobbiesClearFilters: {
    ru: 'Сбросить',
    en: 'Reset'
  },
  lobbiesFilterSeats: {
    ru: 'Игроки',
    en: 'Players'
  },
  lobbiesOnlyWithSpace: {
    ru: 'Есть места',
    en: 'Has space'
  },
  lobbiesCapAny: {
    ru: 'Любые',
    en: 'Any'
  },
  lobbiesCap2: {
    ru: '2',
    en: '2'
  },
  lobbiesCapMulti: {
    ru: '3–6',
    en: '3–6'
  },
  lobbiesFilterGames: {
    ru: 'Игры',
    en: 'Games'
  },
  lobbiesFilterChaos: {
    ru: 'Хаос',
    en: 'Chaos'
  },
  lobbiesChaosAny: {
    ru: 'Любой',
    en: 'Any'
  },
  lobbiesChaosNone: {
    ru: 'Без хаоса',
    en: 'No chaos'
  },
  lobbiesChaosOn: {
    ru: 'С хаосом',
    en: 'With chaos'
  },
  lobbiesEmptyTitle: {
    ru: 'Пока нет открытых лобби',
    en: 'No open lobbies yet'
  },
  lobbiesEmptyDesc: {
    ru: 'Создайте комнату и включите «Открытое лобби» в настройках',
    en: 'Create a room and turn on “Open lobby” in settings'
  },
  lobbiesNoMatches: {
    ru: 'Подходящих лобби нет',
    en: 'No matching lobbies'
  },
  lobbiesLoading: {
    ru: 'Загружаем список…',
    en: 'Loading lobbies…'
  },
  lobbiesLoadError: {
    ru: 'Не удалось загрузить список — проверьте сеть или отключите адблок',
    en: 'Couldn’t load lobbies — check network or disable ad blocker'
  },
  lobbiesNoGamesYet: {
    ru: 'Игры ещё выбираются',
    en: 'Picking games…'
  },
  lobbiesFull: {
    ru: 'Заполнено',
    en: 'Full'
  },
  lobbiesJoin: {
    ru: 'Войти',
    en: 'Join'
  },
  profileTransferTitle: {
    ru: 'Перенос профиля',
    en: 'Transfer profile'
  },
  profileTransferBtn: {
    ru: 'Перенести профиль (QR / ссылка)',
    en: 'Transfer profile (QR / link)'
  },
  profileTransferDesc: {
    ru: 'Отсканируй QR-код на другом устройстве или скопируй ссылку — перенесутся ник, аватар, настройки и сохранённые игры. Без аккаунтов и серверов.',
    en: 'Scan the QR code on another device or copy the link to move your name, avatar, settings, and saved games. No accounts or servers.'
  },
  copyLink: {
    ru: 'Скопировать ссылку',
    en: 'Copy link'
  },
  pasteTransferPlaceholder: {
    ru: 'Вставь ссылку или код переноса…',
    en: 'Paste transfer link or code…'
  },
  importBtn: {
    ru: 'Импортировать',
    en: 'Import'
  },
  importProfileTitle: {
    ru: 'Импорт профиля',
    en: 'Import profile'
  },
  importProfileDesc: {
    ru: 'Применить эти настройки и сохранённые игры на этом устройстве?',
    en: 'Apply these settings and saved games on this device?'
  },
  sharePackBtn: {
    ru: 'Поделиться подборкой',
    en: 'Share pack'
  },
  sharePackTitle: {
    ru: 'Подборка игр',
    en: 'Game pack'
  },
  sharePackDesc: {
    ru: 'Отправь ссылку или покажи QR-код друзьям, чтобы они сохранили этот набор игр.',
    en: 'Share this link or QR code so friends can save the same set of games.'
  },
  importPackTitle: {
    ru: 'Подборка игр',
    en: 'Game pack'
  },
  importPackDesc: {
    ru: 'Добавить эти игры к себе и выбрать их для следующего матча?',
    en: 'Add these games to your device and select them for your next match?'
  },
  apply: {
    ru: 'Применить',
    en: 'Apply'
  },
  invalidShareCode: {
    ru: 'Неверная ссылка или код',
    en: 'Invalid link or code'
  },
  catalogBtn: {
    ru: 'Каталог игр',
    en: 'Game catalog'
  },
  catalogTitle: {
    ru: 'Каталог игр',
    en: 'Game catalog'
  },
  catalogTabBrowse: {
    ru: 'Каталог',
    en: 'Browse'
  },
  catalogTabSaved: {
    ru: 'Сохранённые',
    en: 'Saved'
  },
  catalogTabDev: {
    ru: 'Разработчикам',
    en: 'Developers'
  },
  catalogSearchPlaceholder: {
    ru: 'Поиск по названию, автору, тегам…',
    en: 'Search by name, author, tags…'
  },
  catalogSortPopular: {
    ru: 'Популярные',
    en: 'Popular'
  },
  catalogSortNewest: {
    ru: 'Новые',
    en: 'Newest'
  },
  catalogSave: {
    ru: 'Добавить',
    en: 'Save'
  },
  catalogSaved: {
    ru: 'Добавлено',
    en: 'Saved'
  },
  catalogUpdate: {
    ru: 'Обновить',
    en: 'Update'
  },
  catalogCheckUpdates: {
    ru: 'Проверить обновления',
    en: 'Check updates'
  },
  catalogCheckingUpdates: {
    ru: 'Проверяем…',
    en: 'Checking…'
  },
  catalogUpToDate: {
    ru: 'Все игры актуальны',
    en: 'All games are up to date'
  },
  catalogUpdatedCount: {
    ru: 'Обновлено игр:',
    en: 'Games updated:'
  },
  catalogRemove: {
    ru: 'Удалить',
    en: 'Remove'
  },
  catalogLoadMore: {
    ru: 'Показать ещё',
    en: 'Load more'
  },
  catalogEmpty: {
    ru: 'Ничего не найдено',
    en: 'Nothing found'
  },
  catalogNotConfiguredTitle: {
    ru: 'Каталог сообщества не подключён',
    en: 'Community catalog not connected'
  },
  catalogNotConfiguredDesc: {
    ru: 'Официальные игры всегда встроены в MetaBoard. Чтобы листать пользовательский каталог, укажи его ссылку во вкладке «Разработчикам» — там же можно сразу проверить свою игру в песочнице.',
    en: 'Official games are always built into MetaBoard. To browse a community catalog, enter its URL in the “Developers” tab — where you can also test your own game in Sandbox.'
  },
  catalogDevTitle: {
    ru: 'Подключение каталога и локальный тест',
    en: 'Catalog URL & local game test'
  },
  catalogDevDesc: {
    ru: 'Все официальные и пользовательские игры используют единый формат модуля. Каталог хранится отдельно, чтобы не захламлять основной репозиторий.',
    en: 'Official and community games share the exact same module format. The catalog lives separately to keep the main repo clean.'
  },
  catalogUrlLabel: {
    ru: 'Адрес каталога (index.json или API)',
    en: 'Catalog URL (index.json or API)'
  },
  catalogUrlPlaceholder: {
    ru: 'https://…/index.json',
    en: 'https://…/index.json'
  },
  catalogDevUrlLabel: {
    ru: 'Проверить игру по ссылке (.mjs)',
    en: 'Test a game bundle URL (.mjs)'
  },
  catalogDevUrlPlaceholder: {
    ru: 'http://localhost:5174/bundle.mjs',
    en: 'http://localhost:5174/bundle.mjs'
  },
  catalogDevLoadBtn: {
    ru: 'Загрузить в песочницу',
    en: 'Load into Sandbox'
  },
  catalogDevLoaded: {
    ru: 'Игра загружена! Она доступна в песочнице.',
    en: 'Game loaded! It is now available in Sandbox.'
  },
  catalogSavedEmpty: {
    ru: 'Пока нет сохранённых пользовательских игр',
    en: 'No saved community games yet'
  },
  communityGamesSection: {
    ru: 'Пользовательские',
    en: 'Community'
  },
  sandboxOnlyTag: {
    ru: 'Только песочница',
    en: 'Sandbox only'
  },
  downloadsShort: {
    ru: 'скач.',
    en: 'dl'
  },
  officialBadge: {
    ru: 'Официальная',
    en: 'Official'
  },
  communityBadge: {
    ru: 'Сообщество',
    en: 'Community'
  },
  surfaceAny: {
    ru: 'Любое поле',
    en: 'Any board'
  },
  surfaceGrid: {
    ru: 'Сетка',
    en: 'Grid'
  },
  surfaceIntersections: {
    ru: 'Перекрестия',
    en: 'Intersections'
  },
  surfaceOverlay: {
    ru: 'Карты / стол',
    en: 'Cards / table'
  },
  catalogAuthorAll: {
    ru: 'Все авторы',
    en: 'All authors'
  },
  catalogVerifiedAuthor: {
    ru: 'Официальный автор',
    en: 'Verified author'
  },
  catalogFilterByAuthorAria: {
    ru: 'Фильтр по автору',
    en: 'Filter by author'
  },
  difficultyBeginner: {
    ru: 'Простая',
    en: 'Beginner'
  },
  difficultyIntermediate: {
    ru: 'Средняя',
    en: 'Intermediate'
  },
  difficultyAdvanced: {
    ru: 'Сложная',
    en: 'Advanced'
  },
  revealHand: {
    ru: 'Показать карты',
    en: 'Show cards'
  },
  openMode: {
    ru: 'Открыть',
    en: 'Open'
  },
  flagMode: {
    ru: 'Флаг',
    en: 'Flag'
  },
  bito: {
    ru: 'Бито',
    en: 'Clear'
  },
  take: {
    ru: 'Взять',
    en: 'Take'
  },
  transfer: {
    ru: 'Перевести',
    en: 'Transfer'
  },
  deckShort: {
    ru: 'Колода',
    en: 'Deck'
  },
  spectatorsHidden: {
    ru: 'Карты скрыты',
    en: 'Cards hidden'
  },
  randomNameAria: {
    ru: 'Случайный ник',
    en: 'Random nickname'
  },
  avatarAria: {
    ru: 'Сменить аватар',
    en: 'Change avatar'
  },
  serverAria: {
    ru: 'Адрес сервера',
    en: 'Server address'
  },
  menuAria: {
    ru: 'Меню матча',
    en: 'Match menu'
  },
  cardTableShort: {
    ru: 'Карточный стол',
    en: 'Card table'
  },
  phaseAttack: {
    ru: 'Атака',
    en: 'Attack'
  },
  phaseDefend: {
    ru: 'Защита',
    en: 'Defend'
  },
  phaseThrowIn: {
    ru: 'Подкинуть',
    en: 'Throw in'
  },
  secShort: {
    ru: 'с',
    en: 's'
  },
  onShort: {
    ru: 'ВКЛ',
    en: 'ON'
  },
  offShort: {
    ru: 'ВЫКЛ',
    en: 'OFF'
  },
  themeLabel: {
    ru: 'Тема',
    en: 'Theme'
  },
  themeLight: {
    ru: 'Светлая',
    en: 'Light'
  },
  themeDark: {
    ru: 'Тёмная',
    en: 'Dark'
  },
  showResults: {
    ru: 'Итоги',
    en: 'Results'
  },
  cardDoesNotBeat: {
    ru: 'Эта карта не бьёт',
    en: 'Cannot beat that card'
  },
  cardWrongRank: {
    ru: 'Нет такого достоинства',
    en: 'Rank not on table'
  },
  cardCannotThrowMore: {
    ru: 'Больше нельзя подкинуть',
    en: 'Cannot throw more cards'
  },
  playCards: {
    ru: 'Походить',
    en: 'Attack'
  },
  throwCards: {
    ru: 'Подкинуть',
    en: 'Throw in'
  },
  cardSameRankRequired: {
    ru: 'Нужны карты одного достоинства',
    en: 'Cards must share the same rank'
  },
  cardNotPlayable: {
    ru: 'Карта не подходит',
    en: 'Card does not fit'
  },
  passBtn: {
    ru: 'Пас',
    en: 'Pass'
  },
  spectatorBadge: {
    ru: 'Зритель',
    en: 'Spectator'
  },
  promoteTitle: {
    ru: 'Превращение',
    en: 'Promote'
  },
  nextGameSoon: {
    ru: 'Далее',
    en: 'Next'
  },
  chaosMode: {
    ru: 'Хаос',
    en: 'Chaos'
  },
  chaosSection: {
    ru: 'Взаимодействия (Хаос)',
    en: 'Cross-game links (Chaos)'
  },
  chaosToggleLabel: {
    ru: 'Режим хаоса',
    en: 'Chaos mode'
  },
  chaosToggleDesc: {
    ru: 'Игры влияют друг на друга прямо во время матча',
    en: 'Games trigger effects on each other mid-match'
  },
  chaosNoLinks: {
    ru: 'Нет связок для выбранных игр',
    en: 'No links for the selected games'
  },
  rulesTitle: {
    ru: 'Правила',
    en: 'Rules'
  },
  rulesTabGames: {
    ru: 'Игры',
    en: 'Games'
  },
  rulesTabChaos: {
    ru: 'Хаос',
    en: 'Chaos'
  },
  rulesActiveNow: {
    ru: 'Сейчас',
    en: 'Now'
  },
  rulesMatchOverview: {
    ru: 'Каждый раунд рулетка выбирает одну игру из пула. Побеждает тот, кто выиграет больше игр по счёту.',
    en: 'Each round picks one game from the pool. Win the most games overall to take the match.'
  },
  rulesChaosActive: {
    ru: 'Активен',
    en: 'Active'
  },
  rulesChaosOff: {
    ru: 'Выключен',
    en: 'Off'
  },
  rulesChaosOffMatchHint: {
    ru: 'Режим Хаоса выключен в этом матче',
    en: 'Chaos mode is off for this match'
  },
  rulesChaosNeedTwo: {
    ru: 'Выберите от 2 совместимых игр, чтобы открыть связки Хаоса',
    en: 'Pick at least 2 compatible games to unlock Chaos links'
  },
  playersLabel: {
    ru: 'Игроки',
    en: 'Players'
  },
  standingsTitle: {
    ru: 'Счёт',
    en: 'Standings'
  },
  sandboxMinusAria: {
    ru: 'Меньше игроков',
    en: 'Fewer players'
  },
  sandboxPlusAria: {
    ru: 'Больше игроков',
    en: 'More players'
  },
  maxPlayersTag: {
    ru: 'До',
    en: 'Max'
  },
  bsAttackTab: {
    ru: 'Атака',
    en: 'Attack'
  },
  bsMyFleetTab: {
    ru: 'Мой флот',
    en: 'My fleet'
  },
  bsRotate: {
    ru: 'Повернуть',
    en: 'Rotate'
  },
  bsRandomize: {
    ru: 'Случайно',
    en: 'Random'
  },
  bsReadyBattle: {
    ru: 'В бой!',
    en: 'To battle!'
  },
  bsSetupPhase: {
    ru: 'Расстановка',
    en: 'Setup'
  },
  bsSetupDragHint: {
    ru: 'Тяни корабль · нажми для поворота',
    en: 'Drag ship · tap to rotate'
  },
  selectAllGamesAria: {
    ru: 'Выбрать все совместимые игры',
    en: 'Select all compatible games'
  },
  phantomOpacity: {
    ru: 'Фантомы',
    en: 'Ghost opacity'
  },
  swipeRulesHint: {
    ru: 'Правила',
    en: 'Rules'
  },
  swipeSettingsHint: {
    ru: 'Настройки',
    en: 'Settings'
  },
  swipeGamesHint: {
    ru: 'Игры',
    en: 'Games'
  },
  matchRulesTitle: {
    ru: 'Правила матча',
    en: 'Match rules'
  },
  matchSettingsInfo: {
    ru: 'Параметры матча',
    en: 'Match settings'
  },
  lobbyEmptyRulesHint: {
    ru: 'Отметьте игры — здесь сразу появятся их правила',
    en: 'Select games to see their rules right here'
  },
  lobbySelectGamesHint: {
    ru: 'Выберите хотя бы одну игру',
    en: 'Select at least one game'
  },
  matchPoolLabel: {
    ru: 'Игр в матче',
    en: 'Games'
  },
  matchRotationLabel: {
    ru: 'Ротация',
    en: 'Rotation'
  },
  matchTimerLabel: {
    ru: 'Таймер',
    en: 'Timer'
  },
  matchMajorityLabel: {
    ru: 'До большинства',
    en: 'Majority win'
  },
  matchPaceSyncLabel: {
    ru: 'Серии быстрых',
    en: 'Fast series'
  },
  matchSettingsTitle: {
    ru: 'Настройки матча',
    en: 'Match settings'
  },
  clientSettingsTitle: {
    ru: 'Настройки клиента',
    en: 'Client settings'
  },
  clientSettingsAria: {
    ru: 'Настройки клиента',
    en: 'Client settings'
  },
  phantomOpacityLabel: {
    ru: 'Прозрачность фантомов',
    en: 'Ghost opacity'
  }
} as const;

const ERROR_MESSAGES: Record<string, LocalizedText> = {
  CANNOT_PLACE: {
    ru: 'Нельзя поставить корабль сюда — нужен зазор в 1 клетку',
    en: 'Cannot place ship here — keep a 1-cell gap'
  },
  CANNOT_ROTATE: {
    ru: 'Не хватает места, чтобы повернуть корабль',
    en: 'Not enough space to rotate this ship'
  },
  NOT_IN_SETUP: {
    ru: 'Расстановка уже завершена',
    en: 'Ship setup is already finished'
  },
  SETUP_NOT_DONE: {
    ru: 'Сначала завершите расстановку флота',
    en: 'Finish placing your fleet first'
  },
  INVALID_SHIP: {
    ru: 'Корабль не найден',
    en: 'Ship not found'
  },
  ALREADY_SHOT: {
    ru: 'В эту клетку уже стреляли',
    en: 'You already fired at this cell'
  },
  ALREADY_SCANNED: {
    ru: 'Здесь точно вода',
    en: 'This cell is already confirmed water'
  },
  EMPTY_POOL: {
    ru: 'Выберите хотя бы одну игру',
    en: 'Select at least one game'
  },
  POOL_INCOMPATIBLE: {
    ru: 'Нет совместимых игр для такого числа игроков',
    en: 'No compatible games for this player count'
  },
  SURFACE_CONFLICT: {
    ru: 'Выбранные игры не помещаются на одном поле',
    en: 'Selected games cannot share the same board'
  },
  ROOM_NOT_FOUND: {
    ru: 'Комната не найдена',
    en: 'Room not found'
  },
  SESSION_EXPIRED: {
    ru: 'Сессия истекла — войдите заново',
    en: 'Session expired — please rejoin'
  },
  NOT_IN_ROOM: {
    ru: 'Вы не в комнате',
    en: 'You are not in a room'
  },
  HOST_ONLY: {
    ru: 'Это действие доступно только хосту',
    en: 'Only the host can do that'
  },
  NEED_PLAYERS: {
    ru: 'Нужно минимум 2 игрока',
    en: 'At least 2 players are needed'
  },
  MATCH_ACTIVE: {
    ru: 'Матч уже идёт',
    en: 'Match is already in progress'
  },
  MATCH_NOT_ACTIVE: {
    ru: 'Матч сейчас не активен',
    en: 'Match is not active'
  },
  SPECTATOR_READONLY: {
    ru: 'Зрители не могут делать ходы',
    en: 'Spectators cannot make moves'
  },
  NOT_YOUR_TURN: {
    ru: 'Сейчас ход другого игрока',
    en: 'It is not your turn'
  },
  GAME_FINISHED: {
    ru: 'Эта игра уже завершена',
    en: 'This game is already finished'
  },
  INVALID_ACTION: {
    ru: 'Недопустимый ход',
    en: 'Invalid move'
  },
  ILLEGAL_MOVE: {
    ru: 'Так ходить нельзя',
    en: 'Illegal move'
  },
  OCCUPIED: {
    ru: 'Клетка уже занята',
    en: 'Cell is already occupied'
  },
  MUST_CAPTURE: {
    ru: 'Нужно обязательно побить',
    en: 'Capture is mandatory'
  },
  NO_PLAY: {
    ru: 'Нет допустимого хода',
    en: 'No legal move available'
  },
  NO_PASS: {
    ru: 'Сейчас нельзя пасовать',
    en: 'Cannot pass right now'
  },
  SUICIDE: {
    ru: 'Нельзя ставить камень без дыханий',
    en: 'Suicide move is not allowed'
  },
  KO: {
    ru: 'Запрещено правилом ко',
    en: 'Violates the ko rule'
  },
  CARD_NOT_BEAT: {
    ru: 'Эта карта не бьёт',
    en: 'That card cannot beat it'
  },
  CANNOT_BEAT: {
    ru: 'Эта карта не бьёт',
    en: 'That card cannot beat it'
  },
  RANK_NOT_ON_TABLE: {
    ru: 'На столе нет такого достоинства',
    en: 'No card of that rank on the table'
  },
  INVALID_RANK: {
    ru: 'На столе нет такого достоинства',
    en: 'No card of that rank on the table'
  },
  SAME_RANK_REQUIRED: {
    ru: 'Нужны карты одного достоинства',
    en: 'Cards must share the same rank'
  },
  CANNOT_THROW_MORE: {
    ru: 'Больше нельзя подкинуть',
    en: 'Cannot throw more cards'
  },
  MAX_CARDS: {
    ru: 'Больше нельзя подкинуть',
    en: 'Cannot throw more cards'
  },
  WRONG_PHASE: {
    ru: 'Сейчас нельзя сделать это действие',
    en: 'Cannot do that right now'
  },
  CARD_NOT_IN_HAND: {
    ru: 'Этой карты нет в руке',
    en: 'Card is not in your hand'
  },
  INVALID_PAIR: {
    ru: 'Выберите открытую карту для ответа',
    en: 'Pick an uncovered card to beat'
  },
  CANNOT_TRANSFER: {
    ru: 'Эту атаку нельзя перевести',
    en: 'Cannot transfer this attack'
  },
  DEFENDER_EMPTY: {
    ru: 'У защищающегося не осталось карт',
    en: 'Defender has no cards left'
  },
  CELL_ALREADY_OPEN: {
    ru: 'Эта клетка уже открыта',
    en: 'This cell is already open'
  },
  CELL_FLAGGED: {
    ru: 'Сначала снимите флажок с клетки',
    en: 'Remove the flag first'
  }
};

export function localizeError(
  code: string | undefined,
  fallback: string,
  lang: Lang
): string {
  if (code && ERROR_MESSAGES[code]) {
    return t(ERROR_MESSAGES[code], lang);
  }
  if (fallback && ERROR_MESSAGES[fallback]) {
    return t(ERROR_MESSAGES[fallback], lang);
  }
  if (/^[A-Z0-9_]+$/.test(fallback)) {
    return t(ERROR_MESSAGES.INVALID_ACTION, lang);
  }
  return fallback;
}

export function formatConnectionHint(
  hint: ConnectionHint,
  lang: Lang
): { title: string; desc: string } {
  switch (hint.reason) {
    case 'likely_blocked':
      return hint.hasCustomServer
        ? {
            title: t(UI.connectBlockedCustomTitle, lang),
            desc: t(UI.connectBlockedCustomDesc, lang)
          }
        : {
            title: t(UI.connectBlockedTitle, lang),
            desc: t(UI.connectBlockedDefaultDesc, lang)
          };
    case 'timeout':
      return {
        title: t(UI.connectTimeoutTitle, lang),
        desc: hint.hasCustomServer
          ? t(UI.connectTimeoutCustomDesc, lang)
          : t(UI.connectTimeoutDefaultDesc, lang)
      };
    case 'server_down':
      return {
        title: t(UI.connectServerDownTitle, lang),
        desc: t(UI.connectServerDownDesc, lang)
      };
    case 'offline':
      return {
        title: t(UI.connectOfflineTitle, lang),
        desc: t(UI.connectOfflineDesc, lang)
      };
  }
}
