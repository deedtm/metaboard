import type {
  CatalogGameEntry,
  GamePackAuthor,
  GameRegistry,
  InteractionRegistry
} from '@metaboard/core';
import {
  clearStaticCatalogCache,
  createDefaultCatalogQuery,
  fetchCatalogPage,
  getDefaultCatalogUrl,
  isCatalogEntryOutdated,
  saveCustomCatalogUrl,
  type CatalogQueryState,
  type SavedCommunityGame
} from '../state/catalog.js';
import type { UserPrefs } from '../state/prefs.js';
import { getClientGamePlugin } from '../games/index.js';
import { createIcon } from './icons.js';
import { UI, t } from '../i18n.js';
import { playUiSuccess, playUiTap, playUiToggle } from '../feedback/sound.js';

export type CatalogTab = 'browse' | 'saved' | 'dev';

export interface CatalogModalCallbacks {
  onSaveGame(entry: CatalogGameEntry): Promise<void>;
  onCheckUpdates(): Promise<{ updatedCount: number; nextSavedGames: SavedCommunityGame[] }>;
  onRemoveGame(gameId: string): void;
  onLoadDevBundle(bundleUrl: string): Promise<string>;
  onShareSavedPack(): void;
  onClose(): void;
}

const BLOCKED_SVG_TAGS = new Set(['script', 'foreignobject', 'iframe', 'object', 'embed', 'style', 'link']);

function sanitizeSvgNode(el: Element): void {
  for (const child of [...el.children]) {
    const tag = child.tagName.toLowerCase();
    if (BLOCKED_SVG_TAGS.has(tag)) {
      child.remove();
      continue;
    }
    if (tag === 'use') {
      const href = child.getAttribute('href') || child.getAttribute('xlink:href') || '';
      if (href && !href.startsWith('#')) {
        child.remove();
        continue;
      }
    }
    for (const attr of [...child.attributes]) {
      const name = attr.name.toLowerCase();
      const val = attr.value.trim().toLowerCase();
      if (name.startsWith('on') || val.startsWith('javascript:') || val.startsWith('data:')) {
        child.removeAttribute(attr.name);
      }
    }
    sanitizeSvgNode(child);
  }
}

function renderSafeCatalogIcon(iconSvg: string | undefined, size = 30): HTMLElement | null {
  if (!iconSvg || !iconSvg.trim()) return null;
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(iconSvg, 'image/svg+xml');
    const root = doc.documentElement;
    if (!root || root.tagName.toLowerCase() !== 'svg') return null;
    for (const attr of [...root.attributes]) {
      const name = attr.name.toLowerCase();
      const val = attr.value.trim().toLowerCase();
      if (name.startsWith('on') || val.startsWith('javascript:') || val.startsWith('data:')) {
        root.removeAttribute(attr.name);
      }
    }
    sanitizeSvgNode(root);
    root.setAttribute('width', String(size));
    root.setAttribute('height', String(size));
    root.setAttribute('aria-hidden', 'true');
    const wrap = document.createElement('span');
    wrap.className = 'mb-catalog-icon';
    wrap.style.width = `${size}px`;
    wrap.style.height = `${size}px`;
    wrap.appendChild(document.importNode(root, true));
    return wrap;
  } catch {
    return null;
  }
}

export function renderCatalogModal(
  savedGames: readonly SavedCommunityGame[],
  loadErrors: Readonly<Record<string, string>>,
  registry: GameRegistry,
  _interactionRegistry: InteractionRegistry,
  prefs: UserPrefs,
  initialTab: CatalogTab,
  cb: CatalogModalCallbacks
): HTMLElement {
  const lang = prefs.lang;
  let activeTab: CatalogTab = initialTab;
  let catalogUrl = getDefaultCatalogUrl();
  let query: CatalogQueryState = createDefaultCatalogQuery();
  let browseItems: CatalogGameEntry[] = [];
  let availableAuthors: GamePackAuthor[] = [];
  let browseHasMore = false;
  let browseLoading = false;
  let browseError: string | null = null;
  let currentSaved = [...savedGames];
  let savedUpdateStatus: string | null = null;
  let checkingUpdates = false;
  let fetchSeq = 0;
  let authorSelectEl: HTMLSelectElement | null = null;
  // Always grab fresh catalog index when the user opens the modal
  clearStaticCatalogCache();

  const backdrop = document.createElement('div');
  backdrop.className = 'mb-modal-backdrop';
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) cb.onClose();
  });

  const modal = document.createElement('div');
  modal.className = 'mb-modal mb-catalog-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', t(UI.catalogTitle, lang));

  // Head
  const head = document.createElement('div');
  head.className = 'mb-modal-head';
  const titleWrap = document.createElement('div');
  titleWrap.className = 'mb-rules-title-wrap';
  titleWrap.appendChild(createIcon('store', 20));
  const title = document.createElement('h2');
  title.className = 'mb-modal-title';
  title.textContent = t(UI.catalogTitle, lang);
  titleWrap.appendChild(title);
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'mb-circle-icon-btn';
  closeBtn.setAttribute('aria-label', t(UI.cancel, lang));
  closeBtn.appendChild(createIcon('close', 18));
  closeBtn.addEventListener('click', cb.onClose);
  head.append(titleWrap, closeBtn);
  modal.appendChild(head);

  // Tabs
  const tabsRow = document.createElement('div');
  tabsRow.className = 'mb-catalog-tabs';
  const tabButtons = new Map<CatalogTab, HTMLButtonElement>();
  const tabs: Array<[CatalogTab, string]> = [
    ['browse', t(UI.catalogTabBrowse, lang)],
    ['saved', `${t(UI.catalogTabSaved, lang)} (${currentSaved.length})`],
    ['dev', t(UI.catalogTabDev, lang)]
  ];
  for (const [id, label] of tabs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `mb-catalog-tab ${activeTab === id ? 'is-active' : ''}`;
    btn.textContent = label;
    btn.addEventListener('click', () => {
      playUiTap(prefs.soundEnabled);
      activeTab = id;
      syncTabs();
      renderBody();
      if (id === 'browse' && catalogUrl && browseItems.length === 0 && !browseLoading) {
        loadBrowsePage(true);
      }
    });
    tabButtons.set(id, btn);
    tabsRow.appendChild(btn);
  }
  modal.appendChild(tabsRow);

  const body = document.createElement('div');
  body.className = 'mb-catalog-body';
  modal.appendChild(body);
  backdrop.appendChild(modal);

  const syncTabs = () => {
    for (const [id, btn] of tabButtons) {
      btn.classList.toggle('is-active', id === activeTab);
    }
    const savedBtn = tabButtons.get('saved');
    if (savedBtn) savedBtn.textContent = `${t(UI.catalogTabSaved, lang)} (${currentSaved.length})`;
  };

  const formatDownloads = (n: number): string => {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
    return String(n);
  };

  const formatTagLabel = (tag: string): string => {
    const key = tag.toLowerCase();
    if (key === 'beginner') return t(UI.difficultyBeginner, lang);
    if (key === 'intermediate') return t(UI.difficultyIntermediate, lang);
    if (key === 'advanced') return t(UI.difficultyAdvanced, lang);
    return tag;
  };

  const syncAuthorSelect = () => {
    if (!authorSelectEl) return;
    authorSelectEl.innerHTML = '';
    const allOpt = document.createElement('option');
    allOpt.value = '';
    allOpt.textContent = t(UI.catalogAuthorAll, lang);
    allOpt.selected = !query.author;
    authorSelectEl.appendChild(allOpt);
    for (const a of availableAuthors) {
      const value = a.handle || a.name;
      const opt = document.createElement('option');
      opt.value = value;
      opt.textContent = a.verified ? `✓ ${a.name}` : a.name;
      opt.selected = query.author.toLowerCase() === value.toLowerCase();
      authorSelectEl.appendChild(opt);
    }
  };

  const renderBrowseGrid = (container: HTMLElement) => {
    container.innerHTML = '';
    if (!catalogUrl) {
      const box = document.createElement('div');
      box.className = 'mb-lobbies-empty';
      const et = document.createElement('div');
      et.className = 'mb-lobbies-empty-title';
      et.textContent = t(UI.catalogNotConfiguredTitle, lang);
      const ed = document.createElement('div');
      ed.className = 'mb-lobbies-empty-desc';
      ed.textContent = t(UI.catalogNotConfiguredDesc, lang);
      const goDev = document.createElement('button');
      goDev.type = 'button';
      goDev.className = 'mb-btn mb-btn-tonal';
      goDev.textContent = t(UI.catalogTabDev, lang);
      goDev.addEventListener('click', () => {
        activeTab = 'dev';
        syncTabs();
        renderBody();
      });
      box.append(et, ed, goDev);
      container.appendChild(box);
      return;
    }

    if (browseLoading && browseItems.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'mb-lobbies-empty';
      empty.textContent = t(UI.lobbiesLoading, lang);
      container.appendChild(empty);
      return;
    }

    if (browseError && browseItems.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'mb-lobbies-empty is-error';
      empty.appendChild(createIcon('alert', 18));
      const msg = document.createElement('span');
      msg.textContent = browseError;
      empty.appendChild(msg);
      container.appendChild(empty);
      return;
    }

    if (browseItems.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'mb-lobbies-empty';
      empty.textContent = t(UI.catalogEmpty, lang);
      container.appendChild(empty);
      return;
    }

    const grid = document.createElement('div');
    grid.className = 'mb-catalog-grid';
    for (const item of browseItems) {
      const card = document.createElement('div');
      card.className = 'mb-catalog-card';

      const top = document.createElement('div');
      top.className = 'mb-catalog-card-top';
      const titleWrap = document.createElement('div');
      titleWrap.className = 'mb-catalog-card-title';
      const safeIcon = renderSafeCatalogIcon(item.iconSvg, 30);
      if (safeIcon) titleWrap.appendChild(safeIcon);
      const titleTxt = document.createElement('span');
      titleTxt.textContent = t(item.name, lang);
      titleWrap.appendChild(titleTxt);
      const tier = document.createElement('span');
      tier.className = `mb-tier-badge ${item.tier === 'official' ? 'is-official' : ''}`;
      tier.textContent = t(item.tier === 'official' ? UI.officialBadge : UI.communityBadge, lang);
      top.append(titleWrap, tier);

      const meta = document.createElement('div');
      meta.className = 'mb-catalog-card-meta-row';
      const authorVal = item.author.handle || item.author.name;
      const authorBtn = document.createElement('button');
      authorBtn.type = 'button';
      authorBtn.className = `mb-author-pill ${item.author.verified ? 'is-verified' : ''}`;
      authorBtn.dataset.authorFilter = authorVal;
      authorBtn.title = item.author.verified ? t(UI.catalogVerifiedAuthor, lang) : item.author.name;
      if (item.author.verified) {
        authorBtn.appendChild(createIcon('shield', 12));
      }
      const authorLbl = document.createElement('span');
      authorLbl.textContent = item.author.name;
      authorBtn.appendChild(authorLbl);
      authorBtn.addEventListener('click', () => {
        playUiTap(prefs.soundEnabled);
        const nextAuthor =
          query.author.toLowerCase() === authorVal.toLowerCase() ? '' : authorVal;
        query = { ...query, author: nextAuthor, page: 1 };
        syncAuthorSelect();
        loadBrowsePage(true, container);
      });

      const stats = document.createElement('span');
      stats.className = 'mb-catalog-card-meta';
      const playersLabel =
        item.minPlayers === item.maxPlayers
          ? String(item.minPlayers)
          : `${item.minPlayers}–${item.maxPlayers}`;
      stats.textContent = `${playersLabel} · ${formatDownloads(item.downloads)} ${t(UI.downloadsShort, lang)}`;
      meta.append(authorBtn, stats);

      const desc = document.createElement('div');
      desc.className = 'mb-catalog-card-desc';
      desc.textContent = t(item.description, lang);

      const tagsWrap = document.createElement('div');
      tagsWrap.className = 'mb-catalog-tags';
      for (const tg of item.tags.slice(0, 4)) {
        const tgEl = document.createElement('span');
        const lower = tg.toLowerCase();
        const isDiff = lower === 'beginner' || lower === 'intermediate' || lower === 'advanced';
        tgEl.className = `mb-catalog-tag ${isDiff ? `is-${lower}` : ''}`;
        tgEl.textContent = formatTagLabel(tg);
        tagsWrap.appendChild(tgEl);
      }

      const savedEntry = currentSaved.find((s) => s.id === item.id);
      const isSaved = Boolean(savedEntry);
      const hasUpdate = Boolean(savedEntry && savedEntry.source === 'catalog' && isCatalogEntryOutdated(savedEntry, item));

      const act = document.createElement('button');
      act.type = 'button';
      act.className = `mb-btn ${isSaved && !hasUpdate ? 'mb-btn-soft' : 'mb-btn-primary'} mb-catalog-act-btn`;
      act.appendChild(createIcon(hasUpdate ? 'refresh' : isSaved ? 'check' : 'download', 16));
      const actLbl = document.createElement('span');
      actLbl.textContent = hasUpdate
        ? `${t(UI.catalogUpdate, lang)} · v${item.version}`
        : t(isSaved ? UI.catalogSaved : UI.catalogSave, lang);
      act.appendChild(actLbl);
      act.disabled = isSaved && !hasUpdate;
      act.addEventListener('click', async () => {
        act.disabled = true;
        try {
          await cb.onSaveGame(item);
          playUiSuccess(prefs.soundEnabled);
          const updatedSaved: SavedCommunityGame = {
            ...item,
            source: 'catalog',
            sandboxOnly: false,
            savedAt: savedEntry?.savedAt ?? Date.now()
          };
          currentSaved = [...currentSaved.filter((s) => s.id !== item.id), updatedSaved];
          syncTabs();
          renderBrowseGrid(container);
        } catch (err) {
          act.disabled = false;
          browseError = err instanceof Error ? err.message : String(err);
          renderBrowseGrid(container);
        }
      });

      card.append(top, meta, desc, ...(item.tags.length > 0 ? [tagsWrap] : []), act);
      grid.appendChild(card);
    }
    container.appendChild(grid);

    if (browseHasMore) {
      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'mb-btn mb-btn-soft mb-btn-full';
      moreBtn.textContent = t(UI.catalogLoadMore, lang);
      moreBtn.addEventListener('click', () => {
        query = { ...query, page: query.page + 1 };
        loadBrowsePage(false, container);
      });
      container.appendChild(moreBtn);
    }
  };

  const loadBrowsePage = (reset: boolean, existingGrid?: HTMLElement) => {
    if (!catalogUrl) return;
    fetchSeq += 1;
    const seq = fetchSeq;
    if (reset) query = { ...query, page: 1 };
    browseLoading = true;
    browseError = null;
    if (existingGrid) renderBrowseGrid(existingGrid);
    fetchCatalogPage(catalogUrl, query)
      .then((res) => {
        if (seq !== fetchSeq) return;
        browseItems = res.items;
        browseHasMore = res.hasMore;
        if (res.availableAuthors) {
          availableAuthors = res.availableAuthors;
          syncAuthorSelect();
        }
        browseLoading = false;
        const target = existingGrid ?? body.querySelector<HTMLElement>('.mb-catalog-results');
        if (target) renderBrowseGrid(target);
      })
      .catch((err) => {
        if (seq !== fetchSeq) return;
        browseLoading = false;
        browseError = err instanceof Error ? err.message : String(err);
        const target = existingGrid ?? body.querySelector<HTMLElement>('.mb-catalog-results');
        if (target) renderBrowseGrid(target);
      });
  };

  const renderBody = () => {
    body.innerHTML = '';

    if (activeTab === 'browse') {
      const controls = document.createElement('div');
      controls.className = 'mb-catalog-controls';
      const search = document.createElement('input');
      search.type = 'search';
      search.className = 'mb-input mb-catalog-search';
      search.placeholder = t(UI.catalogSearchPlaceholder, lang);
      search.value = query.query;

      const sortSel = document.createElement('select');
      sortSel.className = 'mb-select mb-catalog-select';
      for (const [val, lbl] of [
        ['popular', t(UI.catalogSortPopular, lang)],
        ['newest', t(UI.catalogSortNewest, lang)]
      ]) {
        const opt = document.createElement('option');
        opt.value = val;
        opt.textContent = lbl;
        opt.selected = query.sort === val;
        sortSel.appendChild(opt);
      }

      const surfSel = document.createElement('select');
      surfSel.className = 'mb-select mb-catalog-select';
      for (const [val, lbl] of [
        ['any', t(UI.surfaceAny, lang)],
        ['grid', t(UI.surfaceGrid, lang)],
        ['intersections', t(UI.surfaceIntersections, lang)],
        ['overlay', t(UI.surfaceOverlay, lang)]
      ]) {
        const opt = document.createElement('option');
        opt.value = val;
        opt.textContent = lbl;
        opt.selected = query.surface === val;
        surfSel.appendChild(opt);
      }

      const authorSel = document.createElement('select');
      authorSel.className = 'mb-select mb-catalog-select mb-catalog-author-select';
      authorSel.setAttribute('aria-label', t(UI.catalogFilterByAuthorAria, lang));
      authorSelectEl = authorSel;
      syncAuthorSelect();

      const results = document.createElement('div');
      results.className = 'mb-catalog-results';

      search.addEventListener('input', () => {
        query = { ...query, query: search.value, page: 1 };
        loadBrowsePage(true, results);
      });
      sortSel.addEventListener('change', () => {
        query = { ...query, sort: sortSel.value as 'popular' | 'newest', page: 1 };
        loadBrowsePage(true, results);
      });
      surfSel.addEventListener('change', () => {
        query = {
          ...query,
          surface: surfSel.value as CatalogQueryState['surface'],
          page: 1
        };
        loadBrowsePage(true, results);
      });
      authorSel.addEventListener('change', () => {
        query = { ...query, author: authorSel.value, page: 1 };
        loadBrowsePage(true, results);
      });

      if (catalogUrl) {
        controls.append(search, authorSel, sortSel, surfSel);
        body.appendChild(controls);
      }
      body.appendChild(results);
      renderBrowseGrid(results);
      return;
    }

    if (activeTab === 'saved') {
      if (currentSaved.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'mb-lobbies-empty';
        empty.textContent = t(UI.catalogSavedEmpty, lang);
        body.appendChild(empty);
        return;
      }

      const shareBar = document.createElement('div');
      shareBar.className = 'mb-catalog-share-bar';
      const updateBtn = document.createElement('button');
      updateBtn.type = 'button';
      updateBtn.className = 'mb-btn mb-btn-soft mb-btn-full';
      updateBtn.disabled = checkingUpdates;
      updateBtn.appendChild(createIcon('refresh', 17));
      const updLbl = document.createElement('span');
      updLbl.textContent = t(checkingUpdates ? UI.catalogCheckingUpdates : UI.catalogCheckUpdates, lang);
      updateBtn.appendChild(updLbl);
      updateBtn.addEventListener('click', async () => {
        if (checkingUpdates) return;
        playUiTap(prefs.soundEnabled);
        checkingUpdates = true;
        savedUpdateStatus = null;
        renderBody();
        try {
          const res = await cb.onCheckUpdates();
          currentSaved = [...res.nextSavedGames];
          if (res.updatedCount > 0) {
            playUiSuccess(prefs.soundEnabled);
            savedUpdateStatus = `${t(UI.catalogUpdatedCount, lang)} ${res.updatedCount}`;
          } else {
            savedUpdateStatus = t(UI.catalogUpToDate, lang);
          }
        } finally {
          checkingUpdates = false;
          syncTabs();
          renderBody();
        }
      });

      const shareBtn = document.createElement('button');
      shareBtn.type = 'button';
      shareBtn.className = 'mb-btn mb-btn-tonal mb-btn-full';
      shareBtn.appendChild(createIcon('share', 17));
      const shLbl = document.createElement('span');
      shLbl.textContent = t(UI.sharePackBtn, lang);
      shareBtn.appendChild(shLbl);
      shareBtn.addEventListener('click', () => {
        playUiTap(prefs.soundEnabled);
        cb.onShareSavedPack();
      });
      shareBar.append(updateBtn, shareBtn);
      body.appendChild(shareBar);

      if (savedUpdateStatus) {
        const statusEl = document.createElement('div');
        statusEl.className = 'mb-status-note';
        statusEl.textContent = savedUpdateStatus;
        body.appendChild(statusEl);
      }

      const grid = document.createElement('div');
      grid.className = 'mb-catalog-grid';
      for (const item of currentSaved) {
        const mod = registry.get(item.id);
        const card = document.createElement('div');
        card.className = 'mb-catalog-card';
        const top = document.createElement('div');
        top.className = 'mb-catalog-card-top';
        const tw = document.createElement('div');
        tw.className = 'mb-catalog-card-title';
        const icon = getClientGamePlugin(item.id)?.renderIcon(20);
        if (icon) tw.appendChild(icon);
        const nm = document.createElement('span');
        nm.textContent = mod ? t(mod.name, lang) : t(item.name, lang);
        tw.appendChild(nm);

        if (item.source === 'dev') {
          const tag = document.createElement('span');
          tag.className = 'mb-tier-badge';
          tag.textContent = t(UI.sandboxOnlyTag, lang);
          top.append(tw, tag);
        } else {
          const tier = document.createElement('span');
          tier.className = `mb-tier-badge ${item.tier === 'official' ? 'is-official' : ''}`;
          tier.textContent = t(item.tier === 'official' ? UI.officialBadge : UI.communityBadge, lang);
          top.append(tw, tier);
        }

        const meta = document.createElement('div');
        meta.className = 'mb-catalog-card-meta';
        meta.textContent = `${item.author.name} · v${item.version}`;

        card.append(top, meta);
        const errMsg = loadErrors[item.id];
        if (errMsg) {
          const err = document.createElement('div');
          err.className = 'mb-error-note';
          err.textContent = errMsg;
          card.appendChild(err);
        }

        const rmBtn = document.createElement('button');
        rmBtn.type = 'button';
        rmBtn.className = 'mb-btn mb-btn-soft mb-catalog-act-btn';
        rmBtn.appendChild(createIcon('trash', 15));
        const rmLbl = document.createElement('span');
        rmLbl.textContent = t(UI.catalogRemove, lang);
        rmBtn.appendChild(rmLbl);
        rmBtn.addEventListener('click', () => {
          playUiToggle(prefs.soundEnabled, false);
          cb.onRemoveGame(item.id);
          currentSaved = currentSaved.filter((s) => s.id !== item.id);
          syncTabs();
          renderBody();
        });
        card.appendChild(rmBtn);
        grid.appendChild(card);
      }
      body.appendChild(grid);
      return;
    }

    // DEV tab
    const devIntro = document.createElement('div');
    devIntro.className = 'mb-setting-block';
    const dTitle = document.createElement('div');
    dTitle.className = 'mb-lobby-item-host';
    dTitle.textContent = t(UI.catalogDevTitle, lang);
    const dDesc = document.createElement('div');
    dDesc.className = 'mb-share-desc';
    dDesc.textContent = t(UI.catalogDevDesc, lang);
    devIntro.append(dTitle, dDesc);

    const catBlock = document.createElement('div');
    catBlock.className = 'mb-setting-block';
    const catLbl = document.createElement('label');
    catLbl.className = 'mb-setting-label';
    catLbl.textContent = t(UI.catalogUrlLabel, lang);
    const catRow = document.createElement('div');
    catRow.className = 'mb-share-paste-row';
    const catInput = document.createElement('input');
    catInput.type = 'url';
    catInput.className = 'mb-input';
    catInput.placeholder = t(UI.catalogUrlPlaceholder, lang);
    catInput.value = catalogUrl;
    const catSave = document.createElement('button');
    catSave.type = 'button';
    catSave.className = 'mb-btn mb-btn-tonal';
    catSave.textContent = t(UI.save, lang);
    catSave.addEventListener('click', () => {
      catalogUrl = catInput.value.trim();
      saveCustomCatalogUrl(catalogUrl);
      clearStaticCatalogCache();
      browseItems = [];
      playUiSuccess(prefs.soundEnabled);
      if (catalogUrl) {
        activeTab = 'browse';
        syncTabs();
        renderBody();
        loadBrowsePage(true);
      }
    });
    catRow.append(catInput, catSave);
    catBlock.append(catLbl, catRow);

    const devBlock = document.createElement('div');
    devBlock.className = 'mb-setting-block';
    const devLbl = document.createElement('label');
    devLbl.className = 'mb-setting-label';
    devLbl.textContent = t(UI.catalogDevUrlLabel, lang);
    const devRow = document.createElement('div');
    devRow.className = 'mb-share-paste-row';
    const devInput = document.createElement('input');
    devInput.type = 'url';
    devInput.className = 'mb-input';
    devInput.placeholder = t(UI.catalogDevUrlPlaceholder, lang);
    const devBtn = document.createElement('button');
    devBtn.type = 'button';
    devBtn.className = 'mb-btn mb-btn-primary';
    devBtn.textContent = t(UI.catalogDevLoadBtn, lang);
    const devStatus = document.createElement('div');
    devStatus.className = 'mb-share-preview-line';
    devStatus.hidden = true;
    devBtn.addEventListener('click', async () => {
      const url = devInput.value.trim();
      if (!url) return;
      devBtn.disabled = true;
      devStatus.hidden = true;
      try {
        await cb.onLoadDevBundle(url);
        playUiSuccess(prefs.soundEnabled);
        devStatus.className = 'mb-status-note';
        devStatus.textContent = t(UI.catalogDevLoaded, lang);
        devStatus.hidden = false;
        currentSaved = [...currentSaved];
        syncTabs();
      } catch (err) {
        devStatus.className = 'mb-error-note';
        devStatus.textContent = err instanceof Error ? err.message : String(err);
        devStatus.hidden = false;
      } finally {
        devBtn.disabled = false;
      }
    });
    devRow.append(devInput, devBtn);
    devBlock.append(devLbl, devRow, devStatus);

    const cliHint = document.createElement('div');
    cliHint.className = 'mb-catalog-cli';
    cliHint.textContent = 'npm run create-game my-game   ·   npm run validate-game ./my-game';

    body.append(devIntro, catBlock, devBlock, cliHint);
  };

  syncTabs();
  renderBody();
  if (activeTab === 'browse' && catalogUrl) {
    loadBrowsePage(true);
  }

  return backdrop;
}
