(async function () {
  'use strict';

  var appEl = document.getElementById('app');
  var CONFIG = JSON.parse(appEl.dataset.config || '{}');
  var INITIAL_ITEM = appEl.dataset.initial ? JSON.parse(appEl.dataset.initial) : null;
  var entrance = window.StreamEntrance;

  var prefersReducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var canHover = matchMedia('(hover: hover)').matches;
  var dataSaverMode = (function () { try { return localStorage.getItem('stream-data-saver') === '1'; } catch (e) { return false; } })();
  var autoplayEnabled = CONFIG.videoAutoplayPreviews && !prefersReducedMotion && !dataSaverMode;
  var isAdmin = Boolean(CONFIG.isAdmin);
  var libraryStatus = null;
  var galleryRefreshSuggested = false;
  var effectsMode = storageGet('stream-effects', 'full');
  var lightweightGallery = storageGet('stream-lightweight', '0') === '1';
  var previewMemoryChoices = [[0, 'Off'], [256, '256 MiB'], [512, '512 MiB'], [1024, '1 GiB'], [2048, '2 GiB']];
  var previewMemoryMiB = Number(storageGet('stream-preview-memory-mib', storageGet('stream-preview-memory', '1') === '1' ? '1024' : '0'));
  if (!previewMemoryChoices.some(function (choice) { return choice[0] === previewMemoryMiB; })) previewMemoryMiB = 0;
  var pinnedActions=[];try{pinnedActions=JSON.parse(storageGet('stream-pinned-actions','[]'));if(!Array.isArray(pinnedActions))pinnedActions=[];}catch(_){}
  var bg = null;

  function syncEffects() {
    var mode = lightweightGallery || dataSaverMode ? 'off' : effectsMode;
    document.documentElement.dataset.effects = mode;
    document.documentElement.toggleAttribute('data-lightweight', lightweightGallery);
    if (mode !== 'full') entrance?.cancel();
    if (mode === 'off') {
      bg?.setMode(mode);
      return;
    }
    if (!bg && !prefersReducedMotion) {
      bg = window.StreamAmbient?.start({ mode: mode }) || null;
      bg?.setBusy(backgroundBusy);
    }
    bg?.setMode(mode);
  }

  document.documentElement.dataset.effects = lightweightGallery || dataSaverMode ? 'off' : effectsMode;
  if (CONFIG.locked) {
    mountSignIn();
    return;
  }
  await window.StreamFolders.prepareStart(appEl);
  syncEffects();

  var ICONS = {
    star: '<path d="m12 3 2.8 5.7 6.3.9-4.6 4.4 1.1 6.3-5.6-3-5.6 3 1.1-6.3L2.9 9.6l6.3-.9z"/>',
    close: '<path d="M6 6L18 18M18 6L6 18"/>',
    chevronLeft: '<path d="M15 6l-6 6 6 6"/>',
    chevronRight: '<path d="M9 6l6 6-6 6"/>',
    trash: '<path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7"/>',
    carousel: '<rect x="7" y="4" width="10" height="12" rx="2"/><path d="M4 7H3v6h1m16-6h1v6h-1M4 20h2m3 0h2m2 0h2m3 0h2"/>',
    loop: '<path d="m17 2 4 4-4 4M3 11V9a3 3 0 013-3h15M7 22l-4-4 4-4m14-1v2a3 3 0 01-3 3H3"/>',
    refresh: '<path d="M4 10a8 8 0 0114-5.3M20 5v5h-5M20 14a8 8 0 01-14 5.3M4 19v-5h5"/>',
    settings: '<g stroke-width="1.8"><path d="M10.5 2h3l.6 2.5 1.72.71 2.19-1.33 2.11 2.11-1.33 2.19.71 1.72 2.5.6v3l-2.5.6-.71 1.72 1.33 2.19-2.11 2.11-2.19-1.33-1.72.71-.6 2.5h-3l-.6-2.5-1.72-.71-2.19 1.33-2.11-2.11 1.33-2.19-.71-1.72-2.5-.6v-3l2.5-.6.71-1.72-1.33-2.19 2.11-2.11 2.19 1.33 1.72-.71Z"/><circle cx="12" cy="12" r="3.5"/></g>',
    sliders: '<line x1="4" y1="7" x2="20" y2="7"/><circle cx="14" cy="7" r="2" fill="currentColor"/><line x1="4" y1="12" x2="20" y2="12"/><circle cx="8" cy="12" r="2" fill="currentColor"/><line x1="4" y1="17" x2="20" y2="17"/><circle cx="16" cy="17" r="2" fill="currentColor"/>',
    play: '<path d="M7 5l12 7-12 7V5z" fill="currentColor"/>',
    photo: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="9" r="1.5"/><path d="m4 17 5-4 3 2 4-5 5 5"/>',
    video: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="m10 9 5 3-5 3z" fill="currentColor" stroke="none"/>',
    pause: '<rect x="6" y="5" width="4" height="14" fill="currentColor"/><rect x="14" y="5" width="4" height="14" fill="currentColor"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M20 20l-4.8-4.8"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3"/>',
    circle: '<circle cx="12" cy="12" r="9"/>',
    folder: '<path d="M3 7V5a1.5 1.5 0 011.5-1.5h5L12 6h7.5A1.5 1.5 0 0121 7.5V9M3 8.5h18l-2.1 10a1.5 1.5 0 01-1.5 1.2H5.2a1.5 1.5 0 01-1.5-1.3z"/>',
    grid: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5" stroke-width="2.2"/><circle cx="12" cy="7.8" r="1.1" fill="currentColor" stroke="none"/>',
    edit: '<path d="M4 20l1-4.2L15.8 5 19 8.2 8.2 19 4 20z"/><path d="M13.2 6.6L17.4 10.8"/>',
    rotate: '<path d="M20 12a8 8 0 11-3-6.2"/><path d="M20 3v4h-4"/>',
    volume: '<path d="M4 9v6h4l5 5V4L8 9H4z"/><path d="M17 8.5a5 5 0 010 7" />',
    chart: '<path d="M4 20V10M10 20V4M16 20v-8M22 20V7M2 20h21"/>',
    pulse: '<path d="M3 19h18M4 15l5-5 4 3 6-7"/>',
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 5-2 6-2 8h16c0-2-2-3-2-8M10 20a2 2 0 0 0 4 0"/>',
    expand: '<path d="M8 3H3v5M16 3h5v5M3 16v5h5M21 16v5h-5"/>',
  };
  function icon(name, extraClass) {
    return '<svg class="' + (extraClass || '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + ICONS[name] + '</svg>';
  }

  function formatDuration(sec) {
    sec = Math.round(sec || 0);
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  function el(tag, attrs, html) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (html !== undefined) e.innerHTML = html;
    return e;
  }

  function storageGet(key, fallback) {
    try { return localStorage.getItem(key) || fallback; } catch (e) { return fallback; }
  }
  function storageSet(key, val) {
    window.StreamSettings.preference(key, val);
    try { localStorage.setItem(key, val); } catch (e) { }
  }

  var randomSeed = storageGet('stream-random-seed', 'initial');
  var randomEnabled = storageGet('stream-random-enabled', '0') === '1';
  function randomLarge(id) { var n=2166136261; var value=randomSeed+id; for(var i=0;i<value.length;i++)n=Math.imul(n^value.charCodeAt(i),16777619);return (n>>>0)/4294967296<.25; }
  function tileExpanded(item) {
    return item.tileExpanded ?? (item.type === 'video' && randomEnabled && randomLarge(item.id));
  }
  function refreshSizes() {
    grid.querySelectorAll('.tile.video-tile').forEach(function (tile) {
      tile.classList.toggle('tile-expanded', tileExpanded(tile._item));
    });
    remeasureAndReflow();
  }
  function randomize() { randomSeed=window.StreamActivity.uuid();randomEnabled=true;storageSet('stream-random-seed',randomSeed);storageSet('stream-random-enabled','1');refreshSizes(); }
  function uniform() {randomEnabled=false;storageSet('stream-random-enabled','0');refreshSizes();}
  window.StreamSettings.init({
    mountGalleryControls: mountGalleryControls, randomize: randomize, uniform: uniform, effects: applyEffects,
    density: function (value) { applyDensity(value); remeasureAndReflow(); },
    fit: function (value) { document.documentElement.dataset.mediaFit = value; storageSet('stream-media-fit', value); },
    viewerBlur: applyViewerBlur, videoStats: setVideoStatsEnabled, videoLoop: setVideoLoop,
    carouselMode: setCarouselMode, carouselCount: setCarouselCount, statusDock: setStatusDock,
    timelinePosition: setTimelinePosition, timelineAppearance: setTimelineAppearance,
    loopFeedback: setLoopFeedback, infoMode: setInfoMode, seekSeconds: setSeekSeconds, playerSpeed: setPlayerSpeed,
    canPictureInPicture: function () { return canPictureInPicture(viewerVideo()); },
    pictureInPicture: togglePictureInPicture
  });


  var currentDensity = storageGet('stream-density', 'medium');
  var previewSource = storageGet('stream-preview-source', 'preview');
  document.documentElement.dataset.mediaFit = storageGet('stream-media-fit', 'contain');
  if (storageGet('stream-video-scale', '1') !== '1') storageSet('stream-video-scale', '1');
  var viewerBlur = Math.max(0, Math.min(30, Number(storageGet('stream-viewer-blur', '10')) || 0));
  var videoStatsEnabled = storageGet('stream-video-stats', '0') === '1';
  var videoLoopEnabled = storageGet('stream-player-loop', '0') === '1';
  var carouselMode = storageGet('stream-carousel', '0') === '1';
  var statusDockMode = storageGet('stream-status-dock', 'fixed') === 'auto' ? 'auto' : 'fixed';
  var savedCarouselCount = Number(storageGet('stream-carousel-count', '3'));
  var carouselCount = [1, 3, 5].includes(savedCarouselCount) ? savedCarouselCount : 3;
  var playerAudio = readPlayerAudio(storageGet('stream-player-audio', null));
  var infoModes = ['clean', 'controls', 'details'];
  var infoMode = storageGet('stream-info-mode', 'controls');
  if (!infoModes.includes(infoMode)) infoMode = 'controls';
  document.documentElement.dataset.infoMode = infoMode;
  var playerSpeeds = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];
  var pictureInPictureRequest = null;
  document.documentElement.style.setProperty('--viewer-blur', viewerBlur + 'px');
  var mobileBrowser = Boolean(navigator.userAgentData?.mobile || navigator.userAgentData?.platform === 'Android' ||
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var previewCountKey = 'stream-preview-cap-' + (mobileBrowser ? 'mobile' : 'desktop');
  var previewDefault = mobileBrowser ? 4 : 8;
  var previewCount = Number(storageGet(previewCountKey, previewDefault));
  if (!Number.isInteger(previewCount) || previewCount < 1 || previewCount > 64) previewCount = previewDefault;
  var minimumTileSize = 120, maximumTileSize = 460, tileSizeStep = 10, tileResizeFrame = 0;
  var savedTileSize = Number(storageGet('stream-tile-size', '0'));
  var tileSize = savedTileSize > 0 ? clampTileSize(savedTileSize) : 0;
  if (tileSize) document.documentElement.style.setProperty('--tile-min', tileSize + 'px');

  function clampTileSize(value) {
    return Math.max(minimumTileSize, Math.min(maximumTileSize, Math.round(value / tileSizeStep) * tileSizeStep));
  }

  function currentTileSize() {
    if (tileSize) return tileSize;
    var probe = el('span', { style: 'position:absolute;visibility:hidden;width:var(--tile-min);' });
    header.appendChild(probe);
    var width = probe.getBoundingClientRect().width;
    probe.remove();
    return clampTileSize(width);
  }

  function applyTileSize(value) {
    var size = clampTileSize(value);
    if (size === tileSize) return;
    tileSize = size;
    document.documentElement.style.setProperty('--tile-min', size + 'px');
    storageSet('stream-tile-size', String(size));
    header._paintTileSize?.();
    if (!tileResizeFrame) tileResizeFrame = requestAnimationFrame(function () {
      tileResizeFrame = 0;
      remeasureAndReflow();
    });
  }

  function applyViewerBlur(value) {
    viewerBlur = Math.max(0, Math.min(30, Number(value) || 0));
    document.documentElement.style.setProperty('--viewer-blur', viewerBlur + 'px');
    storageSet('stream-viewer-blur', String(viewerBlur));
  }
  function applyEffects(mode) {
    var wasOff = document.documentElement.dataset.effects === 'off';
    effectsMode = mode;
    storageSet('stream-effects', mode);
    syncEffects();
    if (wasOff && bg && document.documentElement.dataset.effects !== 'off') {
      grid.querySelectorAll('.tile[data-hydrated]').forEach(function (tile) { bg.watchTile(tile, tile._item.color); });
    }
  }

  function applyDensity(density) {
    currentDensity = density;
    tileSize = 0;
    document.documentElement.style.removeProperty('--tile-min');
    storageSet('stream-tile-size', '0');
    storageSet('stream-density', density);
    document.documentElement.setAttribute('data-density', density);
    header._paintTileSize?.();
  }
  if (!document.documentElement.hasAttribute('data-density')) document.documentElement.setAttribute('data-density', currentDensity);

  var state = {
    folder: null,
    subfolder: '',
    type: null,
    album: null,
    creator: null,
    dateField: 'created', dateFrom: null, dateTo: null, resolution: 0,
    has: null,
    q: '',
    sort: CONFIG.defaultReverseSort ? 'asc' : 'desc',
    seed: '',
    cursor: null,
    loading: false,
    done: false,
    loadedOnce: false,
    loadToken: 0,
  };

  var foldersReady = Promise.resolve();


  appEl.innerHTML = '';
  var workspace = el('div', { class: 'workspace-shell' });
  var workspaceMain = el('div', { class: 'workspace-main' });
  var galleryTitle = el('h1', { id: 'gallery-title', class: 'visually-hidden' }, 'All media');
  var mediaFilters = new Map();
  var header = el('header', { class: 'header' });
  var grid = el('ul', { class: 'grid gallery-window', id: 'grid' });
  var main = el('main', { 'aria-labelledby': galleryTitle.id });
  main.append(galleryTitle, grid);
  var linksBottom = el('ul', { class: 'links-bottom' });
  var lightbox = buildLightbox();
  var librarySummary = buildLibrarySummary();
  var dashboardModal = buildDashboardModal();

  workspaceMain.append(header, main, librarySummary.root, linksBottom, buildRestoreControls());
  workspace.appendChild(workspaceMain);
  appEl.appendChild(workspace);
  appEl.appendChild(lightbox.root);
  appEl.appendChild(dashboardModal.root);
  window.StreamMediaTrash?.place(appEl);
  window.StreamMediaTrash?.recover(restoreDeletedItem, showToast);

  renderHeader();
  renderBottomLinks();
  entrance?.shell(header);
  window.StreamAmbient?.bindHoverFx(linksBottom);

  function toolbarMediaButton(label, glyph, action) {
    var control = el('button', { type: 'button', class: 'icon-btn control-launcher toolbar-media-filter',
      'data-toolbar-part': 'media', 'aria-label': label, title: label, 'aria-pressed': 'false' }, icon(glyph));
    control.firstElementChild.setAttribute('aria-hidden', 'true');
    control.appendChild(el('span', { class: 'dock-label' }, label));
    control.onclick = action;
    return control;
  }

  function toggleWorkspaceFavorites() {
    state.has = state.has === 'favorite' ? null : 'favorite';
    refreshContainsHighlight();
    resetAndLoad();
  }

  function paintWorkspace() {
    var folders = window.StreamFolders?.choices() || [];
    var current = folders.find(function (folder) { return folder.id === state.folder; });
    galleryTitle.textContent = state.subfolder ? state.subfolder.split('/').at(-1) : current?.name || 'All media';
    mediaFilters.forEach(function (button, kind) {
      button.setAttribute('aria-pressed', String(kind === 'favorite' ? state.has === kind : state.type === kind));
    });
  }


  function buildGalleryControls() {
    function section(label, extraClass) {
      var group = el('section', { class: 'menu-section view-section ' + (extraClass || ''), 'aria-label': label });
      group.appendChild(el('h3', { class: 'menu-label' }, label));
      return group;
    }
    function choice(label, attributes, action) {
      var button = el('button', Object.assign({ type: 'button', class: 'menu-item view-choice' }, attributes || {}));
      button.textContent = label;
      button.addEventListener('click', action);
      return button;
    }
    function selectControl(label, options, value, action) {
      var field = el('label', { class: 'view-field' });
      field.appendChild(el('span', {}, label));
      var select = el('select', { class: 'filter-select', 'aria-label': label });
      options.forEach(function (option) { select.add(new Option(option[1], option[0])); });
      select.value = String(value);
      if (action) select.addEventListener('change', function () { action(select.value); });
      field.appendChild(select);
      return { field: field, control: select };
    }
    function paintChoice(button, selected) {
      button.classList.toggle('selected', selected);
      button.setAttribute('aria-pressed', String(selected));
    }

    var cards = el('div', { class: 'view-card-grid view-panel' });

    var layout = section('Layout');
    var startPage = selectControl('Start page', [], '');
    window.StreamFolders.startControl(startPage.control);
    layout.appendChild(startPage.field);
    var sizeLabel = el('label', { class: 'view-size-label', for: 'view-media-size' });
    sizeLabel.appendChild(el('span', {}, 'Media size'));
    var sizeValue = el('output', { for: 'view-media-size', class: 'view-size-value' });
    sizeLabel.appendChild(sizeValue);
    var sizeSlider = el('input', { id: 'view-media-size', type: 'range', min: String(minimumTileSize), max: String(maximumTileSize), step: String(tileSizeStep), class: 'wide-slider', 'aria-label': 'Media size', title: 'Use + or − in the gallery' });
    header._paintTileSize = function () {
      sizeSlider.value = String(currentTileSize());
      sizeValue.value = sizeSlider.value + ' px';
    };
    header._paintTileSize();
    sizeSlider.addEventListener('input', function () {
      applyTileSize(Number(sizeSlider.value));
    });
    layout.append(sizeLabel, sizeSlider);

    var fitChoices = el('div', { class: 'view-segmented', role: 'group', 'aria-label': 'Media framing' });
    [['contain', 'Whole frame'], ['cover', 'Fill tiles']].forEach(function (option) {
      var button = choice(option[1], { 'data-fit': option[0] }, function () {
        document.documentElement.dataset.mediaFit = option[0]; storageSet('stream-media-fit', option[0]);
        fitChoices.querySelectorAll('button').forEach(function (item) { paintChoice(item, item.dataset.fit === option[0]); });
      });
      paintChoice(button, document.documentElement.dataset.mediaFit === option[0]); fitChoices.appendChild(button);
    });
    layout.appendChild(fitChoices);
    var organicRow = el('div', { class: 'view-organic-row' });
    var randomButton = choice('Randomly enlarge videos', { 'data-random-size': 'on', 'aria-label': 'Randomly enlarge video previews' }, function () {
      if (randomEnabled) uniform(); else randomize();
      paintRandom();
    });
    var reshuffle = choice('Reshuffle', { class: 'view-text-action', 'aria-label': 'Reshuffle enlarged video previews' }, function () { randomize(); paintRandom(); });
    function paintRandom() { paintChoice(randomButton, randomEnabled); reshuffle.disabled = !randomEnabled; }
    paintRandom(); organicRow.append(randomButton, reshuffle); layout.appendChild(organicRow);

    var folderCard = section('Subfolders');
    var previousSort = state.sort === 'folder' ? 'desc' : state.sort;
    var grouping = choice('Browse by folder', {}, function () {
      if (state.sort !== 'folder') previousSort = state.sort;
      chooseSort(state.sort === 'folder' ? previousSort : 'folder');
    });
    var scopeLabel = el('label', { class: 'folder-scope-control' });
    var scopePath = el('span', { class: 'folder-scope-path' });
    var folderSelect = el('select', { class: 'filter-select', 'aria-label': 'Browse subfolders' });
    scopeLabel.append(scopePath, folderSelect);
    folderCard.append(grouping, scopeLabel);
    var pickerScope = null, pickerVisible = false, pickerNext = '', pickerRequest = null;
    function pickerOptions() {
      folderSelect.replaceChildren(new Option('Choose a subfolder…', ''));
      if (state.subfolder) {
        folderSelect.add(new Option('↑ Parent folder', 'parent'));
        folderSelect.add(new Option('↟ Entire library folder', 'root'));
      }
    }
    async function loadChildren() {
      if (pickerRequest || pickerNext === null || !pickerVisible || state.sort !== 'folder') return;
      var request = new AbortController();
      pickerRequest = request;
      folderSelect.disabled = true;
      var params = new URLSearchParams({ subfolder: state.subfolder });
      if (state.folder) params.set('folder', state.folder);
      if (pickerNext) params.set('after', pickerNext);
      try {
        var response = await fetch('/api/folders/children?' + params, { signal: request.signal });
        if (!response.ok) throw Error('Could not load folders');
        var result = await response.json();
        if (pickerRequest !== request) return;
        folderSelect.querySelector('[value="more"]')?.remove();
        result.children.forEach(function (name) { folderSelect.add(new Option(name, 'child:' + name)); });
        pickerNext = result.next;
        if (pickerNext) folderSelect.add(new Option('Show more folders…', 'more'));
        if (folderSelect.options.length === (state.subfolder ? 3 : 1)) folderSelect.options[0].text = 'No deeper folders indexed';
      } catch (_) {
        if (pickerRequest !== request) return;
        folderSelect.querySelector('[value="more"]')?.remove();
        folderSelect.add(new Option('Retry loading folders', 'more'));
      } finally {
        if (pickerRequest === request) { pickerRequest = null; folderSelect.disabled = false; }
      }
    }
    function paintFolderControls() {
      var grouped = state.sort === 'folder';
      paintChoice(grouping, grouped);
      scopeLabel.hidden = !grouped;
      var scope = JSON.stringify([grouped, state.folder, state.subfolder]);
      if (scope === pickerScope) return;
      pickerScope = scope;
      pickerRequest?.abort(); pickerRequest = null; pickerNext = '';
      pickerOptions();
      scopePath.textContent = state.subfolder || 'Entire library folder';
      scopePath.title = scopePath.textContent;
      loadChildren();
    }
    new IntersectionObserver(function (entries) {
      pickerVisible = entries[0].isIntersecting;
      if (pickerVisible && pickerNext === '') loadChildren();
    }).observe(folderCard);
    folderSelect.addEventListener('change', function () {
      var value = folderSelect.value;
      folderSelect.selectedIndex = 0;
      if (value === 'more') { loadChildren(); return; }
      if (value === 'parent') state.subfolder = state.subfolder.split('/').slice(0, -1).join('/');
      else if (value === 'root') state.subfolder = '';
      else if (value.startsWith('child:')) state.subfolder = [state.subfolder, value.slice(6)].filter(Boolean).join('/');
      else return;
      window.scrollTo({ top: 0, behavior: 'instant' });
      resetAndLoad();
    });
    header._paintFolderControls = paintFolderControls;
    paintFolderControls();

    var filters = section('Sorting and filters');
    var typeSelect = el('select', { class: 'filter-select', 'aria-label': 'Filter by type' },
      '<option value="">All</option><option value="photo">Photos</option><option value="video">Videos</option>');
    typeSelect.addEventListener('change', function () {
      state.type = typeSelect.value || null;
      resetAndLoad();
    });
    header._typeSelect = typeSelect;
    var typeField = el('label', { class: 'view-field' });
    typeField.append(el('span', {}, 'Media type'), typeSelect);
    filters.appendChild(typeField);

    var albumSelect = el('select', { class: 'filter-select', 'aria-label': 'Filter by album', style: 'display:none' });
    albumSelect.addEventListener('change', function () {
      state.album = albumSelect.value || null;
      resetAndLoad();
    });
    filters.appendChild(albumSelect);
    header._albumSelect = albumSelect;

    var creatorSelect = el('select', { class: 'filter-select', 'aria-label': 'Filter by creator', style: 'display:none' });
    creatorSelect.addEventListener('change', function () {
      state.creator = creatorSelect.value || null;
      resetAndLoad();
    });
    filters.appendChild(creatorSelect);
    header._creatorSelect = creatorSelect;


    var sortOptions = [['desc', 'Newest first'], ['asc', 'Oldest first'], ['name-asc', 'Name A–Z'], ['name-desc', 'Name Z–A'], ['random', 'Shuffle'], ['creator', 'All media · artist A–Z']];
    sortOptions.push(['folder', 'Folder path']);
    if (isAdmin) sortOptions.push(['recommended', 'Recommended'], ['recent', 'Recently opened'], ['continue', 'Continue watching'], ['less-seen', 'Less-seen shuffle']);
    function chooseSort(value) {
      if (value === 'random') return shuffleLibrary();
      if (value === 'less-seen' || value === 'recommended') state.seed = window.StreamActivity.uuid();
      if (value === 'continue') { state.type = 'video'; header._typeSelect.value = 'video'; }
      if (value === 'creator') clearGalleryFilters();
      state.sort = value; markSortSelected(); resetAndLoad();
    }
    var order = selectControl('Sort order', sortOptions, state.sort, chooseSort);
    var rerank = choice('Refresh recommendations', { class: 'view-text-action' }, function () { chooseSort('recommended'); });
    if (CONFIG.allowOrderSortChange) filters.append(order.field, rerank);
    var containsChoices = el('div', { class: 'view-filter-choices' });
    [['', 'All media'], ['favorite', '★ Favorites'], ['pinned', 'Pinned (legacy view)'], ['bookmarked', 'Bookmarks (legacy view)'], ['face', 'Faces'], ['cat', 'Pets'], ['text', 'Text']].forEach(function (option) {
      var button = choice(option[1], { 'data-has': option[0] }, function () {
        state.has = option[0] || null; refreshContainsHighlight(); resetAndLoad();
      });
      if (option[0] === 'pinned' || option[0] === 'bookmarked') button.dataset.legacyFilter = 'true';
      paintContainsChoice(button);
      containsChoices.appendChild(button);
    });
    containsChoices.setAttribute('role', 'group');
    containsChoices.setAttribute('aria-label', 'Show only');
    filters.appendChild(containsChoices);
    header._containsSection = containsChoices;

    var previews = section('Video previews', 'view-preview-section');
    var pauseAll = choice('Autoplay previews', { 'data-preview-toggle': '1' }, setPreviewPlayback);
    var previewState = el('span', { class: 'view-value' });
    pauseAll.appendChild(previewState);
    function paintPreviews() { paintChoice(pauseAll, autoplayEnabled); previewState.textContent = autoplayEnabled ? 'Playing' : 'Paused'; }
    header._paintPreviews = paintPreviews;
    var lite = choice('Lightweight gallery', {}, function () {
      lightweightGallery = !lightweightGallery;
      storageSet('stream-lightweight', lightweightGallery ? '1' : '0');
      syncEffects();
      cancelPreviewReadiness();
      previewController.clear();
      grid.querySelectorAll('.tile[data-hydrated]').forEach(function (tile) {
        dehydrateTile(tile, true);
        hydrateTile(tile);
      });
      paintLightweight();
    });
    function paintLightweight() {
      paintChoice(lite, lightweightGallery);
      source.control.disabled = lightweightGallery;
      source.control.value = currentPreviewSource();
    }
    var previewChoices = el('div', { class: 'view-action-row' });
    var hoverZoom = storageGet('stream-hover-zoom', '0') === '1';
    document.documentElement.toggleAttribute('data-hover-zoom', hoverZoom);
    var hover = choice('Hover enlargement', {}, function () {
      hoverZoom = !hoverZoom;
      storageSet('stream-hover-zoom', hoverZoom ? '1' : '0');
      document.documentElement.toggleAttribute('data-hover-zoom', hoverZoom);
      paintChoice(hover, hoverZoom);
    });
    paintChoice(hover, hoverZoom);
    paintPreviews(); previewChoices.append(pauseAll, lite, hover); previews.appendChild(previewChoices);

    var dates = section('Dates and resolution');
    var dateField = selectControl('Date filter field', [['created', 'Media created/taken'], ['imported', 'Imported into Stream']], state.dateField, function (value) { state.dateField = value; resetAndLoad(); });
    var from = el('input', { type: 'date', class: 'menu-date', 'aria-label': 'From date', value: state.dateFrom || '' });
    var to = el('input', { type: 'date', class: 'menu-date', 'aria-label': 'To date', value: state.dateTo || '' });
    from.addEventListener('change', function () { state.dateFrom = from.value || null; resetAndLoad(); });
    to.addEventListener('change', function () { state.dateTo = to.value || null; resetAndLoad(); });
    var dateRange = el('div', { class: 'view-date-range' });
    var fromLabel = el('label', { class: 'view-field' }); fromLabel.append(el('span', {}, 'From'), from);
    var toLabel = el('label', { class: 'view-field' }); toLabel.append(el('span', {}, 'To'), to);
    dateRange.append(fromLabel, toLabel);
    var resolution = selectControl('Minimum resolution', [['0', 'Any resolution'], ['720', '720p+'], ['1080', '1080p+'], ['2160', '4K+']], state.resolution, function (value) { state.resolution = Number(value); resetAndLoad(); });
    dates.append(dateField.field, dateRange, resolution.field);
    filters.appendChild(dates);
    dates.className = 'view-secondary-fields';

    var playback = previews;
    var previewCounts = Array.from(new Set([1, 2, 4, 8, 12, 16, 24, 32, 48, 64, previewCount])).sort(function (a, b) { return a - b; });
    var maxPreview = selectControl('Simultaneous previews', previewCounts.map(function (count) { return [count, String(count)]; }), previewCount, function (value) {
      previewCount = Number(value);
      storageSet(previewCountKey, String(previewCount));
      previewController.refill();
      schedulePreviewReadiness(60);
    });
    var source = selectControl('Preview source', [['preview', 'Optimized'], ['original', 'Original']], previewSource, function (value) { previewSource = value; storageSet('stream-preview-source', value); resetAndLoad(); });
    paintLightweight();
    var saver = choice('Data saver', { 'data-saver-toggle': '1', title: 'Reduces autoplay and loads images later. Reloads this page.' }, function () {
      dataSaverMode = !dataSaverMode; storageSet('stream-data-saver', dataSaverMode ? '1' : '0'); location.reload();
    });
    paintChoice(saver, dataSaverMode);
    var memory = selectControl('Browser preview memory', previewMemoryChoices, previewMemoryMiB, function (value) {
      previewMemoryMiB = Number(value);
      storageSet('stream-preview-memory-mib', value);
      previewMemory.setBudget(previewMemoryMiB * 1024 ** 2);
    });
    var diagnose = choice('Check playback smoothness', {}, function () {
      window.StreamSettings.dismissThen(function () { window.StreamDiagnostics.open({
        videos: function () { return Array.from(runningPreviews).map(function (tile) { return tile._video; }).filter(Boolean).slice(0, 4); },
        previewLimit: dataSaverMode ? 0 : previewCount,
        previewStats: function () {
          return Object.assign(previewController.stats(), { tabMemory: Object.assign({ enabled: previewMemoryMiB > 0 }, previewMemory.stats()) });
        },
        effects: document.documentElement.dataset.effects,
        lightweight: lightweightGallery,
        previewSource: currentPreviewSource()
      }); });
    });
    var playbackControls = el('div', { class: 'view-date-range' });
    playbackControls.append(source.field, maxPreview.field, memory.field);
    var playbackActions = el('div', { class: 'view-action-row' });
    playbackActions.append(saver, diagnose);
    playback.append(playbackControls, playbackActions);

    var saved = section('Saved views');
    var viewName = el('input', { type: 'text', class: 'menu-date', maxlength: '50', placeholder: 'Name this view', 'aria-label': 'Saved view name' });
    var savedSelect = el('select', { class: 'filter-select', 'aria-label': 'Saved views' });
    var savedViews = []; try { savedViews = JSON.parse(storageGet('stream-saved-filters', '[]')); if (!Array.isArray(savedViews)) savedViews = []; } catch (_) {}
    savedViews = savedViews.slice(0, 20).filter(function (view) { return view && typeof view.name === 'string' && view.filters && typeof view.filters === 'object'; });
    var savedKeys = ['type', 'album', 'creator', 'dateField', 'dateFrom', 'dateTo', 'resolution', 'has', 'q', 'sort', 'seed', 'subfolder'];
    function paintSaved() { savedSelect.replaceChildren(new Option('Choose a saved view', '')); savedViews.forEach(function (view, index) { savedSelect.add(new Option(view.name, String(index))); }); }
    savedSelect.addEventListener('change', function () {
      if (savedSelect.value === '') return; var view = savedViews[Number(savedSelect.value)]; if (!view) return;
      savedKeys.forEach(function (key) { if (Object.hasOwn(view.filters, key)) state[key] = view.filters[key]; });
      if (state.sort === 'recommended') state.seed = window.StreamActivity.uuid();
      state.subfolder = (view.folder || '') === (state.folder || '') ? view.filters.subfolder || '' : '';
      header._albumSelect.value = state.album || ''; header._creatorSelect.value = state.creator || '';
      header._typeSelect.value = state.type || '';
      var search = header.querySelector('input[type=search]'); if (search) search.value = state.q || '';
      from.value = state.dateFrom || ''; to.value = state.dateTo || ''; dateField.control.value = state.dateField || 'created'; resolution.control.value = String(state.resolution || 0);
      markSortSelected(); refreshContainsHighlight(); resetAndLoad(); showToast('Saved view applied');
    });
    var saveView = choice('Save', {}, function () {
      var name = viewName.value.trim(); if (!name) { viewName.focus(); return; }
      var filters = {}; savedKeys.forEach(function (key) { filters[key] = state[key]; });
      savedViews = savedViews.filter(function (view) { return view.name !== name; }); savedViews.unshift({ name: name, folder: state.folder, filters: filters }); savedViews = savedViews.slice(0, 20);
      storageSet('stream-saved-filters', JSON.stringify(savedViews)); paintSaved(); showToast('View saved on this browser');
    });
    var removeView = choice('Remove', { 'aria-label': 'Remove selected saved view' }, function () {
      if (savedSelect.value === '') return; savedViews.splice(Number(savedSelect.value), 1); storageSet('stream-saved-filters', JSON.stringify(savedViews)); paintSaved();
    });
    var savedFields = el('div', { class: 'view-saved-fields' });
    savedFields.append(viewName, saveView, savedSelect, removeView);
    saved.appendChild(savedFields);
    paintSaved();

    var quick = section('Pin to toolbar');
    var pins = el('div', { class: 'view-action-row' });
    quick.appendChild(pins);
    [['shuffle', 'Shuffle'], ['best', 'Favorites'], ['previews', 'Pause previews']].forEach(function (entry) {
      var button = choice(entry[1], { 'aria-label': 'Pin ' + entry[1] + ' to toolbar' }, function () {
        var index = pinnedActions.indexOf(entry[0]); if (index < 0) pinnedActions.push(entry[0]); else pinnedActions.splice(index, 1);
        storageSet('stream-pinned-actions', JSON.stringify(pinnedActions)); paintChoice(button, pinnedActions.includes(entry[0])); renderQuickActions();
      });
      paintChoice(button, pinnedActions.includes(entry[0])); pins.appendChild(button);
    });
    var layoutColumn = el('div', { class: 'compact-column' });
    var filterColumn = el('div', { class: 'compact-column' });
    var appearanceSlot = el('div');
    layoutColumn.append(layout, appearanceSlot, saved);
    filterColumn.append(filters, folderCard);
    cards.append(layoutColumn, filterColumn);
    header._appearanceSlot = appearanceSlot;
    header._toolbarOptions = quick;

    function markSortSelected() {
      order.control.value = state.sort;
      rerank.hidden = state.sort !== 'recommended';
    }
    markSortSelected(); refreshContainsHighlight();

    header._galleryCards = cards;
    header._previewCard = previews;
    header._paintGalleryControls = function () { markSortSelected(); paintPreviews(); paintRandom(); header._paintTileSize(); };
  }

  function mountGalleryControls(galleryPane, playbackPane, appearance) {
    header._paintGalleryControls();
    galleryPane.appendChild(header._galleryCards);
    header._appearanceSlot.replaceChildren(appearance);
    appearance.appendChild(header._toolbarOptions);
    header._toolbarOptions.className = 'view-secondary-fields';
    playbackPane.appendChild(header._previewCard);
  }

  function clearGalleryFilters(){
    state.type=state.album=state.creator=state.has=state.dateFrom=state.dateTo=null;state.q='';state.resolution=0;
    if(header._albumSelect)header._albumSelect.value='';if(header._creatorSelect)header._creatorSelect.value='';
    header._galleryCards.querySelectorAll('input[type="date"]').forEach(function(input){input.value='';});
    header._typeSelect.value='';
    header._galleryCards.querySelector('[aria-label="Minimum resolution"]').value='0';
    var search=header.querySelector('input[type="search"]');if(search)search.value='';refreshContainsHighlight();
  }
  function remeasureAndReflow(place) {
    measureColumns();
    Array.prototype.forEach.call(grid.querySelectorAll('.tile'), function (tile) {
      if (tile._item) applySpan(tile, tile._item);
    });
    galleryWindow?.resize(place);
  }


  function buildSearch() {
    var wrap = el('div', { class: 'search-wrap' });
    wrap.dataset.toolbarPart = 'search';
    var toggle = el('button', { class: 'icon-btn control-launcher', title: 'Search', 'aria-label': 'Search' }, icon('search'));
    toggle.appendChild(el('span', { class: 'dock-label dock-search-label' }, 'Search'));
    var input = el('input', {
      type: 'search', class: 'toolbar-search-input', placeholder: 'Search filenames and text in photos…',
      'aria-label': 'Search photos and videos',
    });

    var debounceTimer = null;
    input.addEventListener('input', function () {
      toggle.classList.toggle('is-filtering', Boolean(input.value.trim()));
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(function () {
        state.q = input.value.trim();
        resetAndLoad();
      }, 350);
    });
    input.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && input.value) {
        input.value = '';
        input.dispatchEvent(new Event('input'));
      }
    });
    wrap.appendChild(toggle);
    var panel = el('div', { class: 'toolbar-search-panel', id: 'toolbar-search-panel' });
    panel.appendChild(input);
    var morph = window.StreamMorph.disclosure(toggle, panel, 344, function () { input.focus({ preventScroll: true }); });
    morph.surface.appendChild(panel);
    panel.classList.add('morph-pane');
    return wrap;
  }

  function setPreviewPlayback() {
    if (dataSaverMode) { showToast('Turn off Data saver to play gallery previews.'); return; }
    autoplayEnabled = !autoplayEnabled;
    if (!autoplayEnabled) { cancelPreviewReadiness(); previewController.suspend(); }
    else refillPreviews();
    header._paintPreviews?.();
    header._paintDockPreview?.();
    window.StreamMorph?.feedback(header.querySelector('[data-toolbar-part="previews"]'));
    showToast(autoplayEnabled ? 'Previews playing' : 'Previews paused');
  }

  function toolbarVolume() {
    var details = el('div', { class: 'dock-volume', 'data-toolbar-part': 'volume' });
    var trigger = el('button', { type: 'button', class: 'icon-btn control-launcher', 'aria-label': 'Player volume' }, icon('volume'));
    trigger.appendChild(el('span', { class: 'dock-label' }, 'Volume'));
    var panel = el('div', { class: 'toolbar-volume-panel', id: 'toolbar-volume-panel' });
    var label = el('label', {}, 'Player volume');
    var slider = el('input', { type: 'range', min: '0', max: '100', step: '1' });
    var mute = el('button', { type: 'button' });
    label.appendChild(slider);
    panel.append(label, mute);
    details.append(trigger);

    function paint() {
      slider.value = String(Math.round(playerAudio.volume * 100));
      mute.textContent = playerAudio.muted ? 'Unmute' : 'Mute';
      trigger.classList.toggle('is-muted', playerAudio.muted);
    }
    slider.oninput = function () { setPlayerAudio(Number(slider.value) / 100, false); };
    mute.onclick = togglePlayerMute;
    window.StreamMorph.disclosure(trigger, panel, 228, paint);
    header._paintPlayerVolume = paint;
    paint();
    return details;
  }

  function brandMark() {
    return el('span', { class: 'reference-mark', 'aria-hidden': 'true' },
      '<svg viewBox="0 0 28 28" fill="none"><path d="M5 4.8C5 3.3 6.6 2.4 7.9 3.1l15.8 9.2a2 2 0 0 1 0 3.4L7.9 25C6.6 25.7 5 24.8 5 23.3V4.8Z" stroke="currentColor" stroke-width="3.4"/><path class="brand-play" d="M9 9.3v9.4l8-4.7-8-4.7Z" fill="currentColor"/><path class="brand-pause" d="M10 10v8m4-8v8" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg>');
  }

  function renderHeader() {
    var title = el('div', { class: 'header-title' });
    title.textContent = 'Folders';

    var brand = el('button', { type: 'button', class: 'reference-brand', 'data-toolbar-part': 'previews' });
    brand.append(brandMark());
    header._paintDockPreview = function () {
      var action = autoplayEnabled ? 'Pause previews' : 'Play previews';
      brand.toggleAttribute('data-playing', autoplayEnabled);
      brand.setAttribute('aria-label', action);
      brand.title = action;
    };
    header._paintDockPreview();
    brand.onclick = setPreviewPlayback;
    var nav = el('nav', { class: 'reference-nav', 'aria-label': 'VidStream' });
    nav.appendChild(title);

    var controls = el('div', { class: 'header-controls' });
    var utilities = el('div', { class: 'reference-utilities' });

    [['photo', 'Photos'], ['video', 'Videos'], ['favorite', 'Favorites']].forEach(function (entry) {
      var kind = entry[0];
      var filter = toolbarMediaButton(entry[1], kind === 'favorite' ? 'star' : kind, function () {
        if (kind === 'favorite') { toggleWorkspaceFavorites(); return; }
        state.type = state.type === kind ? null : kind;
        header._typeSelect.value = state.type || '';
        resetAndLoad();
      });
      mediaFilters.set(kind, filter);
      controls.appendChild(filter);
    });

    controls.appendChild(buildSearch());
    controls.appendChild(toolbarVolume());

    buildGalleryControls();
    function menuButton(label, glyph, menu, open, parent = controls) {
      var control = el('button', { type: 'button', class: 'icon-btn control-launcher',
        title: label === 'Settings' ? 'Settings (/)' : label, 'aria-label': label,
        'aria-haspopup': 'dialog', 'aria-controls': 'stream-' + menu, 'aria-expanded': 'false', 'data-menu': menu, 'data-toolbar-part': menu }, icon(glyph));
      control.appendChild(el('span', { class: 'dock-label' }, label));
      control.onclick = open;
      parent.appendChild(control);
      window.StreamMorph.mount(control);
    }
    menuButton('Options', 'sliders', 'options', function (event) { window.StreamSettings.open('gallery', event.currentTarget); });
    header._quickActions = el('div', { class: 'quick-actions', 'aria-label': 'Pinned quick actions' });
    controls.appendChild(header._quickActions);
    renderQuickActions();

    header.append(brand, nav, controls, utilities);
    if (window.StreamFolders) {
      foldersReady = window.StreamFolders.mount(title, INITIAL_ITEM ? INITIAL_ITEM.album || '' : undefined);
      title.querySelector('.folder-trigger')?.appendChild(el('span', { class: 'reference-library-label', 'aria-hidden': 'true' }, 'Library'));
    }
    window.StreamNodes?.mount(header);
    var nodeSwitcher = header.querySelector('.node-switcher');
    if (nodeSwitcher) nav.appendChild(nodeSwitcher);

    if (isAdmin) {
      var dashboardBtn = el('button', { class: 'icon-btn control-launcher header-dashboard', title: 'Operations dashboard', 'aria-label': 'Library dashboard', 'aria-expanded': 'false', 'aria-controls': 'stream-dashboard' }, icon('pulse'));
      dashboardBtn.dataset.toolbarPart = 'dashboard';
      dashboardBtn.appendChild(el('span', { class: 'dock-label' }, 'Operations'));
      dashboardBtn.addEventListener('click', function () { dashboardModal.open(null, dashboardBtn); });
      nav.appendChild(dashboardBtn);
      var notices = el('button', { type: 'button', class: 'icon-btn control-launcher reference-notifications', title: 'Notifications', 'aria-label': 'Notifications', 'data-toolbar-part': 'dashboard', 'aria-expanded': 'false', 'aria-controls': 'stream-dashboard' }, icon('bell'));
      notices.appendChild(el('span', { class: 'dashboard-issue-badge', 'data-issue-count': '', hidden: '' }));
      notices.onclick = function () { dashboardModal.open('notifications', notices); };
      controls.appendChild(notices);
    }
    menuButton('Settings', 'settings', 'settings', window.StreamSettings.open, utilities);
    var keys = el('button', { type: 'button', class: 'icon-btn control-launcher shortcut-launcher',
      'aria-label': 'Keyboard shortcuts', title: 'Keyboard shortcuts', 'data-toolbar-part': 'settings' });
    keys.appendChild(el('span', { 'aria-hidden': 'true', class: 'wasd-mark' }, 'WASD'));
    keys.onclick = function (event) { window.StreamSettings.open('shortcuts', event.currentTarget); };
    controls.appendChild(keys);
    window.StreamMorph.mount(keys);
    window.StreamDock.mount(header, function (origin) { window.StreamSettings.open('toolbar', origin); });
  }


  function renderQuickActions() {
    if(!header._quickActions)return;header._quickActions.replaceChildren();
    [['shuffle','Shuffle'],['best','Favorites'],['previews','Pause / resume previews']].forEach(function(entry){
      if(!pinnedActions.includes(entry[0]))return;var button=el('button',{type:'button',class:'quick-action'},entry[1]);
      button.onclick=function(){if(entry[0]==='shuffle'){shuffleLibrary();}else if(entry[0]==='best'){state.has=state.has==='favorite'?null:'favorite';refreshContainsHighlight();resetAndLoad();}else setPreviewPlayback();};
      header._quickActions.appendChild(button);
    });
  }

  function plural(n, word) { return n.toLocaleString() + ' ' + word + (n === 1 ? '' : 's'); }

  function buildStatusReveal(content, label) {
    return el('button', { type: 'button', class: 'status-dock-reveal', 'aria-label': 'Show ' + label,
      'aria-controls': content.id, 'aria-expanded': 'false', title: 'Show ' + label });
  }

  function bindStatusDock(root, content, reveal, label) {
    var pinned = false, hovered = false, ignoreHover = false, leaveTimer;
    function containsStatus(target) {
      return target instanceof Node && (reveal.contains(target) || content.contains(target));
    }
    function render() {
      var auto = root.dataset.mode === 'auto';
      var open = auto && (pinned || hovered || content.contains(document.activeElement));
      root.toggleAttribute('data-revealed', open);
      content.inert = auto && !open;
      reveal.setAttribute('aria-expanded', String(open));
      reveal.setAttribute('aria-label', (open ? 'Hide ' : 'Show ') + label);
      reveal.title = reveal.getAttribute('aria-label');
    }
    function collapse() {
      clearTimeout(leaveTimer);
      pinned = hovered = false;
      if (root.dataset.mode === 'auto' && content.contains(document.activeElement)) reveal.focus({ preventScroll: true });
      render();
    }
    function show() {
      pinned = true;
      render();
      reveal.focus({ preventScroll: true });
    }
    reveal.onclick = function () {
      if (pinned || content.contains(document.activeElement)) {
        ignoreHover = hovered;
        collapse();
      } else {
        pinned = true;
        render();
      }
    };
    root.addEventListener('pointerover', function (event) {
      if (root.dataset.mode !== 'auto' || event.pointerType !== 'mouse' || !containsStatus(event.target)) return;
      clearTimeout(leaveTimer);
      if (!ignoreHover) { hovered = true; render(); }
    });
    root.addEventListener('pointerout', function (event) {
      if (event.pointerType !== 'mouse' || !containsStatus(event.target) || containsStatus(event.relatedTarget)) return;
      leaveTimer = setTimeout(function () { ignoreHover = hovered = false; render(); }, 130);
    });
    root.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape' || !root.hasAttribute('data-revealed') ||
          fullscreenElement() || viewerVideo()?.webkitDisplayingFullscreen) return;
      event.preventDefault();
      event.stopPropagation();
      ignoreHover = hovered && (reveal.matches(':hover') || content.matches(':hover'));
      collapse();
      reveal.focus({ preventScroll: true });
    });
    root.addEventListener('focusin', render);
    root.addEventListener('focusout', function (event) {
      if (root.contains(event.relatedTarget)) return;
      setTimeout(function () {
        if (!root.contains(document.activeElement)) pinned = false;
        render();
      }, 0);
    });
    document.addEventListener('pointerdown', function (event) {
      if (!root.hasAttribute('data-revealed') || root.contains(event.target)) return;
      collapse();
    });
    function setMode(mode) {
      root.dataset.mode = mode;
      ignoreHover = false;
      if (mode === 'fixed' && document.activeElement === reveal) {
        content.inert = false;
        content.querySelector('[tabindex="0"]')?.focus({ preventScroll: true });
      }
      collapse();
    }
    setMode(statusDockMode);
    return { setMode: setMode, collapse: collapse, show: show };
  }

  function buildLibrarySummary() {
    var root = el('div', { class: 'status-dock' });
    var surface = el('div', { class: 'status-dock-surface', id: 'gallery-status', role: 'group', 'aria-label': 'Library status' });
    var reveal = buildStatusReveal(surface, 'library status');
    var counts = el('div', { class: 'status-dock-items status-dock-counts', role: 'group', 'aria-label': 'Library totals', tabindex: '0' });
    var activity = el('div', { class: 'status-dock-items status-dock-activity', role: 'group', 'aria-label': 'Library activity', tabindex: '0' });
    root.hidden = true;
    surface.append(counts, activity);
    root.append(reveal, surface);
    var dock = bindStatusDock(root, surface, reveal, 'library status');
    return { root: root, surface: surface, counts: counts, activity: activity, dock: dock, last: '' };
  }

  function setStatusDock(mode) {
    statusDockMode = mode === 'auto' ? 'auto' : 'fixed';
    storageSet('stream-status-dock', statusDockMode);
    librarySummary.dock.setMode(statusDockMode);
    lightbox.statusDock.setMode(statusDockMode);
  }

  function placeStatusDock(inViewer) {
    var summary = librarySummary;
    var target = inViewer ? lightbox.statusLeft : summary.surface;
    if (summary.counts.parentElement === target) return;
    if (inViewer) {
      lightbox.statusLeft.prepend(summary.counts);
      lightbox.statusRight.prepend(summary.activity);
      summary.dock.collapse();
    } else {
      summary.surface.append(summary.counts, summary.activity);
      lightbox.statusDock.collapse();
    }
  }

  function renderLibrarySummary() {
    var s = libraryStatus && libraryStatus.stats;
    if (!s) return;
    var preview = previewWorkSummary(libraryStatus?.previewPreparation);
    var scanning = libraryStatus.scanning || libraryStatus.queued?.length;
    var scanLabel = scanning ? scanDescription(libraryStatus)
      : libraryStatus.lastScan && isAdmin ? 'Last scan ' + (libraryStatus.lastScan.durationMs / 1000).toFixed(1) + 's' : '';
    var fields = [s.photoCount, s.videoCount, s.unsupportedCount, s.unreadableDirectoryCount, s.failedCount,
      s.total, preview?.label, Boolean(scanning), scanLabel, galleryRefreshSuggested];
    var signature = JSON.stringify(fields);
    if (librarySummary.last === signature) return;
    librarySummary.last = signature;
    librarySummary.root.hidden = false;
    librarySummary.root.toggleAttribute('data-working', Boolean(preview || scanning));
    var counts = document.createDocumentFragment();
    var activity = document.createDocumentFragment();
    counts.append(el('span', {}, plural(s.photoCount, 'photo')), el('span', {}, plural(s.videoCount, 'video')));
    counts.appendChild(el('strong', {}, s.total.toLocaleString() + ' total'));
    if (preview) {
      var previewButton = el('button', { type: 'button', class: 'status-dock-live', 'data-status-action': 'previews' }, preview.label);
      previewButton.onclick = function () { dashboardModal.open(); };
      activity.appendChild(previewButton);
    }
    if (scanning) {
      var scanButton = el('button', { type: 'button', class: 'status-dock-live', title: 'Open live scan activity', 'data-status-action': 'scan' }, scanLabel);
      scanButton.addEventListener('click', function () { dashboardModal.open('scan'); });
      activity.appendChild(scanButton);
    } else if (isAdmin) {
      var operations = el('button', { type: 'button', title: 'Open Operations', 'data-status-action': 'scan' }, scanLabel || 'Operations');
      operations.onclick = function () { dashboardModal.open(); };
      activity.appendChild(operations);
    }
    if (s.unsupportedCount > 0) {
      var u = el('button', { type: 'button', title: 'See which files were not imported', 'data-status-action': 'unsupported' }, s.unsupportedCount.toLocaleString() + ' unsupported');
      u.addEventListener('click', function () { dashboardModal.open('issues'); });
      activity.appendChild(u);
    }
    if (s.unreadableDirectoryCount > 0) {
      var dirButton = el('button', { type: 'button', title: 'Some folders could not be read', 'data-status-action': 'offline' },
        s.unreadableDirectoryCount.toLocaleString() + ' offline folders');
      dirButton.addEventListener('click', function () { dashboardModal.open('issues'); });
      activity.appendChild(dirButton);
    }
    if (s.failedCount > 0) {
      var f = el('button', { type: 'button', title: 'See which files could not be read', 'data-status-action': 'unreadable' }, s.failedCount.toLocaleString() + ' unreadable');
      f.addEventListener('click', function () { dashboardModal.open('repairs'); });
      activity.appendChild(f);
    }
    if (galleryRefreshSuggested) {
      var refresh = el('button', { type: 'button', 'data-status-action': 'refresh' }, 'Refresh gallery');
      refresh.addEventListener('click', function () { resetAndLoad(); });
      activity.appendChild(refresh);
    }
    var focusedAction = librarySummary.activity.contains(document.activeElement) && document.activeElement.dataset.statusAction;
    librarySummary.counts.replaceChildren(counts);
    librarySummary.activity.replaceChildren(activity);
    if (focusedAction) {
      (librarySummary.activity.querySelector('[data-status-action="' + focusedAction + '"]') ||
        librarySummary.activity.firstElementChild || librarySummary.counts).focus({ preventScroll: true });
    }
  }

  function previewWorkSummary(job) {
    if (!job) return null;
    var complete = (job.prepared || 0) + (job.reused || 0) + (job.deferred || 0) + (job.failed || 0);
    if (job.running && job.totalVideos > 0) {
      return { label: 'Preparing previews · ' + Math.min(complete, job.totalVideos).toLocaleString() + ' / ' + job.totalVideos.toLocaleString(), value: complete, total: job.totalVideos };
    }
    if (job.phase === 'waiting' && job.nextRetryAt && (job.failed || job.deferred)) return { label: 'Preview preparation waiting to retry', paused: true };
    if (job.failed) return { label: plural(job.failed, 'preview error'), paused: true };
    return null;
  }

  var stopStatsSampling = null;
  function renderVideoStats(sample) {
    var video = viewerVideo();
    if (!lb.open || !videoStatsEnabled || !video || !lb.item) return;
    var tech = lb.item.info?.tech || {};
    var compatible = video.dataset.sourceKind === 'compatible';
    var sourceFps = tech.frameRate;
    var dimensions = sample.width && sample.height ? sample.width + '×' + sample.height : 'loading';
    var viewport = Math.round(video.clientWidth) + '×' + Math.round(video.clientHeight);
    lightbox.sourceStats.textContent = [
      dimensions + ' source', viewport + ' viewport', sourceFps && Number(sourceFps).toFixed(2) + ' source fps',
      sample.fps === null ? 'Playback fps pending' : sample.fps.toFixed(1) + ' ' + sample.fpsKind + ' fps',
    ].filter(Boolean).join(' · ');
    lightbox.playbackStats.textContent = [
      sample.total === null || sample.dropped === null ? 'Frame counters unavailable' : sample.dropped.toLocaleString() + ' dropped / ' + sample.total.toLocaleString() + ' frames',
      sample.bufferedSeconds.toFixed(1) + 's buffered', sample.rate.toFixed(2) + '×', sample.state,
      compatible ? 'Compatible copy · H.264' : [tech.videoCodec, tech.audioCodec, 'Original'].filter(Boolean).join(' · '),
    ].join(' · ');
  }
  function stopVideoStats() {
    if (stopStatsSampling) { stopStatsSampling(); stopStatsSampling = null; }
    lightbox.statsBtn.classList.remove('active');
    lightbox.statsBtn.setAttribute('aria-pressed', 'false');
    lightbox.footer.classList.remove('has-playback-stats');
  }
  function startVideoStats() {
    if (stopStatsSampling) { stopStatsSampling(); stopStatsSampling = null; }
    var video = viewerVideo();
    var active = Boolean(lb.open && videoStatsEnabled && video);
    lightbox.statsBtn.classList.toggle('active', active);
    lightbox.statsBtn.setAttribute('aria-pressed', String(active));
    if (!active) { stopVideoStats(); return; }
    lightbox.footer.classList.add('has-playback-stats');
    stopStatsSampling = window.StreamPlayerStats.start(video, renderVideoStats);
  }
  function setVideoStatsEnabled(enabled) {
    videoStatsEnabled = Boolean(enabled);
    storageSet('stream-video-stats', videoStatsEnabled ? '1' : '0');
    if (videoStatsEnabled) startVideoStats(); else stopVideoStats();
  }

  function scanDescription(data) {
    var progress = data.progress;
    if (!progress) return data.queued?.length ? 'Scan queued' : data.scanning ? 'Starting scan…' : 'No scan running';
    var names = { discovering: 'Discovering', checking: 'Checking', processing: 'Importing', reconciling: 'Reconciling' };
    var phase = names[progress.phase] || 'Scanning';
    var count = function (n) { return Number(n || 0).toLocaleString(); };
    if (progress.pauseState === 'paused') phase = 'Paused · ' + phase;
    if (progress.pauseState === 'pausing') phase = 'Pausing · ' + phase;
    if (progress.folder) phase += ' ' + progress.folder;
    if (progress.phase === 'discovering') return phase + ' · ' + count(progress.discovered) + ' media found';
    if (progress.phase === 'checking') return phase + ' · ' + count(progress.examined) + ' / ' + count(progress.discovered) + ' checked';
    if (progress.phase === 'processing') return phase + ' · ' + count(progress.processed) + ' / ' + count(progress.discovered) + ' processed';
    if (progress.phase === 'reconciling') return phase + ' · ' + count(progress.reconciled) + ' checked';
    return phase;
  }

  var libraryStatusRequest;
  function fetchLibraryStatus() {
    if (libraryStatusRequest || document.hidden) return libraryStatusRequest;
    var previous = libraryStatus;
    libraryStatusRequest = fetch('/api/library-status')
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data) return;
        libraryStatus = data;
        window.StreamLibraryTools.updateLibraryStatus(data);
        window.StreamFolders?.updateScanStatus(data);
        var activePath = window.StreamFolders?.selectedPath() || '';
        var scannedPath = data.lastScan?.folder;
        var relevant = !activePath || !scannedPath || activePath === scannedPath ||
          activePath.startsWith(scannedPath + '/') || scannedPath.startsWith(activePath + '/');
        var finished = previous && data.lastScan?.at && previous.lastScan?.at !== data.lastScan.at && relevant;
        var hasTiles = Boolean(grid.querySelector('.tile'));
        var progress = data.progress;
        var importingHere = !activePath || !progress?.folder || progress.folder === activePath ||
          activePath.startsWith(progress.folder + '/') || progress.folder.startsWith(activePath + '/');
        var firstItemsReady = data.scanning && importingHere && progress?.processed > 0 &&
          progress.processed !== previous?.progress?.processed && state.loadedOnce && !state.loading && !hasTiles;
        if (!lb.open && !restoreTask && !document.hidden && (firstItemsReady || (finished && !hasTiles))) resetAndLoad();
        if (finished && hasTiles && (data.lastScan.added || data.lastScan.updated || data.lastScan.removed)) galleryRefreshSuggested = true;
        renderLibrarySummary();
      })
      .catch(function () {})
      .finally(function () { libraryStatusRequest = null; });
    return libraryStatusRequest;
  }

  async function queueLibraryScan(button, force, folder) {
    button.disabled = true;
    try {
      var response = await fetch('/api/rescan', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ force: force, folder: folder || undefined })
      });
      var result = await response.json();
      if (!response.ok) throw Error(result.error || result.reason || 'Scan could not start.');
      showToast(result.queued ? 'Library scan queued' : 'Library scan started');
      fetchLibraryStatus();
      return true;
    } catch (error) { showToast(error.message, 'error'); }
    finally { button.disabled = false; }
  }

  var pendingPreviewRequest, pendingPreviewTimer, pendingPreviewAt = Infinity;
  var previewReadinessCooldown = 1200;
  function schedulePreviewReadiness(delay) {
    var when = performance.now() + delay;
    if (pendingPreviewRequest || when >= pendingPreviewAt) return;
    clearTimeout(pendingPreviewTimer);
    pendingPreviewAt = when;
    pendingPreviewTimer = setTimeout(function () {
      pendingPreviewTimer = null;
      pendingPreviewAt = Infinity;
      refreshPendingPreviews();
    }, delay);
  }

  function cancelPreviewReadiness() {
    clearTimeout(pendingPreviewTimer);
    pendingPreviewTimer = null;
    pendingPreviewAt = Infinity;
    var pending = pendingPreviewRequest;
    pendingPreviewRequest = null;
    pending?.controller.abort();
  }

  function previewCenterDistance(tile) {
    var b = tile.getBoundingClientRect();
    return Math.hypot((b.left + b.right - innerWidth) / 2, (b.top + b.bottom - innerHeight) / 2);
  }

  function refreshPendingPreviews() {
    if (!CONFIG.videoPreviewReadiness || currentPreviewSource() !== 'preview' ||
        !autoplayEnabled || dataSaverMode || document.hidden || lb.open || restoreTask) return;
    if (pendingPreviewRequest) return;
    var wait = [], readyCount = 0, priorityWaiting = false, nextCheck = Infinity;
    var now = performance.now();
    for (var tile of inViewVideoTiles) {
      var item = tile._item;
      if (item.availability === 'missing' || item.availability === 'offline') continue;
      if (previewController.available(tile)) readyCount++;
      if (previewUrl(item) || (!item.urls.preview && item.processing?.stage === 'failed')) continue;
      var priority = Number(previewController.priority(tile));
      if (priority) priorityWaiting = true;
      if (item._previewCheckAfter > now) nextCheck = Math.min(nextCheck, item._previewCheckAfter);
      else wait.push([tile, priority, previewCenterDistance(tile)]);
    }
    var wanted = Math.max(previewCount - readyCount, Number(priorityWaiting));
    if (wanted <= 0) return;
    if (!wait.length) {
      if (Number.isFinite(nextCheck)) schedulePreviewReadiness(Math.max(1, nextCheck - now));
      return;
    }
    wait.sort(function (a, b) {
      return b[1] - a[1] || (a[0]._item._previewCheckAfter || 0) - (b[0]._item._previewCheckAfter || 0) || a[2] - b[2];
    });
    var pending = new Map(), params = new URLSearchParams({ limit: String(wanted) });
    for (var entry of wait.slice(0, 120)) {
      var candidate = entry[0]._item;
      pending.set(candidate.id, candidate);
      params.append('id', candidate.id);
    }
    var task = pendingPreviewRequest = { controller: new AbortController(), candidates: pending };
    var timeout = setTimeout(function () { task.controller.abort(); }, 4500);
    var received = false;
    fetch('/api/ready-previews?' + params, { signal: task.controller.signal })
      .then(function (response) { return response.ok ? response.json() : null; })
      .then(function (data) {
        if (pendingPreviewRequest !== task || !Array.isArray(data?.previews)) return;
        received = true;
        data.previews.forEach(function (preview) {
          var item = pending.get(preview.id);
          if (!item || typeof preview.url !== 'string') return;
          if (item.urls.preview !== preview.url && Array.isArray(preview.timeline)) item.previewTimeline = preview.timeline;
          item._readyPreview = item.urls.preview = preview.url;
        });
        previewController.schedule();
      })
      .catch(function () {})
      .finally(function () {
        clearTimeout(timeout);
        if (pendingPreviewRequest !== task) return;
        var checkAfter = performance.now() + previewReadinessCooldown;
        for (var item of pending.values()) item._previewCheckAfter = checkAfter;
        pendingPreviewRequest = null;
        schedulePreviewReadiness(received ? 20 : previewReadinessCooldown);
      });
  }

  function buildDashboardModal() {
    var scrim = el('div', { class: 'modal-scrim dashboard-scrim' });
    scrim.inert = true;
    scrim.setAttribute('aria-hidden', 'true');
    var card = el('section', { class: 'dashboard-card', id: 'stream-dashboard', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Library dashboard' });
    var head = el('div', { class: 'dashboard-head' });
    var back = el('button', { type: 'button', class: 'dashboard-back', hidden: true });
    head.appendChild(back);
    var heading = el('h2', { class: 'dashboard-title' }, icon('chart'));
    heading.appendChild(document.createTextNode('Operations'));
    head.appendChild(heading);
    function openItem(itemId) {
      dismiss(function () {
        fetch('/api/item/' + encodeURIComponent(itemId)).then(function (r) {
          if (!r.ok) throw Error('Media unavailable');
          return r.json();
        }).then(function (data) { if (data.item) openLightbox(data.item, true); })
          .catch(function (error) { showToast(error.message, 'error'); });
      });
    }
    var close = el('button', { class: 'icon-btn', 'aria-label': 'Close dashboard' }, icon('close'));
    var connection = el('span', { class: 'dashboard-live', 'data-state': 'waiting' }, 'Connecting');
    head.append(connection, close);
    var body = el('div', { class: 'dashboard-body dashboard-overview' });
    var tabs = el('nav', { class: 'dashboard-sections', 'aria-label': 'Dashboard sections' });
    var destinations = { overview: 'Overview', inventory: 'Quick inventory', repairs: 'Media repairs', notifications: 'Notifications', trash: 'Trash' };
    var tabButtons = {};
    Object.keys(destinations).forEach(function (name) {
      var button = tabButtons[name] = el('button', { type: 'button' }, destinations[name]);
      button.onclick = function () { visit(name, button); };
      if (name === 'notifications') button.appendChild(el('span', { class: 'dashboard-issue-badge', 'data-issue-count': '', hidden: true }));
      tabs.appendChild(button);
    });
    head.appendChild(tabs);
    card.append(head, body); scrim.appendChild(card);
    var notifications = window.StreamDashboardNotifications.mount(card, { openItem: openItem,
      openRepair: function (id, origin) { openRepairs(origin, id); } });
    var inventoryPanel = window.StreamQuickInventory.mount(card);
    var repairs = window.StreamDashboardNotifications.mountRepairs(card, { openItem: openItem, openRepair: openRepair });
    var trashPanel = window.StreamMediaTrash.mount(card, { onRestore: function () {
      rebuildGallery(currentFolderPlace(history.state?.streamGallery));
      fetchLibraryStatus();
    } });
    var navigation = window.StreamNavigation;
    var activePanel = 'overview', sectionDestination, afterDismiss;
    var refreshTimer, closeTimer, openId = 0, returnFocus, benchmarkPanel, folderMapView, disposeResources, overviewObserver;
    function setBackLabel(label) {
      back.hidden = !label;
      back.textContent = label ? '‹ ' + label : '';
      tabs.hidden = label === 'Media repairs';
    }
    function paint(name) {
      activePanel = name;
      Object.keys(tabButtons).forEach(function (key) {
        tabButtons[key].setAttribute('aria-current', key === name ? 'page' : 'false');
      });
      body.hidden = name !== 'overview';
      connection.hidden = body.hidden;
      if (name === 'inventory') inventoryPanel.open(); else inventoryPanel.close();
      if (name === 'repairs') repairs.open(); else repairs.close();
      if (name === 'notifications') notifications.open(); else notifications.close();
      if (name === 'trash') trashPanel.open(); else trashPanel.close();
      setBackLabel(name === 'overview' ? null : 'Dashboard');
      if (!body.hidden && !body.childElementCount) loadOverview();
    }
    function visit(name, origin) {
      if (activePanel === name) return;
      if (name === 'overview') { navigation.leave('dashboard-section'); return; }
      sectionDestination = name;
      if (!navigation.has('dashboard-section')) {
        if (!navigation.enter('dashboard-section', { back: function () {
          if (!navigation.has('dashboard')) return;
          paint('overview');
          (origin?.isConnected ? origin : tabButtons.overview).focus({ preventScroll: true });
        }, forward: function () {
          if (!scrim.classList.contains('open')) return false;
          paint(sectionDestination);
        } })) return;
      }
      paint(name);
    }
    function openRepairs(origin, issueId) {
      visit('repairs', origin);
      if (issueId && activePanel === 'repairs') openRepair(issueId);
    }
    function openRepair(issueId, origin) {
      function show() {
        if (!scrim.classList.contains('open') || activePanel !== 'repairs') return false;
        setBackLabel('Media repairs');
        void repairs.showDetail(issueId);
        return true;
      }
      function hide() {
        if (!navigation.has('dashboard-section')) return;
        setBackLabel('Dashboard');
        repairs.showList(origin);
      }
      if (navigation.enter('dashboard-repair', { back: hide, forward: show })) show();
    }
    function finish() {
      openId++;
      clearTimeout(refreshTimer);
      notifications.close();
      repairs.close();
      benchmarkPanel?.dispose();
      folderMapView?.dispose();
      disposeResources?.();
      inventoryPanel.close();
      trashPanel.close();
      overviewObserver?.disconnect();
      window.removeEventListener('resize', positionDashboard);
      scrim.classList.remove('open');
      scrim.inert = true;
      scrim.setAttribute('aria-hidden', 'true');
      if (returnFocus?.matches('[aria-controls="stream-dashboard"]')) returnFocus.setAttribute('aria-expanded', 'false');
      var motionTime = window.StreamMorph.duration();
      if (motionTime) closeTimer = setTimeout(function () { body.replaceChildren(); }, motionTime);
      else body.replaceChildren();
      var focusTarget = returnFocus?.getClientRects().length ? returnFocus
        : Array.from(document.querySelectorAll('.header-dashboard, .dock-overflow-trigger'))
          .find(function (control) { return control.getClientRects().length; });
      focusTarget?.focus({ preventScroll: true });
      var callback = afterDismiss;
      afterDismiss = null;
      callback?.();
    }
    function positionDashboard() {
      var origin = (returnFocus?.closest('button,a') || document.querySelector('.header-dashboard'))?.getBoundingClientRect();
      if (!origin || !origin.width || !origin.height) return;
      var fromToolbar = Boolean(returnFocus?.closest('.toolbar-slot'));
      card.toggleAttribute('data-toolbar-anchor', fromToolbar);
      if (fromToolbar) {
        var width = card.offsetWidth, viewport = window.StreamMorph.viewportBounds();
        if (viewport.bottom - origin.bottom < 140) {
          origin = returnFocus?.closest('.dock-overflow')?.querySelector('.dock-overflow-trigger')?.getBoundingClientRect() || origin;
        }
        var left = Math.max(viewport.left, Math.min(origin.left + (origin.width - width) / 2, viewport.right - width));
        card.style.setProperty('--dash-panel-left', left + 'px');
        card.style.setProperty('--dash-panel-top', (origin.bottom - 1) + 'px');
        card.style.setProperty('--dash-seed-left', Math.max(0, origin.left - left) + 'px');
        card.style.setProperty('--dash-seed-right', Math.max(0, left + width - origin.right) + 'px');
      } else {
        card.style.setProperty('--dash-origin-x', (origin.x + origin.width / 2 - card.offsetLeft - card.offsetWidth / 2) + 'px');
        card.style.setProperty('--dash-origin-y', (origin.y + origin.height / 2 - card.offsetTop - card.offsetHeight / 2) + 'px');
        card.style.setProperty('--dash-scale-x', String(origin.width / card.offsetWidth));
        card.style.setProperty('--dash-scale-y', String(origin.height / card.offsetHeight));
      }
    }
    function dismiss(afterClose) {
      if (navigation.leave('dashboard')) afterDismiss = afterClose;
    }
    close.addEventListener('click', function () { dismiss(); });
    back.addEventListener('click', function () { navigation.back(); });
    scrim.addEventListener('click', function (e) { if (e.target === scrim) dismiss(); });
    card.addEventListener('keydown', function (e) {
      if (e.key === 'Tab') {
        var controls = Array.from(card.querySelectorAll('a[href],button,select,input,textarea,summary,[tabindex="0"]'))
          .filter(function (control) { return !control.disabled && !control.closest('[hidden],[inert]') && control.getClientRects().length; });
        var first = controls[0], last = controls.at(-1);
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        return;
      }
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      if (!back.hidden) navigation.back();
      else dismiss();
    });

    function section(title, className) {
      var wrap = el('section', { class: 'dashboard-section dashboard-tile ' + (className || '') });
      wrap.appendChild(el('h3', {}, title));
      body.appendChild(wrap);
      return wrap;
    }
    function ringChart(wrap, glyph, rows, total, format) {
      var heading = wrap.querySelector('h3');
      heading.insertAdjacentHTML('afterbegin', icon(glyph));
      heading.after(el('span', { class: 'dashboard-ring-total' }));
      heading.nextElementSibling.textContent = format(total);
      var displayed = rows.filter(function (row) { return row.value > 0; }).slice(0, 4);
      var rest = Math.max(0, total - displayed.reduce(function (sum, row) { return sum + row.value; }, 0));
      if (rest) displayed.push({ name: 'Other', value: rest });
      if (!total || !displayed.length) {
        wrap.appendChild(el('p', { class: 'modal-sub' }, 'No indexed media yet.'));
        return;
      }
      var body = el('div', { class: 'dashboard-ring-body' });
      var ring = el('div', { class: 'dashboard-ring', 'aria-hidden': 'true' });
      var center = el('span');
      center.textContent = format(total);
      ring.appendChild(center);
      var legend = el('ul', { class: 'dashboard-ring-legend' });
      var stops = [], used = 0;
      displayed.forEach(function (row, index) {
        var percent = row.value / total * 100;
        var color = 'var(--chart-' + (index + 1) + ')';
        stops.push(color + ' ' + used + '% ' + (used + percent) + '%');
        used += percent;
        var line = el('li');
        var dot = el('span', { class: 'dashboard-ring-key', 'aria-hidden': 'true' });
        dot.style.backgroundColor = color;
        var name = el('span', { class: 'dashboard-ring-label', title: row.name });
        name.textContent = row.name;
        var value = el('strong');
        value.textContent = format(row.value);
        var share = el('span', { class: 'dashboard-ring-share' });
        share.textContent = Math.round(percent) + '%';
        line.append(dot, name, value, share);
        legend.appendChild(line);
      });
      ring.style.setProperty('--chart-gradient', 'conic-gradient(' + stops.join(',') + ')');
      body.append(ring, legend);
      wrap.appendChild(body);
    }
    function barChart(wrap, rows, getLabel, getValue) {
      var top = rows.slice(0, 25);
      var max = Math.max(1, ...top.map(getValue));
      var chart = el('div', { class: 'dashboard-bars' });
      if (top.length > 6) {
        chart.tabIndex = 0;
        chart.setAttribute('role', 'region');
        chart.setAttribute('aria-label', wrap.firstChild.textContent + ' chart');
      }
      top.forEach(function (row) {
        var line = el('div', { class: 'dashboard-bar-line' });
        var label = el('span', { class: 'dashboard-bar-label', title: getLabel(row) });
        label.textContent = getLabel(row);
        var track = el('div', { class: 'dashboard-bar-track', 'aria-hidden': 'true' });
        var bar = el('div', { class: 'dashboard-bar' });
        bar.style.width = (getValue(row) / max * 100).toFixed(2) + '%';
        track.appendChild(bar);
        var val = el('span', { class: 'mono' }); val.textContent = getValue(row).toLocaleString();
        line.append(label, val, track);
        chart.appendChild(line);
      });
      if (top.length) wrap.appendChild(chart);
      else wrap.appendChild(el('p', { class: 'modal-sub' }, 'No entries yet.'));
    }
    function showAiControls(sectionEl) {
      sectionEl.appendChild(el('p', { class: 'modal-sub' },
        'Only installed models run. Downloads are explicit and optional. Hardware details reflect the container, not necessarily the physical host.'));
      var aiBox = el('div', { class: 'dashboard-ai-controls' });
      sectionEl.appendChild(aiBox);
      function render() {
        fetch('/api/ai').then(function (r) { if (!r.ok) throw Error('AI unavailable'); return r.json(); })
          .then(function (d) {
            aiBox.innerHTML = '';
            if (!d.inferenceAvailable) aiBox.appendChild(el('p', {class:'modal-sub'}, 'Downloads are available. To run detection, set STREAM_AI_STACK=true and rebuild the container.'));
            var hw = d.hardware;
            aiBox.appendChild(el('p', { class: 'dashboard-file' },
              hw.cpu + ' · ' + hw.threads + ' threads · ' + hw.detectedMemoryGiB + ' GiB visible RAM'));
            aiBox.appendChild(el('p', { class: 'dashboard-file' },
              hw.gpu.length ? hw.gpu.map(function (g) { return g.name + ' (' + g.freeVramMiB + '/' + g.totalVramMiB + ' MiB VRAM free/total)'; }).join(' · ') : hw.gpuNote));
            var modelSelect = el('select', { class: 'filter-select', 'aria-label': 'AI model' });
            d.models.forEach(function (model) {
              modelSelect.add(new Option(model.label + (model.installed ? ' · Installed' : ' · Download required'), model.id));
            });
            modelSelect.value = d.selected;
            aiBox.appendChild(modelSelect);
            var modelPath = el('p', {class:'dashboard-file'});
            function paintModelPath() {
              var model = d.models.find(function(m) {return m.id === modelSelect.value;});
              modelPath.textContent = 'Already downloaded? Place ' + model.weights + ' in ' + d.modelsDir + '. ' + model.note + '. Source: ' + model.repo + ' · ' + model.license + '. Use trusted weights only.';
            }
            paintModelPath(); modelSelect.addEventListener('change',paintModelPath); aiBox.appendChild(modelPath);
            var deviceSelect = el('select', { class: 'filter-select', 'aria-label': 'AI execution device' });
            ['auto', 'cpu', 'cuda:0'].forEach(function (v) { deviceSelect.add(new Option(v === 'auto' ? 'Auto-detect compute' : v === 'cpu' ? 'Use CPU' : 'NVIDIA GPU (CUDA:0)', v)); });
            deviceSelect.value = d.device;
            aiBox.appendChild(deviceSelect);
            var enabled = el('label', { class: 'dashboard-toggle' });
            var check = el('input', { type: 'checkbox' }); check.checked = d.enabled;
            enabled.appendChild(check);
            enabled.appendChild(el('span', {}, 'Enable selected installed model during scans'));
            aiBox.appendChild(enabled);
            var save = el('button', { class: 'dashboard-next' }, 'Save AI settings');
            save.addEventListener('click', function () {
              save.disabled = true;
              fetch('/api/ai', { method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ selected: modelSelect.value, device: deviceSelect.value, enabled: check.checked }) })
                .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw Error(j.error); return j; }); })
                .then(function (saved) { showToast(saved.effective ? 'AI ready. Rescan to analyze existing media.' : 'AI preference saved; installed weights and the optional AI stack are both required.'); render(); })
                .catch(function (e) { showToast(e.message || 'Settings failed', 'error'); save.disabled = false; });
            });
            aiBox.appendChild(save);
            var selected = d.models.find(function (m) { return m.id === modelSelect.value; });
            var install = el('button', { class: 'dashboard-next' }, 'Download from Hugging Face');
            install.disabled = d.installing || (selected && selected.installed);
            install.addEventListener('click', function () {
              install.disabled = true;
              install.textContent = 'Downloading… (may take several minutes)';
              fetch('/api/ai/install', { method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id: modelSelect.value }) })
                .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw Error(j.error); return j; }); })
                .then(function () { showToast('Model downloaded. Enable it and rescan.'); render(); })
                .catch(function (e) { showToast(e.message || 'Could not download model; check AI stack in Docker build', 'error'); render(); });
            });
            aiBox.appendChild(install);
            modelSelect.addEventListener('change', function () {
              var m = d.models.find(function (v) { return v.id === modelSelect.value; });
              install.disabled = d.installing || !m || m.installed;
            });
            aiBox.appendChild(el('p', { class: 'modal-sub' },
              'Changing models affects future rescans; existing image analysis is preserved until rescanned. GPU compute requires a CUDA-capable PyTorch install and Docker GPU passthrough.'));
          })
          .catch(function () { aiBox.textContent = 'Could not detect hardware or AI settings.'; });
      }
      aiBox.textContent = 'Reading model settings…';
      render();
    }
    function showFiles(wrap) {
      var list = el('div', { class: 'dashboard-files', role: 'region', 'aria-label': 'Indexed files', tabindex: '0' });
      var next = el('button', { class: 'dashboard-next' }, 'Load indexed files');
      var offset = 0;
      function fetchPage() {
        next.disabled = true;
        next.textContent = 'Loading indexed files…';
        fetch('/api/dashboard/files?offset=' + offset + '&limit=' + (offset ? 100 : 20))
          .then(function (r) { if (!r.ok) throw Error('Files unavailable'); return r.json(); })
          .then(function (data) {
            if (!wrap.isConnected) return;
            data.items.forEach(function (i) {
              var line = el('div', { class: 'dashboard-file' });
              line.textContent = (i.displayCreator || i.creator) + ' / ' + i.filename + ' · ' + (i.width || '?') + '×' + (i.height || '?');
              list.appendChild(line);
            });
            next.disabled = data.nextOffset === null;
            next.textContent = next.disabled ? (list.childElementCount ? 'End of indexed files' : 'No indexed files yet') : 'Load next 100';
            if (!next.disabled) offset = data.nextOffset;
          }).catch(function () { next.textContent = 'Could not load files'; next.disabled = false; });
      }
      next.addEventListener('click', fetchPage);
      wrap.appendChild(list); wrap.appendChild(next);
      window.StreamLibraryTools.fileTools(wrap);
      fetchPage();
    }
    function showScanActivity(id, logSection) {
      var pane = section('Recent Operations', 'dashboard-scan dashboard-operations');
      var visibleTasks = el('ol', { class: 'dashboard-operation-feed' });
      var noTasks = el('p', { class: 'modal-sub' }, 'No recorded operations yet.');
      var workload = el('details', { class: 'dashboard-workload-detail' });
      var viewAll = el('summary', {}, 'View all');
      workload.appendChild(viewAll);
      var current = el('p', { class: 'dashboard-lead' }, 'Loading scan activity…');
      var details = el('p', { class: 'modal-sub' });
      var pauseButton = el('button', { type: 'button', class: 'dashboard-next', hidden: true }, 'Pause indexing');
      var pauseStatus = el('p', { class: 'modal-sub', role: 'status', hidden: true });
      var skipStatus = el('p', { class: 'modal-sub', role: 'status', hidden: true });
      var message = el('p', { class: 'dashboard-scan-status', hidden: true });
      var activeHeading = el('h4', { id: 'dashboard-active-scan-heading' }, 'Active operations');
      var active = el('ul', { class: 'dashboard-scan-list', tabindex: '0', 'aria-labelledby': activeHeading.id, hidden: true });
      var recentHeading = el('h4', { id: 'dashboard-recent-scan-heading' }, 'Recent operations');
      var recent = el('ol', { class: 'dashboard-scan-list', tabindex: '0', 'aria-labelledby': recentHeading.id, hidden: true });
      var recentEmpty = el('p', { class: 'modal-sub' }, 'No recorded operations yet.');
      var logs = el('ol', { class: 'dashboard-scan-list dashboard-log', tabindex: '0', 'aria-label': 'Recent scan log', hidden: true });
      var logsEmpty = el('p', { class: 'modal-sub' }, 'No scan messages yet.');
      var scanActions = el('div', { class: 'dashboard-repair-tools' });
      scanActions.appendChild(pauseButton);
      var recentActivity = el('section', { class: 'dashboard-operation-history' });
      recentActivity.append(recentHeading, recent, recentEmpty);
      pane.append(visibleTasks, noTasks, workload);
      workload.append(current, details, scanActions, pauseStatus, message, activeHeading, active, skipStatus, recentActivity);
      var progressArea = el('div', {});
      current.after(progressArea);
      var indexMeter = window.StreamProgress.mount(progressArea);
      var previewMeter = window.StreamProgress.mount(progressArea);
      var repairMeter = window.StreamProgress.mount(progressArea);
      logSection.append(logs, logsEmpty);
      var signatures = new WeakMap();
      var indexingPaused = false;
      function updatePauseControl(pauseState) {
        indexingPaused = Boolean(pauseState);
        pauseButton.textContent = indexingPaused ? 'Resume indexing' : 'Pause indexing';
      }
      pauseButton.addEventListener('click', async function () {
        pauseButton.disabled = true;
        try {
          var response = await fetch('/api/scan-control', { method: 'POST',
            headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paused: !indexingPaused }) });
          var result = await response.json();
          if (!response.ok) throw Error(result.error || 'Could not change indexing state.');
          updatePauseControl(result.pauseState);
          pauseStatus.hidden = false;
          pauseStatus.textContent = indexingPaused ? 'The active operations can finish before indexing pauses.' : 'Indexing resumed.';
          void fetchLibraryStatus();
        } catch (error) {
          pauseStatus.hidden = false;
          pauseStatus.textContent = error.message;
        } finally { pauseButton.disabled = false; }
      });

      function elapsedSince(time, now) {
        var seconds = Math.floor((now - Date.parse(time)) / 1000);
        return Number.isFinite(seconds) ? Math.max(0, seconds) : null;
      }
      function elapsedLabel(seconds) {
        if (seconds < 60) return seconds + 's';
        var minutes = Math.floor(seconds / 60);
        if (minutes < 60) return minutes + 'm ' + seconds % 60 + 's';
        var hours = Math.floor(minutes / 60);
        if (hours < 24) return hours + 'h ' + minutes % 60 + 'm';
        return Math.floor(hours / 24) + 'd ' + hours % 24 + 'h ' + minutes % 60 + 'm';
      }
      function operationText(task, now) {
        var fields = [task.stage, task.path || 'media root'];
        if (!task.finishedAt && task.command) fields.push(task.command);
        var finished = task.finishedAt && Date.parse(task.finishedAt);
        var duration = Math.max(0, (finished || now) - Date.parse(task.startedAt));
        if (finished) {
          var label = { failed: 'Failed', skipped: 'Skipped', 'timed-out': 'Timed out' }[task.outcome] || 'Finished';
          fields.push(label + ' at ' + new Date(finished).toLocaleTimeString());
        }
        if (Number.isFinite(duration)) fields.push(duration < 1000 ? duration + 'ms' : elapsedLabel(Math.floor(duration / 1000)));
        if (Number.isFinite(task.bytesRead) && Number.isFinite(task.size)) {
          fields.push(formatFileSize(task.bytesRead) + ' / ' + formatFileSize(task.size));
        }
        var idleSeconds = elapsedSince(task.lastProgressAt || task.startedAt, now);
        if (!finished && idleSeconds >= 45) fields.push('Awaiting progress for ' + elapsedLabel(idleSeconds));
        return fields.join(' · ');
      }
      function skipButton(task) {
        var button = el('button', { type: 'button', class: 'dashboard-next dashboard-scan-skip' }, 'Skip this file');
        button.setAttribute('aria-label', 'Skip this file: ' + task.path);
        button.onclick = async function () {
          if (!window.confirm('Skip this file for the current scan?\n\n' + task.path + '\n\nYou can retry it later in Media repairs.')) return;
          button.disabled = true;
          skipStatus.hidden = false;
          skipStatus.textContent = 'Requesting skip…';
          try {
            var response = await fetch('/api/scan-control/skip', { method: 'POST',
              headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: task.id }) });
            var result = await response.json();
            if (!response.ok) throw Error(result.error || 'Could not skip this file.');
            skipStatus.textContent = 'Skip requested for ' + task.path + '. You can retry it in Media repairs.';
          } catch (error) {
            skipStatus.textContent = error.message;
            button.disabled = false;
          }
        };
        return button;
      }
      var activeRows = new Map();
      function updateActive(tasks, now) {
        var scrollTop = active.scrollTop;
        var visibleKeys = new Set();
        tasks.forEach(function (task) {
          var key = task.id || JSON.stringify([task.stage, task.path, task.startedAt]);
          visibleKeys.add(key);
          var row = activeRows.get(key);
          if (!row) {
            row = el('li', { class: 'dashboard-file dashboard-scan-operation' });
            row.appendChild(el('span'));
            activeRows.set(key, row);
            active.appendChild(row);
          }
          row.firstChild.textContent = operationText(task, now);
          if (task.skippable && task.id) {
            if (row.childElementCount === 1) row.appendChild(skipButton(task));
          } else if (row.childElementCount > 1) row.lastChild.remove();
        });
        activeRows.forEach(function (row, key) {
          if (!visibleKeys.has(key)) {
            row.remove();
            activeRows.delete(key);
          }
        });
        active.hidden = !tasks.length;
        active.scrollTop = scrollTop;
      }
      function updateHistory(list, entries, render) {
        var signature = JSON.stringify(entries);
        if (signatures.get(list) === signature) return;
        signatures.set(list, signature);
        var scrollTop = list.scrollTop;
        var newestFirst = entries.slice().reverse();
        list.replaceChildren(...newestFirst.map(render));
        list.hidden = !entries.length;
        list.scrollTop = scrollTop;
      }
      function updateTaskFeed(activeTasks, recentTasks) {
        var tasks = activeTasks.concat(recentTasks.slice().reverse()).slice(0, 3);
        noTasks.hidden = tasks.length > 0;
        var signature = JSON.stringify(tasks);
        if (signatures.get(visibleTasks) === signature) return;
        signatures.set(visibleTasks, signature);
        visibleTasks.replaceChildren(...tasks.map(function (task) {
          var outcome = !task.finishedAt ? 'active' : task.outcome || 'completed';
          var state = { active: 'Running', failed: 'Failed', skipped: 'Skipped', 'timed-out': 'Timed out' }[outcome] || 'Finished';
          var row = el('li', { 'data-state': outcome });
          var glyph = { preview: 'play', derivative: 'play', analysis: 'search', discovery: 'folder' }[task.stage] || 'refresh';
          var marker = el('span', { class: 'dashboard-operation-icon', 'aria-hidden': 'true' }, icon(glyph));
          var copy = el('div');
          var label = el('strong');
          var title = task.stage ? task.stage[0].toUpperCase() + task.stage.slice(1) : 'Library work';
          label.textContent = title;
          var path = el('small', { title: task.path || '' });
          path.textContent = task.path?.split('/').pop() || 'Media library';
          copy.append(label, path);
          var result = el('span', { class: 'dashboard-operation-state' });
          result.textContent = state;
          row.append(marker, copy, result);
          return row;
        }));
      }
      async function refresh() {
        if (id !== openId) return;
        try {
          if (body.hidden) return;
          var response = await fetch('/api/library-status?details=1');
          if (!response.ok) throw Error('Scan activity unavailable');
          var data = await response.json();
          if (id !== openId) return;
          current.textContent = scanDescription(data);
          if (!data.progress && data.lastScan?.status) current.textContent += ' · Last scan ' + data.lastScan.status;
          var progress = data.progress;
          indexMeter.set(window.StreamProgress.scan(data));
          previewMeter.set(previewWorkSummary(data.previewPreparation));
          repairMeter.set(window.StreamProgress.repairs(data.repairWork));
          pauseButton.hidden = !progress;
          if (!progress) pauseStatus.hidden = true;
          if (!pauseButton.disabled) updatePauseControl(progress?.pauseState);
          var now = Date.now();
          var activeTasks = progress?.active || [];
          var recentTasks = progress?.recentActivities || data.recentActivities || [];
          updateTaskFeed(activeTasks, recentTasks);
          var status = [];
          if (progress?.startedAt) status.push('Started ' + new Date(progress.startedAt).toLocaleTimeString());
          var idleSeconds = elapsedSince(progress?.lastProgressAt, now);
          if (idleSeconds !== null) status.push('Last progress ' + elapsedLabel(idleSeconds) + ' ago');
          if (Number.isFinite(progress?.bytesRead)) status.push(formatFileSize(progress.bytesRead) + ' read for hashing');
          if (data.parallelism) {
            status.push(data.parallelism.workers + ' media-worker ceiling', data.parallelism.effectiveCores + ' effective logical CPUs');
            if (data.parallelism.cacheRamBytes) status.push(formatFileSize(data.parallelism.cacheRamBytes) + ' reserved for RAM cache');
            if (data.parallelism.processingLimit) status.push(data.parallelism.processingLimit + ' background slots');
            if (data.parallelism.workerMultiplier > 1) status.push(data.parallelism.workerMultiplier + '× scan concurrency');
            if (data.parallelism.readers) status.push(data.parallelism.readers + ' source readers');
            if (data.parallelism.metadataWorkers) status.push(data.parallelism.metadataWorkers + ' metadata workers');
            if (data.parallelism.directoryWorkers) status.push(data.parallelism.directoryWorkers + ' directory workers');
          }
          if (data.queued?.length) status.push(data.queued.length + ' scans queued');
          if (data.repairWork?.activePath) status.push('Repairing ' + data.repairWork.activePath);
          if (data.repairWork?.waiting) status.push(data.repairWork.waiting + ' repairs queued');
          if (data.pendingStorageReads) status.push(data.pendingStorageReads + ' storage operations still awaiting the OS');
          details.textContent = status.join(' · ');
          message.hidden = !(progress && progress.pauseState !== 'paused' && idleSeconds >= 45);
          message.textContent = message.hidden ? '' : 'The scan has reported no progress for ' + elapsedLabel(idleSeconds) + '. ' +
            (activeTasks.some(function (task) { return task.skippable; })
              ? 'Use Skip this file next to a stalled file to let the scan move on.'
              : 'Check the active operations and server log below.');
          activeHeading.textContent = 'Active operations (' + activeTasks.length.toLocaleString() + ')';
          activeHeading.hidden = !activeTasks.length;
          updateActive(activeTasks, now);
          recentHeading.textContent = 'Recent operations (' + recentTasks.length.toLocaleString() + ')';
          recentEmpty.hidden = Boolean(recentTasks.length);
          updateHistory(recent, recentTasks, function (task) {
            var line = el('li', { class: 'dashboard-file' });
            line.textContent = operationText(task, now);
            return line;
          });
          var events = data.logs || [];
          logsEmpty.hidden = Boolean(events.length);
          updateHistory(logs, events, function (entry) {
            var line = el('li', { class: 'dashboard-file' });
            line.textContent = new Date(entry.at).toLocaleTimeString() + ' · ' + (entry.level || 'info') + ' · ' + entry.message;
            if (entry.issueId) {
              var review = el('button', { type: 'button', class: 'dashboard-next' }, 'Review repair');
              review.onclick = function () { openRepairs(review, entry.issueId); };
              line.appendChild(review);
            }
            return line;
          });
        } catch (error) {
          if (id === openId) {
            message.hidden = false;
            message.textContent = 'Could not refresh scan activity. Details shown are from the last successful update.';
          }
        } finally {
          if (id === openId) refreshTimer = setTimeout(refresh, 3000);
        }
      }
      void refresh();
      return pane;
    }
    function open(target, trigger) {
      var name = target === 'inventory' ? 'inventory' : target === 'repairs' ? 'repairs' : ['notifications', 'issues'].includes(target) ? 'notifications' : 'overview';
      function revealWorkload() {
        if (target !== 'scan') return;
        var workload = body.querySelector('.dashboard-workload-detail');
        if (!workload) return;
        workload.open = true;
        workload.querySelector('summary').focus({ preventScroll: true });
        workload.closest('.dashboard-operations').scrollIntoView({ block: 'nearest' });
      }
      if (navigation.has('dashboard')) {
        if (trigger && trigger === returnFocus) { dismiss(); return; }
        visit(name);
        requestAnimationFrame(revealWorkload);
        return;
      }
      function show() {
        clearTimeout(closeTimer);
        body.replaceChildren();
        body.scrollTop = 0;
        returnFocus = trigger?.isConnected ? trigger : document.activeElement;
        positionDashboard();
        window.addEventListener('resize', positionDashboard);
        void card.offsetWidth;
        scrim.inert = false;
        scrim.setAttribute('aria-hidden', 'false');
        scrim.classList.add('open');
        if (returnFocus?.matches('[aria-controls="stream-dashboard"]')) returnFocus.setAttribute('aria-expanded', 'true');
        close.focus({ preventScroll: true });
        return true;
      }
      if (!navigation.enter('dashboard', { back: finish, forward: function () { show(); paint('overview'); } })) return;
      show();
      activePanel = 'overview';
      if (name === 'overview') paint(name); else visit(name);
      revealWorkload();
    }
    function loadOverview() {
      var id = ++openId;
      connection.dataset.state = 'waiting';
      connection.textContent = 'Connecting';
      var resources = section('Server resources', 'dashboard-resource-panel');
      disposeResources = window.StreamResources.mount(resources, function () { return id === openId; }, function () { return !body.hidden; }, function (state) {
        connection.dataset.state = state;
        connection.textContent = state === 'live' ? 'Live' : 'Offline';
      });
      var folderRing = section('Library by Folder', 'dashboard-ring-card');
      var formatRing = section('Media by Format', 'dashboard-ring-card');
      var logSection = el('section', { class: 'dashboard-section dashboard-tile dashboard-span-12' });
      logSection.appendChild(el('h3', {}, 'Server logs'));
      logSection.id = 'dashboard-server-logs';
      showScanActivity(id, logSection);
      var overview = section('Library totals', 'dashboard-library dashboard-span-4');
      var figures = el('dl', { class: 'dashboard-library-figures', 'aria-busy': 'true' });
      var scanNote = el('p', { class: 'modal-sub', role: 'status' }, 'Loading library statistics…');
      overview.append(figures, scanNote);
      var folderMap = section('Folder storage map', 'dashboard-map-panel dashboard-span-7');
      folderMapView = window.StreamLibraryMap.mountFolders(folderMap, { color: creatorColor, compact: true });
      var creators = section('Creators / folders');
      var formats = section('Formats');
      var resolutions = section('Resolution');
      var account = section('Account and activity', 'dashboard-span-8');
      window.StreamLibraryTools.accountAndActivity(account);
      var scans = section('Recent scans', 'dashboard-span-4');
      var scanHistory = el('div', { class: 'dashboard-chart-list', tabindex: '0', role: 'region', 'aria-label': 'Recent scans' });
      scans.appendChild(scanHistory);
      scanHistory.appendChild(el('p', { class: 'modal-sub' }, 'Loading scan history…'));
      var benchmark = section('Machine benchmark', 'dashboard-span-6');
      benchmarkPanel = window.StreamBenchmark.mount(benchmark, {
        embedded: true,
        version: CONFIG.version,
        videos: function () {
          return Array.from(runningPreviews).map(function (tile) { return tile._video; }).filter(Boolean);
        }
      });
      var mapPanel = section('Artist map', 'dashboard-map-panel dashboard-span-6');
      var indexedFiles = section('Indexed files', 'dashboard-span-6');
      var recognition = section('Object recognition', 'dashboard-span-6');
      body.appendChild(logSection);
      var deferredPanels = new Map([
        [mapPanel, function () {
          window.StreamLibraryMap.mount(mapPanel, {
            compact: true,
            color: creatorColor, isOpen: function () { return id === openId; },
            openArtist: function (artist) {
              dismiss(function () {
                clearGalleryFilters(); state.creator = artist; state.sort = 'creator';
                if (header._creatorSelect) header._creatorSelect.value = artist;
                resetAndLoad();
              });
            },
            openItem: openItem
          });
        }],
        [indexedFiles, function () { showFiles(indexedFiles); }],
        [recognition, function () { showAiControls(recognition); }]
      ]);
      overviewObserver = new IntersectionObserver(function (entries, observer) {
        for (var entry of entries) {
          if (id === openId && entry.isIntersecting) {
            observer.unobserve(entry.target);
            deferredPanels.get(entry.target)();
          }
        }
      }, { root: body, rootMargin: '220px 0px' });
      deferredPanels.forEach(function (_, pane) { overviewObserver.observe(pane); });
      var summaryLoading = el('p', { class: 'modal-sub' }, 'Loading chart…');
      [folderRing, formatRing, creators, formats, resolutions].forEach(function (pane) {
        pane.appendChild(summaryLoading.cloneNode(true));
      });
      fetch('/api/dashboard').then(function (r) { if (!r.ok) throw Error('Dashboard unavailable'); return r.json(); })
        .then(function (d) {
          if (id !== openId) return;
          var total = d.totals.photos + d.totals.videos;
          var ratio = total ? (d.totals.videos / total) * 100 : 0;
          var composition = el('div', { class: 'dashboard-composition', 'aria-hidden': 'true' });
          composition.style.setProperty('--videos', ratio + '%');
          composition.classList.toggle('is-empty', !total);
          figures.before(composition);
          [
            ['Videos', d.totals.videos.toLocaleString(), 'videos'],
            ['Photos', d.totals.photos.toLocaleString(), 'photos'],
            ['Indexed size', formatFileSize(d.totals.bytes), 'size']
          ].forEach(function (metric) {
            var figure = el('div', { 'data-metric': metric[2] });
            figure.append(el('dt', {}, metric[0]), el('dd', {}, metric[1]));
            figures.appendChild(figure);
          });
          figures.removeAttribute('aria-busy');
          scanNote.textContent = d.lastScan ? 'Last scan ' + new Date(d.lastScan.at).toLocaleString() +
            ' · ' + d.lastScan.added + ' added · ' + d.lastScan.updated + ' updated · ' + d.lastScan.removed + ' removed' : 'No completed scans yet.';
          [folderRing, formatRing, creators, formats, resolutions].forEach(function (pane) { pane.lastChild.remove(); });
          ringChart(folderRing, 'folder', (d.folders || []).map(function (row) { return { name: row.name, value: row.bytes }; }),
            d.totals.bytes, window.StreamResources.bytes);
          ringChart(formatRing, 'carousel', d.formats.map(function (row) { return { name: row.name.slice(1).toUpperCase() || 'Unknown', value: row.count }; }),
            total, function (value) { return value.toLocaleString(); });
          barChart(creators, d.creators, function (x) { return x.name; }, function (x) { return x.photos + x.videos; });
          barChart(formats, d.formats, function (x) { return x.name; }, function (x) { return x.count; });
          barChart(resolutions, d.resolutions, function (x) { return x.name; }, function (x) { return x.count; });
          scanHistory.replaceChildren();
          (d.history || []).slice().reverse().forEach(function (scan) {
            var row = el('article', { class: 'dashboard-scan-record' });
            row.append(
              el('time', { datetime: scan.at }, new Date(scan.at).toLocaleString()),
              el('small', {}, (scan.durationMs / 1000).toFixed(1) + 's · +' + scan.added + ' / ~' + scan.updated + ' / −' + scan.removed + ' · ' + scan.failed + ' failed')
            );
            scanHistory.appendChild(row);
          });
          if (!d.history?.length) scanHistory.appendChild(el('p', { class: 'modal-sub' }, 'No scan history yet.'));
        }).catch(function () {
          if (id !== openId) return;
          figures.removeAttribute('aria-busy');
          scanNote.textContent = 'Could not load library statistics.';
          [folderRing, formatRing, creators, formats, resolutions, scans].forEach(function (pane) {
            var label = pane.querySelector('.modal-sub');
            if (label) label.textContent = 'Statistics unavailable.';
          });
        });
    }
    window.StreamDashboard = { open: open };
    return { root: scrim, open: open };
  }

  function renderBottomLinks() {
    var items = [];
    if (CONFIG.githubUsername) items.push({ label: 'GitHub', href: 'https://github.com/' + CONFIG.githubUsername });
    if (CONFIG.twitterUsername) items.push({ label: 'Twitter', href: 'https://twitter.com/' + CONFIG.twitterUsername });
    if (CONFIG.instagramUsername) items.push({ label: 'Instagram', href: 'https://instagram.com/' + CONFIG.instagramUsername });
    if (CONFIG.customLinkUrl && CONFIG.customLinkName) items.push({ label: CONFIG.customLinkName, href: CONFIG.customLinkUrl });
    items.forEach(function (it) {
      var li = el('li');
      var a = el('a', { href: it.href, target: '_blank', rel: 'me noopener' });
      a.textContent = it.label;
      li.appendChild(a);
      linksBottom.appendChild(li);
    });
  }

  var sentinel = el('li', { class: 'sentinel' });
  var galleryProbe = el('li', { class: 'grid gallery-layout-probe', 'aria-hidden': 'true' });
  grid.appendChild(galleryProbe);
  var statusEl = el('div', { class: 'grid-status', role: 'status', 'aria-live': 'polite' });
  var toGalleryStart = el('button', { class: 'load-retry', type: 'button', hidden: '' }, 'Start of folder');
  toGalleryStart.onclick = function () {
    window.scrollTo({ top: 0, behavior: 'instant' });
    resetAndLoad();
  };
  main.insertBefore(toGalleryStart, grid);
  statusEl.style.display = 'none';
  main.appendChild(statusEl);

  var galleryWindow = window.StreamGalleryWindow.create(grid, {
    render: function (items, cursor, previous) {
      var page = el('li', { class: 'gallery-page' });
      var rows = el('ul', { class: 'grid gallery-page-grid' + (state.sort === 'folder' ? ' by-folder' : '') });
      appendGalleryItems(items, rows, cursor, previous);
      page.appendChild(rows);
      return page;
    },
    discard: function (page) {
      var tiles = page.matches('.tile') ? [page] : page.querySelectorAll('.tile');
      tiles.forEach(function (tile) {
        tileViewportObserver.unobserve(tile);
        dehydrateTile(tile, true);
      });
    },
    estimate: estimateGalleryPage
  });

  var columnWidth = 0, columnCount = 1;
  var gridGap = 0, rowUnit = 1;
  function measureColumns() {
    var computed = getComputedStyle(galleryProbe);
    gridGap = parseFloat(computed.columnGap) || 0;
    var columns = computed.gridTemplateColumns.split(' ').map(parseFloat).filter(Number.isFinite);
    columnCount = columns.length || 1;
    columnWidth = columns[0] || Math.max(1, galleryProbe.clientWidth);
    rowUnit = parseFloat(computed.getPropertyValue('--row')) || 1;
  }

  function estimateGalleryPage(items, previous) {
    var bottoms = Array(columnCount).fill(0), height = 0, album;
    var grouped = state.sort === 'folder';
    for (var item of items) {
      if (grouped && (item.album || '') !== album) {
        height += Math.max(...bottoms);
        bottoms.fill(0);
        if (!previous || (item.album || '') !== (previous.album || '')) height += 24;
        album = item.album || '';
      }
      previous = item;
      var expanded = tileExpanded(item);
      var columns = expanded ? Math.min(2, columnCount) : 1;
      var best = Infinity, column = 0;
      for (var i = 0; i <= columnCount - columns; i++) {
        var top = Math.max(...bottoms.slice(i, i + columns));
        if (top < best) { best = top; column = i; }
      }
      var aspect = item.width && item.height ? item.width / item.height : 1;
      var width = columns * columnWidth + (columns - 1) * gridGap;
      var rows = Math.max(1, Math.ceil((width / aspect + gridGap) / (rowUnit + gridGap)));
      bottoms.fill(best + rows * (rowUnit + gridGap), column, column + columns);
    }
    return Math.max(1, Math.ceil(height + Math.max(...bottoms)));
  }

  function applySpan(tile, item) {
    if (!columnWidth) measureColumns();
    var aspect = item.width && item.height ? item.width / item.height : 1;
    var gap = gridGap;
    var wide = columnCount > 1 && tile.classList.contains('tile-expanded');
    tile.style.gridColumn = wide ? 'span 2' : '';
    var width = wide ? columnWidth * 2 + gap : columnWidth;
    var tileHeight = width / aspect;
    var span = Math.max(1, Math.ceil((tileHeight + gap) / (rowUnit + gap)));
    tile.style.gridRowEnd = 'span ' + span;
    var media = tile.querySelector('img.tile-media, video.tile-media');
    if (media && media.tagName === 'IMG') media.sizes = Math.round(width) + 'px';
  }

  var resizeTimer = null, liveGalleryPlace = null, pendingResizePlace = null;
  window.addEventListener('resize', function () {
    if (!resizeTimer) {
      pendingResizePlace = liveGalleryPlace;
      clearTimeout(scrollCheckpointTimer);
    }
    cancelAnimationFrame(resizeTimer);
    resizeTimer = requestAnimationFrame(function () {
      resizeTimer = null;
      var checkpoint = pendingResizePlace;
      pendingResizePlace = null;
      var place = checkpoint?.token === state.loadToken && !restoreTask ? checkpoint.place : null;
      remeasureAndReflow(place);
      rememberGalleryPlace();
    });
  });

  function apiUrl(cursor) {
    var params = new URLSearchParams();
    if (state.folder) params.set('folder', state.folder);
    if (state.sort === 'folder' && state.subfolder) params.set('subfolder', state.subfolder);
    if (window.StreamFolders?.configured()) params.set('metadata', '0');
    if (state.type) params.set('type', state.type);
    if (state.album) params.set('album', state.album);
    if (state.creator) params.set('creator', state.creator);
    if (state.dateField) params.set('dateField', state.dateField);
    if (state.dateFrom) params.set('dateFrom', state.dateFrom);
    if (state.dateTo) params.set('dateTo', state.dateTo);
    if (state.resolution) params.set('resolution', state.resolution);
    if (state.has) params.set('has', state.has);
    if (state.q) params.set('q', state.q);
    params.set('sort', state.sort);
    if (['random', 'less-seen', 'recommended'].includes(state.sort)) params.set('seed', state.seed);
    params.set('total', '0');
    if (cursor) params.set('cursor', cursor);
    if (pagesLoaded) params.set('metadata', '0');
    return '/api/items?' + params.toString();
  }

  var galleryPlaceKey = 'stream-gallery-place-' + (CONFIG.node?.id || 'local');
  var placeFields = ['type', 'album', 'creator', 'dateField', 'dateFrom', 'dateTo', 'resolution', 'has', 'q', 'sort', 'seed', 'subfolder'];
  var initialView = galleryView();
  var recentPlaces = [];
  var pagesLoaded = 0, priorPageCursor = null, restoreTask = null, scrollCheckpointTimer;
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  try {
    var stored = JSON.parse(sessionStorage.getItem(galleryPlaceKey) || '[]');
    if (Array.isArray(stored)) recentPlaces = stored.slice(0, 24);
  } catch (_) {}

  function galleryView() {
    return Object.fromEntries(placeFields.map(function (key) { return [key, state[key]]; }));
  }

  function applyGalleryPlace(place) {
    var view = place?.view;
    placeFields.forEach(function (key) { state[key] = view?.[key] ?? initialView[key]; });
    if (state.sort === 'recommended' && (!place?.itemId || !state.seed)) state.seed = window.StreamActivity.uuid();
    grid.classList.toggle('by-folder', state.sort === 'folder');
    header._paintFolderControls();
    header._albumSelect.value = state.album || '';
    header._creatorSelect.value = state.creator || '';
    var inputs = [
      ['Filter by type', state.type || ''], ['Date filter field', state.dateField],
      ['From date', state.dateFrom || ''], ['To date', state.dateTo || ''],
      ['Minimum resolution', String(state.resolution)], ['Sort order', state.sort]
    ];
    inputs.forEach(function (entry) {
      var selector = '[aria-label="' + entry[0] + '"]';
      var input = header.querySelector(selector) || header._galleryCards.querySelector(selector);
      if (input) input.value = entry[1];
    });
    var search = header.querySelector('input[type=search]');
    if (search) {
      search.value = state.q;
      search.closest('.search-wrap').querySelector('button').classList.toggle('is-filtering', Boolean(state.q));
    }
    refreshContainsHighlight();
    paintWorkspace();
  }

  function tileNearViewportTop() {
    var bounds = grid.getBoundingClientRect();
    var start = Math.max(0, header.getBoundingClientRect().bottom) + 2;
    for (var y of [start, start + 24, start + 72, start + 128]) {
      if (y >= window.innerHeight) break;
      for (var fraction of [0.5, 0.25, 0.75, 0.1, 0.9]) {
        var tile = document.elementFromPoint(Math.floor(bounds.left + bounds.width * fraction), y)?.closest('.tile');
        if (tile && grid.contains(tile)) return tile;
      }
    }
    return null;
  }

  function rememberGalleryPlace() {
    if (lb.open || restoreTask || !state.loadedOnce || (state.loading && !pagesLoaded)) return;
    var tile = window.scrollY > 8 ? tileNearViewportTop() : null;
    var folder = state.folder || '';
    var place = {
      folder: folder, view: galleryView(), itemId: tile?.dataset.itemId || null,
      cursor: tile?._restoreCursor || null,
      offset: tile ? Math.round(tile.getBoundingClientRect().top) : 0
    };
    if (window.scrollY > 8 && !tile) return;
    liveGalleryPlace = { token: state.loadToken, place: place };
    recentPlaces = [place].concat(recentPlaces.filter(function (entry) { return entry?.folder !== folder; })).slice(0, 24);
    try { sessionStorage.setItem(galleryPlaceKey, JSON.stringify(recentPlaces)); } catch (_) {}
    return place;
  }

  function clearGalleryPlaces() {
    recentPlaces = [];
    liveGalleryPlace = null;
    clearTimeout(scrollCheckpointTimer);
    try { sessionStorage.removeItem(galleryPlaceKey); } catch (_) {}
  }

  function currentFolderPlace(entry) {
    var folder = state.folder || '';
    return (entry?.folder === folder ? entry : null) || recentPlaces.find(function (place) { return place?.folder === folder; });
  }

  function galleryAddress(id) {
    var url = new URL(location.href);
    url.pathname = id ? '/' + encodeURIComponent(id) : '/';
    url.searchParams.set('folder', state.folder || '');
    return url.pathname + url.search + url.hash;
  }

  function rememberCurrentEntry() {
    var place = rememberGalleryPlace() || currentFolderPlace();
    history.replaceState(Object.assign({}, history.state, { streamGallery: place }), '', location.href);
    return place;
  }

  async function restoreGallery(place) {
    if (!place?.itemId) return loadMore();
    var task = restoreTask = { token: state.loadToken };
    state.cursor = place.cursor || null;
    toGalleryStart.hidden = !state.cursor;
    var limit = state.cursor ? 3 : 10;
    var anchor = null;
    try {
      for (var page = 0; page < limit && !state.done; page++) {
        var loaded = await loadMore();
        if (restoreTask !== task || state.loadToken !== task.token || !loaded) return;
        anchor = anchor || galleryWindow.showItem(place.itemId);
        if (anchor) {
          window.scrollBy({ top: anchor.getBoundingClientRect().top - place.offset, behavior: 'instant' });
          if (state.done || Math.abs(anchor.getBoundingClientRect().top - place.offset) < 2) return;
        }
      }
      if (!anchor && place.cursor && restoreTask === task) resetAndLoad();
    } finally {
      if (restoreTask === task) {
        galleryWindow.unpin();
        restoreTask = null;
        if (!state.done && sentinel.isConnected) scrollObserver.observe(sentinel);
        refillPreviews();
      }
    }
  }

  window.addEventListener('scroll', function () {
    if (restoreTask || lb.open) return;
    clearTimeout(scrollCheckpointTimer);
    scrollCheckpointTimer = setTimeout(rememberGalleryPlace, 200);
  }, { passive: true });
  window.addEventListener('pagehide', rememberGalleryPlace);

  function loadMore() {
    if (state.loading || state.done) return Promise.resolve();
    state.loading = true;
    var myToken = state.loadToken;
    var requestedCursor = state.cursor;
    statusEl.style.display = 'block';
    grid.setAttribute('aria-busy', 'true');
    if (entrance) entrance.loading(statusEl);
    else statusEl.textContent = 'Loading…';
    var requestStarted = performance.now(), responseRecorded = false;
    return fetch(apiUrl(requestedCursor))
      .then(function (r) { return r.json().then(function (data) {
        window.StreamDiagnostics?.catalogResponse(requestStarted, r.status); responseRecorded = true;
        if (!r.ok) throw Error('Could not load gallery');
        return data;
      }); })
      .then(function (data) {
        if (myToken !== state.loadToken) return;
        data.items = data.items.filter(function (item) { return !deletedItem(item); });
        if (pendingSizes.size) data.items.forEach(function (item) {
          var pending = pendingSizes.get(item.mediaId);
          if (pending) item.tileExpanded = pending.wanted;
        });
        state.loadedOnce = true;
        if (!pagesLoaded) {
          updateAlbumOptions(data.albums);
          updateCreatorOptions(data.creators);
        }
        updateObjectClassOptions(data.objectClasses);
        if (data.items.length === 0 && !state.cursor) {
          showEmptyState();
        } else {
          hideEmptyState();
          measureColumns();
          var cursor = toGalleryStart.hidden && pagesLoaded < 8 ? null : priorPageCursor || requestedCursor;
          galleryWindow.append(data.items, cursor);
          entrance?.gallery(grid, Boolean(INITIAL_ITEM));
        }
        pagesLoaded++;
        priorPageCursor = requestedCursor;
        state.cursor = data.nextCursor;
        state.done = !data.nextCursor;
        statusEl.style.display = 'none';
        entrance?.loaded(statusEl);
        grid.setAttribute('aria-busy', 'false');
        state.loading = false;
        scrollObserver.unobserve(sentinel);
        grid.appendChild(sentinel);
        if (!state.done && !restoreTask) scrollObserver.observe(sentinel);
        return true;
      })
      .catch(function () {
        if (!responseRecorded) window.StreamDiagnostics?.catalogResponse(requestStarted, 0);
        if (myToken !== state.loadToken) return;
        entrance?.loaded(statusEl);
        statusEl.textContent = 'Could not load your library. ';
        var retry = el('button', { type: 'button', class: 'load-retry' }, 'Try again');
        retry.onclick = loadMore;
        statusEl.appendChild(retry);
        grid.setAttribute('aria-busy', 'false');
        state.loading = false;
      });
  }

  function resetAndLoad() {
    paintWorkspace();
    return rebuildGallery();
  }

  function shuffleLibrary() {
    state.sort = 'random';
    state.subfolder = '';
    state.seed = window.StreamActivity.uuid();
    header._paintGalleryControls?.();
    resetAndLoad();
    if (lb.open) {
      lb.prev = lb.next = null;
      lb.index = -1;
      renderCarousel([]);
      updateLightboxChrome();
      readViewerNeighbors(lb.item.id);
    }
    showToast('Library shuffled');
  }

  function appendGalleryItems(items, batch, cursor, previous) {
    if (state.sort !== 'folder') {
      items.forEach(function (item) { addTile(item, batch, cursor); });
      return;
    }
    var base = window.StreamFolders?.selectedPath() || '';
    var tileBatch = document.createDocumentFragment();
    var lastFolderGroup = null;
    items.forEach(function (item) {
      var album = item.album || '';
      if (!lastFolderGroup || lastFolderGroup.album !== album) {
        if (lastFolderGroup) lastFolderGroup.tiles.appendChild(tileBatch);
        var relative = base && album.startsWith(base + '/') ? album.slice(base.length + 1) : album === base ? '' : album;
        var parts = relative.split('/');
        var name = parts.pop() || base.split('/').pop() || 'Library root';
        var section = el('li', { class: 'gallery-folder-group' });
        var ribbon = el('h2', { class: 'gallery-folder-ribbon' }, icon('folder'));
        ribbon.firstElementChild.setAttribute('aria-hidden', 'true');
        if (parts.length) {
          var ancestors = el('span', { class: 'folder-ancestors' });
          ancestors.textContent = parts.join(' / ') + ' /';
          ribbon.appendChild(ancestors);
        }
        var label = el('strong'); label.textContent = name;
        ribbon.appendChild(label); ribbon.title = relative || name;
        var tiles = el('ul', { class: 'grid gallery-folder-tiles', 'aria-label': relative || name });
        if (lastFolderGroup || !previous || (previous.album || '') !== album) section.appendChild(ribbon);
        section.appendChild(tiles);
        batch.appendChild(section);
        lastFolderGroup = { album: album, tiles: tiles };
      }
      addTile(item, tileBatch, cursor);
    });
    if (lastFolderGroup) lastFolderGroup.tiles.appendChild(tileBatch);
  }

  function rebuildGallery(place) {
    if (galleryRefreshSuggested) { galleryRefreshSuggested = false; renderLibrarySummary(); }
    state.loadToken = (state.loadToken || 0) + 1;
    state.loading = false;
    pagesLoaded = 0;
    priorPageCursor = null;
    restoreTask = null;
    toGalleryStart.hidden = true;
    grid.classList.add('refreshing');
    scrollObserver.unobserve(sentinel);
    cancelPreviewReadiness();
    tileViewportObserver.disconnect(); lazyObserver.disconnect(); autoplayObserver.disconnect(); previewController.clear();
    if (bg) bg.clearTiles();
    hideEmptyState();
    galleryWindow.clear();
    grid.classList.toggle('by-folder', state.sort === 'folder');
    header._paintFolderControls();
    grid.replaceChildren(galleryProbe);
    state.cursor = null;
    state.done = false;
    return restoreGallery(place).finally(function () { grid.classList.remove('refreshing'); });
  }

  var lastCreators = null;
  function updateCreatorOptions(creators) {
    if (!creators) return;
    var key = JSON.stringify(creators);
    if (key === lastCreators) return;
    lastCreators = key;
    var sel = header._creatorSelect;
    sel.innerHTML = '';
    sel.add(new Option('All creators', ''));
    creators.forEach(function (c) { sel.add(new Option(c, c)); });
    sel.value = state.creator || '';
    sel.style.display = creators.length && !window.StreamFolders?.configured() ? '' : 'none';
  }

  var lastAlbums = null;
  function updateAlbumOptions(albums) {
    if (!albums) return;
    var key = JSON.stringify(albums);
    if (key === lastAlbums) return;
    lastAlbums = key;
    var sel = header._albumSelect;
    sel.innerHTML = '';
    sel.add(new Option('All albums', ''));
    albums.forEach(function (a) { sel.add(new Option(a, a)); });
    sel.value = state.album || '';
    sel.style.display = albums.length && !window.StreamFolders?.configured() ? '' : 'none';
  }

  window.addEventListener('stream:folder-change', function (event) {
    var nextFolder = event.detail.id || null;
    if (!event.detail.initial && !event.detail.history && !event.detail.settingsChanged) rememberCurrentEntry();
    if (event.detail.history) rememberGalleryPlace();
    var changedFolder = state.folder !== nextFolder;
    if (changedFolder) state.subfolder = '';
    state.folder = nextFolder;
    paintWorkspace();
    lastCreators = lastAlbums = null;
    if (event.detail.configured) {
      header._albumSelect.style.display = 'none';
      header._creatorSelect.style.display = 'none';
    }
    if (!event.detail.initial) {
      if (event.detail.settingsChanged) {
        if (changedFolder) history.replaceState(Object.assign({}, history.state, { streamGallery: null }), '', galleryAddress(lb.open ? lb.item.id : null));
        resetAndLoad();
        return;
      }
      if (!event.detail.history) {
        var entry = { streamGallery: currentFolderPlace() };
        if (changedFolder) history.pushState(entry, '', galleryAddress(null));
        else {
          history.replaceState(entry, '', galleryAddress(null));
          return;
        }
      }
      var place = currentFolderPlace(history.state?.streamGallery);
      applyGalleryPlace(place);
      window.scrollTo({ top: 0, behavior: 'instant' });
      rebuildGallery(place);
    }
  });

  function paintContainsChoice(button) {
    var selected = button.dataset.has === (state.has || '');
    button.classList.toggle('selected', selected);
    button.setAttribute('aria-pressed', String(selected));
    if (button.dataset.legacyFilter) button.hidden = !selected;
  }

  function refreshContainsHighlight() {
    header._containsSection?.querySelectorAll('.menu-item').forEach(paintContainsChoice);
  }

  var objectClassesPopulated = false;
  function updateObjectClassOptions(classes) {
    if (objectClassesPopulated || !classes || classes.length === 0 || !header._containsSection) return;
    objectClassesPopulated = true;
    var section = header._containsSection;
    section.appendChild(el('div', { class: 'menu-divider' }));
    classes.forEach(function (cls) {
      var item = el('button', { type: 'button', class: 'menu-item', 'data-has': cls, 'aria-pressed': 'false' });
      item.textContent = cls;
      item.addEventListener('click', function () {
        state.has = cls;
        refreshContainsHighlight();
        resetAndLoad();
      });
      section.appendChild(item);
    });
  }

  function showEmptyState() {
    hideEmptyState();
    var empty = el('div', { class: 'empty', id: 'empty-state' },
      '<div class="empty-mark"></div><h2>Nothing here yet</h2>');
    if (state.q || state.type || state.album || state.creator || state.has || state.dateFrom || state.dateTo || state.resolution) {
      empty.querySelector('h2').textContent = state.has === 'favorite' && !state.q ? 'No favorites in this view' : 'No matching media';
      var clear = el('button', { type: 'button', class: 'dashboard-next empty-scan-btn' }, 'Clear filters');
      clear.onclick = function () { clearGalleryFilters(); resetAndLoad(); };
      empty.appendChild(clear);
      main.appendChild(empty);
      return;
    }
    if (state.sort === 'folder' && state.subfolder) {
      var reason = el('p'); reason.textContent = 'No indexed media matches this view under ' + state.subfolder + '.';
      var widen = el('button', { type: 'button', class: 'dashboard-next empty-scan-btn' }, 'Browse entire library folder');
      widen.onclick = function () { state.subfolder = ''; resetAndLoad(); };
      empty.append(reason, widen); main.appendChild(empty); return;
    }
    var detail = el('p', { role: 'status' }, 'Scan your media folder to import local files.');
    empty.appendChild(detail);
    var scan = el('button', { type: 'button', class: 'dashboard-next empty-scan-btn' }, 'Scan library now');
    scan.onclick = async function () {
      if (await queueLibraryScan(scan, false, state.folder)) {
        detail.textContent = 'Scan requested. Open Dashboard to follow its progress.';
        scan.disabled = true;
      }
    };
    empty.appendChild(scan);
    main.appendChild(empty);
  }
  function hideEmptyState() {
    var existing = document.getElementById('empty-state');
    if (existing) existing.remove();
  }


  var tileViewportObserver = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      var tile = entry.target;
      tile._nearViewport = entry.isIntersecting;
      if (entry.isIntersecting) hydrateTile(tile);
      else dehydrateTile(tile);
    });
  }, { rootMargin: '1000px' });

  var warmImages = new Map();
  var warmImageBytes = 0;

  function takeWarmImage(url) {
    var entry = warmImages.get(url);
    if (!entry) return null;
    warmImages.delete(url);
    warmImageBytes -= entry.bytes;
    return entry.image;
  }

  function rememberImage(image) {
    if (dataSaverMode || !image.complete || !image.naturalWidth || !image.currentSrc) return false;
    if (image.dataset.animated === 'true') return false;
    var sourceWidth = Number(new URL(image.currentSrc).searchParams.get('w')) || image.naturalWidth;
    var bytes = Math.max(sourceWidth, image.naturalWidth) ** 2 * image.naturalHeight / image.naturalWidth * 4;
    var budget = 24 * 1024 * 1024;
    if (bytes > budget) return false;
    takeWarmImage(image.dataset.src);
    warmImages.set(image.dataset.src, { image: image, bytes: bytes });
    warmImageBytes += bytes;
    while (warmImages.size > 96 || warmImageBytes > budget) takeWarmImage(warmImages.keys().next().value);
    return true;
  }

  function dehydrateTile(tile, force) {
    if (!tile._hydrated || (!force && (tile._nearViewport || tile.contains(document.activeElement) || tile.matches(':hover')))) return;
    window.StreamActivity.leave(tile);
    bg?.unwatchTile(tile);
    if (tile._item.type === 'video') {
      autoplayObserver.unobserve(tile);
      previewController.forget(tile);
    }
    var image = tile.querySelector('img.tile-media');
    if (image) {
      lazyObserver.unobserve(image);
      if (!rememberImage(image)) {
        image.removeAttribute('srcset');
        image.removeAttribute('src');
      }
    }
    tile.replaceChildren();
    tile._hydrated = false;
    delete tile.dataset.hydrated;
  }

  var lazyObserver = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return;
      var img = entry.target;
      if (img.dataset.srcset) img.srcset = img.dataset.srcset;
      img.src = img.dataset.src;
      lazyObserver.unobserve(img);
    });
  }, { rootMargin: dataSaverMode ? '100px' : '500px' });

  var backgroundBusy;
  function updateBackgroundBusy() {
    var activeVideo=lb && lb.open ? viewerVideo() : null;
    var busy=Boolean((previewController && previewController.running.size) || (activeVideo && !activeVideo.paused));
    if (busy === backgroundBusy) return;
    backgroundBusy = busy;
    document.documentElement.toggleAttribute('data-render-busy',busy);
    if (bg) bg.setBusy(busy);
  }

  function currentPreviewSource() {
    return lightweightGallery ? 'preview' : previewSource;
  }

  function previewUrl(item) {
    if (currentPreviewSource() === 'original') return item.urls.original;
    var url = item.urls.preview;
    return !CONFIG.videoPreviewReadiness || item._readyPreview === url || previewMemory?.has(url) ? url : null;
  }

  function fetchablePreviewUrl(url) {
    return CONFIG.videoPreviewReadiness ? url + (url.includes('?') ? '&' : '?') + 'requireReady=1' : url;
  }

  var previewMemory = window.StreamPreviewMemory.create({ budget: previewMemoryMiB * 1024 ** 2 });
  var previewController = window.StreamPreviewController.create({
    enabled: function () { return autoplayEnabled && !dataSaverMode; },
    blocked: function () { return Boolean(restoreTask) || document.hidden || document.body.classList.contains('lb-open'); },
    limit: function () { return previewCount; },
    centerDistance: previewCenterDistance,
    attach: attachVideoPreview, source: previewUrl, onChange: updateBackgroundBusy,
    retain: function (video) { return video._previewOptimized; },
    onFailure: function (tile, video) {
      if (!video._previewOptimized) return;
      if (video._previewMemoryLease) previewMemory.discard(tile._item.urls.preview);
      tile._item._readyPreview = null;
      schedulePreviewReadiness(60);
    }
  });
  var runningPreviews = previewController.running;
  var inViewVideoTiles = previewController.inView;
  function updatePreviewVisibility(entries) {
    entries.forEach(function (entry) {
      if (entry.target._hydrated) previewController.setVisible(entry.target, entry.isIntersecting);
    });
    if (entries.length) {
      var candidates = pendingPreviewRequest?.candidates;
      if (candidates && !Array.from(inViewVideoTiles).some(function (tile) { return candidates.has(tile._item.id); })) cancelPreviewReadiness();
      schedulePreviewReadiness(60);
    }
  }
  var autoplayObserver = new IntersectionObserver(updatePreviewVisibility);

  var scrollObserver = new IntersectionObserver(function (entries) {
    if (entries.at(-1).isIntersecting) loadMore();
  }, { rootMargin: '900px' });

  function attachVideoPreview(tile, item, source) {
    var video = document.createElement('video');
    var optimized = source === item.urls.preview;
    var progress = tile._previewProgress = el('div', { class: 'tile-preview-progress is-preparing', 'aria-hidden': 'true' });
    var clock = el('span', { class: 'tile-preview-clock mono' });
    clock.textContent = optimized ? 'Preparing preview…' : 'Opening preview…';
    var track = el('span', { class: 'tile-preview-segments' });
    progress.append(clock, track);
    var segments, bars, fills, span, lastSecond;
    function configureProgress() {
      segments = optimized && item.previewTimeline?.length ? item.previewTimeline : [{ start: 0, duration: item.duration || video.duration }];
      span = segments.reduce(function (total, segment) { return total + segment.duration; }, 0);
      if (!(span > 0) || !Number.isFinite(span)) return;
      fills = [];
      lastSecond = -1;
      bars = segments.map(function (segment) {
        var cell = el('span');
        cell.style.flexGrow = String(segment.duration);
        track.appendChild(cell);
        return cell;
      });
    }
    configureProgress();

    function updateProgress() {
      if (infoMode !== 'details') return;
      if (!bars) configureProgress();
      if (!bars) return;
      var elapsed = Math.min(span, video.currentTime);
      var sourceTime = 0;
      for (var i = 0; i < segments.length; i++) {
        var segment = segments[i];
        var within = Math.max(0, Math.min(segment.duration, elapsed));
        var filled = Math.round(100 * within / segment.duration);
        if (fills[i] !== filled) {
          fills[i] = filled;
          bars[i].style.setProperty('--filled', filled + '%');
        }
        if (elapsed >= 0) sourceTime = segment.start + within;
        elapsed -= segment.duration;
      }
      var second = Math.floor(sourceTime);
      if (lastSecond !== second) {
        lastSecond = second;
        clock.textContent = compactTimePair(second, item.duration || span);
      }
    }

    video.className = 'tile-media tile-video-el';
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.preload = 'auto';
    video._streamItem = item;
    video._previewOptimized = optimized;
    tile._video = video;
    var lease = optimized && previewMemory.take(source);
    if (lease) video._previewMemoryLease = lease;
    video.src = lease?.url || (optimized ? fetchablePreviewUrl(source) : source);

    video.addEventListener('error', function () {
      if (tile._video !== video) return;
      video.classList.remove('has-frame');
      if (video._previewMemoryLease) {
        previewMemory.discard(source);
        video._previewMemoryLease.release();
        video._previewMemoryLease = null;
        video.src = fetchablePreviewUrl(source);
      } else if (!optimized && item.urls.preview) {
        optimized = true;
        video._previewOptimized = true;
        source = item.urls.preview;
        track.replaceChildren();
        bars = null;
        video.src = fetchablePreviewUrl(source);
      } else {
        previewController.fail(tile, video);
        return;
      }
      video._previewRestarting = true;
      video.play().catch(function () { previewController.fail(tile, video); });
    });
    video.addEventListener('loadeddata', function () {
      if (tile._video !== video) return;
      video.classList.add('has-frame');
    }, { once: true });
    video.addEventListener('timeupdate', updateProgress);
    video.addEventListener('playing', function () {
      if (tile._video !== video) return;
      tile._previewFailures = 0;
      tile._previewRetryAfter = 0;
      video._previewRestarting = false;
      video.classList.add('has-frame', 'playing');
      progress.classList.remove('is-preparing');
      progress.hidden = false;
      updateProgress();
      if (optimized && !video._previewMemoryLease && !video._previewMemoryRequested && !document.hidden) {
        video._previewMemoryRequested = true;
        void previewMemory.acquire(source, fetchablePreviewUrl(source)).then(function (next) { next?.release(); });
      }
    });
    video.addEventListener('pause', function () {
      video.classList.remove('playing');
      progress.hidden = true;
    });
    tile.append(video, progress);
    return video;
  }

  function refillPreviews() {
    previewController.schedule();
    schedulePreviewReadiness(60);
  }
  function resumeGalleryPreviews() {
    if (document.hidden) {
      cancelPreviewReadiness();
      previewController.suspend();
      previewMemory.cancelDownloads();
      return;
    }
    updatePreviewVisibility(autoplayObserver.takeRecords());
    previewController.resume();
    schedulePreviewReadiness(60);
  }
  document.addEventListener('visibilitychange', resumeGalleryPreviews);
  window.addEventListener('focus', resumeGalleryPreviews);

  function clearPreviewMemory() {
    cancelPreviewReadiness();
    previewController.clear();
    previewMemory.clear();
  }
  async function signOut() {
    var response = await fetch('/api/logout', { method: 'POST' });
    if (!response.ok) throw Error('Could not sign out.');
    try { localStorage.setItem('stream-signed-out', String(Date.now())); } catch (_) {}
    clearPreviewMemory();
    clearGalleryPlaces();
    location.replace('/');
  }
  window.StreamSignOut = signOut;
  window.addEventListener('storage', function (event) {
    if (event.key !== 'stream-signed-out') return;
    clearPreviewMemory();
    clearGalleryPlaces();
    location.replace('/');
  });

  var revalidatePreviewTab = false;
  window.addEventListener('pagehide', function () {
    revalidatePreviewTab = previewMemoryMiB > 0 || previewMemory.stats().bytes > 0;
    if (revalidatePreviewTab) clearPreviewMemory();
  });
  window.addEventListener('pageshow', function (event) {
    if (event.persisted && revalidatePreviewTab) location.reload();
  });

  function creatorColor(name) {return window.StreamLayout.color(name,storageGet('stream-artist-palette','default'));}

  function compactDuration(value) {
    return value < 60 ? Math.floor(value) + 's' : formatDuration(Math.floor(value));
  }

  function compactTimePair(elapsed, total) {
    return total < 60 ? Math.floor(elapsed) + '/' + Math.floor(total) + 's'
      : formatDuration(Math.floor(elapsed)) + '/' + formatDuration(Math.floor(total));
  }

  function mediaDisplayFolder(item) {
    var folder = item.album || '';
    var base = [window.StreamFolders?.selectedPath(), state.subfolder].filter(Boolean).join('/');
    if (!base) return folder;
    if (folder === base) return '';
    if (folder.startsWith(base + '/')) return folder.slice(base.length + 1);
    return '';
  }

  var pendingSizes = new Map();

  async function savePreferences(item, changes) {
    var response = await fetch('/api/items/' + encodeURIComponent(item.id) + '/preferences', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true,
      body: JSON.stringify({ mediaId: item.mediaId, ...changes })
    });
    var data = await response.json();
    if (!response.ok) throw Error(data.error || 'Could not save media preferences.');
    return data;
  }

  function toggleTileSize(tile) {
    var item = tile?._item;
    if (!item || !isAdmin) return;
    var pending = pendingSizes.get(item.mediaId);
    var expanded = !tileExpanded(item);
    var saved = pending || { last: item.tileExpanded };
    saved.wanted = expanded;
    pendingSizes.set(item.mediaId, saved);
    item.tileExpanded = expanded;
    tile.classList.toggle('tile-expanded', expanded);
    remeasureAndReflow();
    if (!pending) void saveTileSize(item, saved);
  }

  async function saveTileSize(item, saved) {
    try {
      while (saved.wanted !== saved.last) {
        var target = saved.wanted;
        await savePreferences(item, { tileExpanded: target });
        saved.last = target;
      }
    } catch (error) {
      item.tileExpanded = saved.last;
      galleryWindow.updateItem(item.id, { tileExpanded: saved.last });
      var tile = grid.querySelector('[data-item-id="' + CSS.escape(item.id) + '"]');
      tile?.classList.toggle('tile-expanded', tileExpanded(item));
      remeasureAndReflow();
      showToast(error.message || 'Could not save tile size.', 'error');
    } finally {
      pendingSizes.delete(item.mediaId);
    }
  }

  function addTile(item, parent, restoreCursor) {
    var tile = el('li', { class: 'tile', tabindex: '0', role: 'button', 'aria-label': 'Open ' + item.filename, 'data-item-id': item.id });
    tile.style.background = item.color;
    tile._item = item;
    tile._restoreCursor = restoreCursor;
    tile.addEventListener('pointerenter', function (event) {
      hydrateTile(tile);
      window.StreamActivity.hover(tile, item, event);
      if (item.type === 'video' && canHover) {
        previewController.setHovered(tile, true);
        schedulePreviewReadiness(60);
      }
      if (bg) bg.setHoverColor(item.color);
    });
    tile.addEventListener('pointerleave', function () {
      window.StreamActivity.leave(tile);
      if (item.type === 'video' && canHover) previewController.setHovered(tile, false);
      dehydrateTile(tile);
    });
    tile.addEventListener('focusin', function () {
      hydrateTile(tile);
      if (item.type === 'video' && canHover) {
        previewController.setFocused(tile, tile.matches(':focus-visible') || Boolean(tile.querySelector(':focus-visible')));
        schedulePreviewReadiness(60);
      }
    });
    tile.addEventListener('focusout', function () {
      if (item.type === 'video' && canHover) previewController.setFocused(tile, false);
      queueMicrotask(function () { dehydrateTile(tile); });
    });
    if (item.type === 'video') tile.classList.add('video-tile');
    tile.classList.toggle('tile-expanded', tileExpanded(item));
    tile.addEventListener('click', function (event) {
      if (event.detail > 0) window.StreamActivity.record(item, 'click');
      openLightbox(item, true);
    });
    tile.addEventListener('keydown', function (e) {
      if (e.target !== tile) return;
      if (e.key !== 'Enter') return;
      e.preventDefault();
      openLightbox(item, true);
    });
    tile.addEventListener('mousedown', function (event) { if (event.button === 1) event.preventDefault(); });
    tile.addEventListener('auxclick', function (event) {
      if (event.button !== 1) return;
      event.preventDefault();
      toggleTileSize(tile);
    });

    (parent || grid).appendChild(tile);
    applySpan(tile, item);
    tileViewportObserver.observe(tile);
  }

  function hydrateTile(tile) {
    if (tile._hydrated || !tile.isConnected) return;
    tile._hydrated = true;
    tile.dataset.hydrated = 'true';
    var item = tile._item;
    bg?.watchTile(tile, item.color);
    var sourceLabel = el('span', { class: 'tile-source' });
    var originName = el('strong'); originName.textContent = item.filename;
    sourceLabel.appendChild(originName);
    var folder = mediaDisplayFolder(item);
    if (folder) {
      var originSub = el('small'); originSub.textContent = folder;
      sourceLabel.appendChild(originSub);
    }
    tile.appendChild(sourceLabel);

    var smallest = lightweightGallery ? item.urls.thumbSrcset?.match(/^(\S+) \d+w(?:,|$)/)?.[1] : null;
    var thumbnail = smallest || item.urls.thumb;
    var retained = takeWarmImage(thumbnail);
    var img = retained || el('img', { class: 'tile-media', alt: '' });
    if (!retained) {
      img.dataset.src = thumbnail;
      if (item.isAnimated) img.dataset.animated = 'true';
      if (!lightweightGallery && item.urls.thumbSrcset) img.dataset.srcset = item.urls.thumbSrcset;
      img.addEventListener('load', function () { img.classList.add('loaded'); window.StreamDiagnostics?.thumbnailLoaded(img); });
    }
    tile.appendChild(img);
    if (!retained) lazyObserver.observe(img);

    if (item.type === 'video') {
      if (item.duration) {
        tile.appendChild(el('span', { class: 'tile-duration mono' }, compactDuration(item.duration)));
      }
      if (!dataSaverMode) autoplayObserver.observe(tile);
    }

    applySpan(tile, item);
  }


  var savingFavorites = new Set();
  function isFavorite(item) {
    return item.favorite === true || item.pinned === true || item.bookmarked === true;
  }
  function toggleFavorite(item) {
    if (!item || !isAdmin || savingFavorites.has(item.id)) return;
    savingFavorites.add(item.id);
    lightbox.favoriteBtn.setAttribute('aria-busy', 'true');
    var changes = { favorite: !isFavorite(item), pinned: false, bookmarked: false };
    savePreferences(item, changes)
      .then(function (data) {
        Object.assign(item, changes);
        galleryWindow.updateItem(item.id, changes);
        if (lb.open && lb.item.id === item.id) {
          Object.assign(lb.item, changes);
          lb.favoriteRevision++;
          paintFavorite();
        }
        if (['favorite', 'pinned', 'bookmarked'].includes(state.has)) resetAndLoad();
        var message = changes.favorite ? 'Added to Favorites' : 'Removed from Favorites';
        var diskTag = data.diskTag;
        if (diskTag?.state === 'synced') {
          if (diskTag.kind === 'finder') message += ' · Finder tag updated';
          else message += ' · Disk flag updated';
        } else if (diskTag?.state === 'read-only') message += ' · Enable disk tags in Manage folders';
        else if (diskTag?.state === 'changed') message += ' · Scan the changed file to update its disk tag';
        else if (diskTag?.state === 'unavailable') message += ' · Disk tag unavailable';
        showToast(message, 'success');
      }).catch(function (error) { showToast(error.message, 'error'); })
      .finally(function () {
        savingFavorites.delete(item.id);
        if (lb.open && lb.item.id === item.id) paintFavorite();
      });
  }
  function paintFavorite() {
    var active = isFavorite(lb.item);
    lightbox.favoriteBtn.classList.toggle('active', active);
    lightbox.favoriteBtn.setAttribute('aria-pressed', String(active));
    lightbox.favoriteBtn.setAttribute('aria-busy', String(savingFavorites.has(lb.item.id)));
    lightbox.favoriteBtn.title = (active ? 'Remove from Favorites' : 'Add to Favorites') + ' (L)';
  }
  var deletedItems = new Map();
  function deletedItem(item) {
    return Boolean(item && deletedItems.has(item.id) && deletedItems.get(item.id) === item.sourceVersion);
  }
  function forgetMissingItem(item) {
    if (!item || deletedItem(item)) return;
    deletedItems.set(item.id, item.sourceVersion);
    galleryWindow.removeItem(item.id);
    if (state.done && galleryWindow.empty()) showEmptyState();
    if (lb.open && lb.item.id === item.id) {
      stopSlideshow();
      var next = viewerNeighbor(1) || viewerNeighbor(-1);
      if (next) navigateToItem(next);
      else closeLightbox();
    }
    showToast('Original unavailable. Removed the stale thumbnail from the gallery.', 'warning');
    fetchLibraryStatus();
  }
  function restoreDeletedItem(restored) {
    deletedItems.delete(restored.id);
    rebuildGallery(currentFolderPlace(history.state?.streamGallery));
    if (lb.open) readViewerNeighbors(lb.item.id);
    fetchLibraryStatus();
  }
  function trashViewedItem() {
    var item = lb.item;
    if (!item || !isAdmin) return;
    if (!window.StreamMediaTrash?.enabled()) {
      showToast('Enable deletion in Manage folders, then select Update Docker to load folders.', 'warning');
      return;
    }
    window.StreamMediaTrash.deleteOriginal(item, function () {
      deletedItems.set(item.id, item.sourceVersion);
      galleryWindow.removeItem(item.id);
      if (state.done && galleryWindow.empty()) showEmptyState();
      if (lb.open && lb.item.id === item.id) {
        stopSlideshow();
        var next = viewerNeighbor(1) || viewerNeighbor(-1);
        var video = viewerVideo();
        if (isViewerFullscreen(video)) exitFullscreen(video).catch(function () {});
        if (next) navigateToItem(next);
        else closeLightbox();
      }
      fetchLibraryStatus();
    }, restoreDeletedItem, showToast);
  }

  function installMediaZoom(media) {
    media._streamZoom?.abort();
    media._streamZoom = new AbortController();
    var options = { signal: media._streamZoom.signal };
    var scale = parseFloat(media.style.getPropertyValue('--zoom')) || 1;
    var x = parseFloat(media.style.getPropertyValue('--pan-x')) || 0;
    var y = parseFloat(media.style.getPropertyValue('--pan-y')) || 0;
    var points = new Map(), distance = 0;
    function paint() {
      x = Math.max(-media.clientWidth * (scale-1)/2, Math.min(media.clientWidth * (scale-1)/2, x));
      y = Math.max(-media.clientHeight * (scale-1)/2, Math.min(media.clientHeight * (scale-1)/2, y));
      media.style.setProperty('--zoom', scale); media.style.setProperty('--pan-x', x + 'px'); media.style.setProperty('--pan-y', y + 'px');
      lightbox.mediaWrap.dataset.zoomed = String(scale > 1.01);
    }
    function gap() { var a = Array.from(points.values()); return a.length === 2 ? Math.hypot(a[0].x-a[1].x, a[0].y-a[1].y) : 0; }
    media.addEventListener('pointerdown', function (e) { if (e.pointerType === 'mouse' && scale === 1) return; points.set(e.pointerId, {x:e.clientX,y:e.clientY}); distance=gap(); if (points.size > 1 || scale > 1) media.setPointerCapture(e.pointerId); }, options);
    media.addEventListener('pointermove', function (e) {
      var old=points.get(e.pointerId); if (!old) return;
      points.set(e.pointerId,{x:e.clientX,y:e.clientY});
      if (points.size === 2) { var d=gap(); if (distance) scale=Math.max(1,Math.min(5,scale*d/distance)); distance=d; }
      else if (scale > 1) { x+=e.clientX-old.x; y+=e.clientY-old.y; }
      paint();
    }, options);
    function release(e) { points.delete(e.pointerId); distance=gap(); }
    media.addEventListener('pointerup', release, options); media.addEventListener('pointercancel', release, options);
    media.addEventListener('lostpointercapture', release, options);
    media.addEventListener('dblclick', function (e) { e.preventDefault(); scale=scale>1 ? 1 : 2; x=y=0; paint(); }, options);
    media.addEventListener('wheel', function (e) { if (!e.ctrlKey) return; e.preventDefault(); scale=Math.max(1,Math.min(5,scale-e.deltaY*.01)); paint(); }, { passive: false, signal: options.signal });
  }

  function renderSavedEditor(item) {
    var box=lightbox.savedEditor; box.innerHTML=''; if (!isAdmin) return;
    box.appendChild(el('h3', {}, 'Crop & trim · Beta'));
    box.appendChild(el('p', {}, 'Save replaces this media and keeps the original in .vidstream-originals. Rotate, brightness and volume above are viewing controls only.'));
    var fields={};
    function field(key,label,value,max) {
      var wrap=el('label', {class:'edit-field'}); wrap.appendChild(el('span',{},label));
      var input=el('input',{type:'number',min:'0',step:key==='start'||key==='end'?'0.1':'1',value:String(value),'aria-label':label});
      if (max) input.max=String(max); fields[key]=input; wrap.appendChild(input); box.appendChild(wrap);
    }
    field('x','Left (pixels)',0,item.width); field('y','Top (pixels)',0,item.height);
    field('width','Crop width',item.width,item.width); field('height','Crop height',item.height,item.height);
    field('maxWidth','Output width',item.width,item.width);
    fields.width.addEventListener('input', function () { if (Number(fields.maxWidth.value)>Number(fields.width.value)) fields.maxWidth.value=fields.width.value; });
    if (item.type==='video') { field('start','Start (seconds)',0,item.duration); field('end','End (seconds)',item.duration,item.duration); }
    var preview=el('button',{class:'dashboard-next'},'Preview crop / trim');
    preview.addEventListener('click',function () {
      var media=lightbox.mediaWrap.querySelector('img') || viewerVideo();
      var x=Number(fields.x.value),y=Number(fields.y.value),w=Number(fields.width.value),h=Number(fields.height.value);
      var factor=Math.min(media.clientWidth/item.width,media.clientHeight/item.height);
      var mx=(media.clientWidth-item.width*factor)/2,my=(media.clientHeight-item.height*factor)/2;
      media.style.clipPath='inset('+(my+y*factor)+'px '+(mx+(item.width-x-w)*factor)+'px '+(my+(item.height-y-h)*factor)+'px '+(mx+x*factor)+'px)';
      if (fields.start) { media.currentTime=Number(fields.start.value); media.ontimeupdate=function () { if (media.currentTime>=Number(fields.end.value)) media.pause(); }; media.play().catch(function () {}); }
    });
    box.appendChild(preview);
    var message=el('p', {'aria-live':'polite'});
    var save=el('button',{class:'dashboard-next'},'Save edit & keep original');
    save.addEventListener('click',function () {
      var body={}; Object.keys(fields).forEach(function(k){body[k]=Number(fields[k].value);});
      save.disabled=true; message.textContent='Saving and rebuilding previews… You can keep browsing.';
      fetch('/api/items/'+encodeURIComponent(item.id)+'/edit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
        .then(function(r){return r.json().then(function(j){if(!r.ok)throw Error(j.error);return j;});})
        .then(function(j){showToast(j.warning || 'Edit saved. Original archived.', j.warning ? 'warning' : 'success'); if(lb.item && lb.item.id===item.id) closeLightbox(); resetAndLoad();})
        .catch(function(e){message.textContent=e.message; save.disabled=false;});
    });
    box.appendChild(save); box.appendChild(message);
  }

  function buildLightbox() {
    var root = el('div', { class: 'lightbox', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Media viewer', 'aria-hidden': 'true', tabindex: '-1' });
    root.inert = true;
    var focusStart = el('span', { class: 'viewer-focus-guard', tabindex: '0' });
    var focusEnd = el('span', { class: 'viewer-focus-guard', tabindex: '0' });
    var card = el('div', { class: 'lightbox-card' });
    var bar = el('div', { class: 'lightbox-bar' });
    var heading = el('div', { class: 'lightbox-heading' });
    var caption = el('div', { class: 'lightbox-caption' });
    var metadata = el('div', { class: 'lightbox-metadata' });
    heading.append(caption, metadata);
    var counter = el('div', { class: 'frame-counter mono' }, '');
    var actions = el('div', { class: 'lightbox-actions' });
    var slideshowBtn = el('button', { class: 'icon-btn', title: 'Play slideshow', 'aria-label': 'Play slideshow' }, icon('play'));
    var editBtn = el('button', { class: 'icon-btn', title: 'Quick edit', 'aria-label': 'Quick edit' }, icon('edit'));
    var infoBtn = el('button', { class: 'icon-btn', title: 'Info', 'aria-label': 'Photo/video info' }, icon('info'));
    var statsBtn = el('button', { class: 'icon-btn', title: 'Stats for nerds', 'aria-label': 'Toggle video playback statistics', style: 'display:none' }, icon('chart'));
    var viewerSettingsBtn = el('button', { class: 'icon-btn', title: 'Playback options (/)', 'aria-label': 'Playback options', 'aria-keyshortcuts': '/', 'aria-controls': 'stream-options', 'aria-haspopup': 'dialog' }, icon('settings'));
    var speed = el('select', { class: 'player-speed', 'aria-label': 'Playback speed', title: 'Playback speed', style: 'display:none' });
    playerSpeeds.forEach(function (rate) { speed.add(new Option(rate + '×', String(rate))); });
    speed.value = String(playerSpeed(storageGet('stream-player-speed', '1')));
    var closeBtn = el('button', { class: 'icon-btn lightbox-back', title: 'Back to gallery (Esc)', 'aria-label': 'Close' }, icon('chevronLeft'));
    var fullscreenBtn = el('button', { class: 'icon-btn', type: 'button', title: 'Fullscreen (F)', 'aria-label': 'Fullscreen', 'aria-keyshortcuts': 'F' }, icon('expand'));
    var more = el('details', { class: 'lightbox-more' });
    var moreTrigger = el('summary', { class: 'icon-btn', title: 'More viewer controls', 'aria-label': 'More viewer controls' }, '⋮');
    var morePanel = el('div', { class: 'lightbox-more-panel' });
    more.append(moreTrigger, morePanel);
    var playVideoBtn = el('button', { type: 'button', class: 'icon-btn', hidden: true }, icon('play'));
    var muteVideoBtn = el('button', { type: 'button', class: 'icon-btn', hidden: true }, icon('volume'));
    var favoriteBtn = el('button', { class: 'icon-btn', type: 'button', title: 'Add to Favorites (L)', 'aria-label': 'Favorite', 'aria-keyshortcuts': 'L', 'aria-pressed': 'false' }, icon('star'));
    favoriteBtn.hidden = !isAdmin;
    favoriteBtn.addEventListener('click', function () { toggleFavorite(lb.item); });
    var trashBtn = el('button', { class: 'icon-btn', type: 'button', title: 'Delete (D)', 'aria-label': 'Delete media', 'aria-keyshortcuts': 'D' }, icon('trash'));
    trashBtn.hidden = !isAdmin;
    trashBtn.disabled = !window.StreamMediaTrash?.enabled();
    if (trashBtn.disabled) trashBtn.title = 'Deleting originals requires owner opt-in and a writable media mount';
    trashBtn.addEventListener('click', trashViewedItem);
    var loopBtn = el('button', { class: 'icon-btn', type: 'button', title: 'Loop this video', 'aria-label': 'Loop this video', 'aria-pressed': 'false', hidden: '' }, icon('loop'));
    loopBtn.addEventListener('click', function () { setVideoLoop(!videoLoopEnabled); });
    var carouselBtn = el('button', { class: 'icon-btn', type: 'button', title: 'Carousel (C)', 'aria-label': 'Carousel',
      'aria-keyshortcuts': 'C', 'aria-pressed': String(carouselMode) }, icon('carousel'));
    carouselBtn.classList.toggle('active', carouselMode);
    carouselBtn.addEventListener('click', function () { setCarouselMode(!carouselMode); });
    function addViewerControl(control, label) {
      control.appendChild(el('span', {}, label));
      morePanel.appendChild(control);
    }
    addViewerControl(playVideoBtn, 'Play video');
    addViewerControl(muteVideoBtn, 'Mute video');
    addViewerControl(favoriteBtn, 'Favorite');
    addViewerControl(slideshowBtn, 'Slideshow');
    addViewerControl(editBtn, 'Quick edit');
    addViewerControl(infoBtn, 'File information');
    addViewerControl(statsBtn, 'Playback statistics');
    addViewerControl(loopBtn, 'Loop video');
    var speedRow = el('label', { class: 'lightbox-speed-row' });
    speedRow.append(el('span', {}, 'Playback speed'), speed);
    morePanel.append(speedRow, counter);
    addViewerControl(trashBtn, 'Delete permanently');
    actions.append(carouselBtn, fullscreenBtn, viewerSettingsBtn, more);
    window.StreamMorph.mount(viewerSettingsBtn);
    bar.append(closeBtn, heading, actions);

    var stage = el('div', { class: 'lightbox-stage' });
    var frame = el('div', { class: 'lightbox-frame' });
    var prevBtn = el('button', { class: 'lightbox-nav prev', 'aria-label': 'Previous', 'aria-keyshortcuts': 'P', title: 'Previous item (P)' }, icon('chevronLeft'));
    var nextBtn = el('button', { class: 'lightbox-nav next', 'aria-label': 'Next', 'aria-keyshortcuts': 'N', title: 'Next item (N)' }, icon('chevronRight'));
    var mediaWrap = el('div', { class: 'lightbox-media-wrap' });
    frame.append(mediaWrap, bar, prevBtn, nextBtn);
    stage.appendChild(frame);

    var seeks = el('div', { class: 'player-seek', 'aria-label': 'Seek video', role: 'group', hidden: '' });
    var backStep = el('button', { type: 'button', title: 'Seek back (←)' }, 'Seek back');
    var forwardStep = el('button', { type: 'button', title: 'Seek forward (→)' }, 'Seek forward');
    seeks.append(backStep, forwardStep);
    morePanel.insertBefore(seeks, speedRow);

    var editPanel = el('div', { class: 'edit-panel' });
    editPanel.inert = true;
    var rotateBtn = el('button', { class: 'icon-btn', title: 'Rotate 90°', 'aria-label': 'Rotate 90 degrees' }, icon('rotate'));
    var brightnessGroup = el('div', { class: 'edit-slider-group' });
    brightnessGroup.appendChild(el('span', { class: 'edit-slider-label' }, 'Brightness'));
    var brightnessSlider = el('input', { type: 'range', min: '50', max: '150', value: '100', class: 'edit-slider' });
    brightnessGroup.appendChild(brightnessSlider);
    var volumeGroup = el('div', { class: 'edit-slider-group', style: 'display:none' });
    volumeGroup.appendChild(el('span', { class: 'edit-slider-label' }, 'Volume'));
    var volumeSlider = el('input', { type: 'range', min: '0', max: '100', value: '100', class: 'edit-slider', 'aria-label': 'Playback volume' });
    volumeGroup.appendChild(volumeSlider);
    editPanel.appendChild(rotateBtn);
    editPanel.appendChild(brightnessGroup);
    editPanel.appendChild(volumeGroup);
    var savedEditor = el('div', { class:'saved-editor' });
    editPanel.appendChild(savedEditor);

    var infoPanel = el('div', { class: 'info-panel' });
    infoPanel.inert = true;
    var infoHeader = el('div', { class: 'info-panel-header' });
    infoHeader.appendChild(el('span', {}, 'Info'));
    var infoCloseBtn = el('button', { class: 'icon-btn', 'aria-label': 'Close info' }, icon('close'));
    infoHeader.appendChild(infoCloseBtn);
    var infoList = el('dl', { class: 'info-list' });
    infoPanel.appendChild(infoHeader);
    infoPanel.appendChild(infoList);

    var footer = el('div', { class: 'lightbox-footer status-dock-surface', role: 'group', 'aria-label': 'Viewer status dock' });
    var statusContent = el('div', { class: 'viewer-status-grid', id: 'viewer-status', role: 'group', 'aria-label': 'Viewer status' });
    var statusReveal = buildStatusReveal(statusContent, 'viewer status');
    var statusLeft = el('div', { class: 'viewer-status-side' });
    var statusRight = el('div', { class: 'viewer-status-side' });
    var sourceStats = el('div', { class: 'lightbox-stats-text lightbox-source-stats', role: 'region', 'aria-label': 'Source and viewport statistics', tabindex: '0' });
    var playbackStats = el('div', { class: 'lightbox-stats-text', role: 'region', 'aria-label': 'Playback statistics', tabindex: '0' });
    var playback = el('div', { class: 'lightbox-playback-stats' });
    var hideStats = el('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Hide playback statistics', title: 'Hide playback statistics' }, icon('close'));
    hideStats.onclick = function () {
      setVideoStatsEnabled(false);
      moreTrigger.focus({ preventScroll: true });
    };
    playback.append(playbackStats, hideStats);
    statusLeft.append(sourceStats);
    statusRight.append(playback);
    statusContent.append(statusLeft, statusRight);
    footer.appendChild(statusContent);
    var timeline = window.StreamPlayerTimeline.mount(el, icon, formatDuration, {
      toggleMute: togglePlayerMute,
      changeVolume: changePlayerVolume,
      promote: activateScrubVideo,
      retire: function (video) { bg?.detachAudio(video); },
      state: function (paused) {
        var label = paused ? 'Play video' : 'Pause video';
        if (playVideoBtn.lastElementChild.textContent === label) return;
        playVideoBtn.querySelector('svg').outerHTML = icon(paused ? 'play' : 'pause');
        playVideoBtn.lastElementChild.textContent = label;
      },
      stagingBlocked: function (video) { return pictureInPictureRequest === video || inPictureInPicture(video); },
      failed: function () { showToast('The video could not start. Try playing it again.', 'error'); }
    });
    stage.appendChild(timeline.root);
    card.append(stage, footer);
    placeTimeline(timeline, storageGet('stream-player-timeline', 'bottom-center'));
    timeline.setAppearance(infoMode === 'clean' ? 'invisible' : storageGet('stream-player-timeline-appearance', 'invisible'));
    timeline.setLoopFeedback?.(readLoopFeedback());
    timeline.setSeekSeconds(Number(storageGet('stream-player-seek-step', '3')));
    timeline.paintAudio(playerAudio.muted, playerAudio.volume);
    muteVideoBtn.lastElementChild.textContent = playerAudio.muted ? 'Unmute video' : 'Mute video';
    playVideoBtn.onclick = timeline.togglePlayback;
    muteVideoBtn.onclick = togglePlayerMute;
    backStep.onclick = function () { timeline.seekStep(-1); };
    forwardStep.onclick = function () { timeline.seekStep(1); };
    root.appendChild(focusStart);
    root.appendChild(card);
    card.appendChild(buildRestoreControls());
    root.appendChild(focusEnd);
    card.appendChild(editPanel);
    card.appendChild(infoPanel);
    var carousel = window.StreamCarousel.mount(stage, frame, footer, function (item, focusStrip) {
      stopSlideshow();
      navigateToItem(item, false, focusStrip);
    }, setCarouselCount, fetchablePreviewUrl);
    footer.insertBefore(statusReveal, statusContent);
    var statusDock = bindStatusDock(footer, statusContent, statusReveal, 'viewer status');
    function viewerControls() {
      return Array.from(root.querySelectorAll('.lightbox-card :is(button:not(:disabled),a[href],summary,select,input,video[controls],[tabindex="0"]),.notification-action:not(:disabled)')).filter(function (node) {
        return node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden' && !node.closest('[inert]');
      });
    }
    focusStart.addEventListener('focus', function () { var controls = viewerControls(); (controls[controls.length - 1] || closeBtn).focus(); });
    focusEnd.addEventListener('focus', function () { var controls = viewerControls(); (controls[0] || closeBtn).focus(); });

    closeBtn.addEventListener('click', function () { stopSlideshow(); closeLightbox(); });
    root.addEventListener('click', function (e) { if (e.target === root) { stopSlideshow(); closeLightbox(); } });
    root.addEventListener('pointerdown', function (e) { if (more.open && !more.contains(e.target)) more.open = false; });
    root.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || !more.open || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      more.open = false;
      moreTrigger.focus({ preventScroll: true });
    });
    prevBtn.addEventListener('click', function () { stopSlideshow(); navigate(-1); });
    nextBtn.addEventListener('click', function () { stopSlideshow(); navigate(1); });
    fullscreenBtn.addEventListener('click', toggleViewerFullscreen);
    slideshowBtn.addEventListener('click', toggleSlideshow);
    statsBtn.addEventListener('click', function () {
      setVideoStatsEnabled(!videoStatsEnabled);
      if (videoStatsEnabled && statusDockMode === 'auto') {
        more.open = false;
        statusDock.show();
      }
    });
    viewerSettingsBtn.addEventListener('click', openPlaybackOptions);
    speed.addEventListener('change', function () { setPlayerSpeed(speed.value); });

    editBtn.addEventListener('click', function () {
      editPanel.classList.toggle('open');
      editPanel.inert = !editPanel.classList.contains('open');
      editBtn.classList.toggle('active', editPanel.classList.contains('open'));
      infoPanel.classList.remove('open');
      infoPanel.inert = true;
      infoBtn.classList.remove('active');
      more.open = false;
      (editPanel.inert ? moreTrigger : rotateBtn).focus({ preventScroll: true });
    });
    infoBtn.addEventListener('click', function () {
      infoPanel.classList.toggle('open');
      infoPanel.inert = !infoPanel.classList.contains('open');
      if (!infoPanel.inert) renderInfoPanel(lb.item);
      infoBtn.classList.toggle('active', infoPanel.classList.contains('open'));
      editPanel.classList.remove('open');
      editPanel.inert = true;
      editBtn.classList.remove('active');
      more.open = false;
      (infoPanel.inert ? moreTrigger : infoCloseBtn).focus({ preventScroll: true });
    });
    infoCloseBtn.addEventListener('click', function () {
      infoPanel.classList.remove('open');
      infoPanel.inert = true;
      moreTrigger.focus({ preventScroll: true });
      infoBtn.classList.remove('active');
    });

    rotateBtn.addEventListener('click', function () {
      editState.rotation = (editState.rotation + 90) % 360;
      applyEditState();
    });
    brightnessSlider.addEventListener('input', function () {
      editState.brightness = Number(brightnessSlider.value);
      applyEditState();
    });
    volumeSlider.addEventListener('input', function () {
      setPlayerAudio(Number(volumeSlider.value) / 100, false);
    });

    return {
      favoriteBtn: favoriteBtn, loopBtn: loopBtn, viewerSettingsBtn: viewerSettingsBtn, savedEditor: savedEditor,
      carousel: carousel, carouselBtn: carouselBtn, timeline: timeline,
      root: root, card: card, frame: frame, speed: speed, speedRow: speedRow, closeBtn: closeBtn, counter: counter,
      footer: footer, focusEnd: focusEnd, statusDock: statusDock, statusLeft: statusLeft, statusRight: statusRight, sourceStats: sourceStats, playbackStats: playbackStats,
      mediaWrap: mediaWrap, prevBtn: prevBtn, nextBtn: nextBtn, more: more,
      caption: caption, metadata: metadata, seeks: seeks, slideshowBtn: slideshowBtn,
      playVideoBtn: playVideoBtn, muteVideoBtn: muteVideoBtn,
      editBtn: editBtn, infoBtn: infoBtn, statsBtn: statsBtn, editPanel: editPanel, infoPanel: infoPanel, infoList: infoList,
      rotateBtn: rotateBtn, brightnessSlider: brightnessSlider, volumeGroup: volumeGroup, volumeSlider: volumeSlider,
    };
  }

  var lb = {
    open: false,
    item: null,
    index: -1,
    total: 0,
    prev: null,
    next: null,
    generation: 0,
    favoriteRevision: 0,
    neighborsRequest: null,
    openedFromGrid: false,
    returnFocus: null,
  };

  var slideshow = { active: false, timer: null };
  function startSlideshow() {
    if (!lb.next) return;
    slideshow.active = true;
    lightbox.slideshowBtn.querySelector('svg').outerHTML = icon('pause');
    lightbox.slideshowBtn.lastElementChild.textContent = 'Pause slideshow';
    lightbox.slideshowBtn.classList.add('is-playing-slideshow');
    lightbox.slideshowBtn.title = 'Pause slideshow';
    applyVideoLoop();
    if (lb.item && lb.item.type === 'video') bindSlideshowEnded(viewerVideo());
    scheduleSlideshowAdvance();
  }
  function stopSlideshow() {
    slideshow.active = false;
    clearTimeout(slideshow.timer);
    lightbox.slideshowBtn.querySelector('svg').outerHTML = icon('play');
    lightbox.slideshowBtn.lastElementChild.textContent = 'Slideshow';
    lightbox.slideshowBtn.classList.remove('is-playing-slideshow');
    lightbox.slideshowBtn.title = 'Play slideshow';
    applyVideoLoop();
  }
  function toggleSlideshow() {
    if (slideshow.active) stopSlideshow(); else startSlideshow();
  }
  function scheduleSlideshowAdvance() {
    clearTimeout(slideshow.timer);
    if (!slideshow.active) return;
    if (lb.item && lb.item.type === 'video') return;
    slideshow.timer = setTimeout(function () {
      if (!slideshow.active) return;
      if (!lb.next) { stopSlideshow(); return; }
      navigate(1, true);
    }, 5000);
  }

  function bindSlideshowEnded(video) {
    if (!video || video._slideshowEndedBound) return;
    video._slideshowEndedBound = true;
    video.addEventListener('ended', function () {
      if (!slideshow.active || video !== viewerVideo()) return;
      if (lb.next) navigate(1, true);
      else stopSlideshow();
    });
  }

  function applyVideoLoop() {
    var video = viewerVideo();
    if (video) video.loop = videoLoopEnabled && !slideshow.active;
    lightbox.loopBtn.classList.toggle('active', videoLoopEnabled);
    lightbox.loopBtn.setAttribute('aria-pressed', String(videoLoopEnabled));
  }

  function setVideoLoop(enabled) {
    videoLoopEnabled = Boolean(enabled);
    storageSet('stream-player-loop', videoLoopEnabled ? '1' : '0');
    applyVideoLoop();
  }

  function readPlayerAudio(value) {
    var saved;
    try { saved = JSON.parse(value); } catch (_) {}
    return {
      volume: Number.isFinite(saved?.volume) ? Math.max(0, Math.min(1, saved.volume)) : 1,
      muted: saved?.muted === true
    };
  }

  function applyPlayerAudio(video) {
    if (!video) return;
    video.volume = playerAudio.volume;
    video._streamVolumeWritable = video.volume === playerAudio.volume;
    video.muted = playerAudio.muted;
  }

  function paintPlayerAudio() {
    lightbox.volumeSlider.value = String(Math.round(playerAudio.volume * 100));
    lightbox.timeline.paintAudio(playerAudio.muted, playerAudio.volume);
    lightbox.muteVideoBtn.lastElementChild.textContent = playerAudio.muted ? 'Unmute video' : 'Mute video';
    header._paintPlayerVolume?.();
  }

  function setPlayerAudio(volume, muted) {
    playerAudio = { volume: Math.max(0, Math.min(1, volume)), muted: muted };
    storageSet('stream-player-audio', JSON.stringify(playerAudio));
    applyPlayerAudio(viewerVideo());
    paintPlayerAudio();
  }

  function togglePlayerMute() {
    setPlayerAudio(playerAudio.volume, !playerAudio.muted);
  }

  function changePlayerVolume(direction) {
    var percent = Math.max(0, Math.min(100, Math.round(playerAudio.volume * 100) + direction * 5));
    setPlayerAudio(percent / 100, percent === 0 || (direction < 0 && playerAudio.muted));
    showToast(playerAudio.muted ? 'Muted' : 'Volume ' + percent + '%', { type: 'info', key: 'player-volume' });
  }

  function rememberPlayerAudio(video) {
    if (!lb.open || video !== viewerVideo()) return;
    var volume = video._streamVolumeWritable ? video.volume : playerAudio.volume;
    if (volume === playerAudio.volume && video.muted === playerAudio.muted) return;
    playerAudio = { volume: volume, muted: video.muted };
    storageSet('stream-player-audio', JSON.stringify(playerAudio));
    paintPlayerAudio();
  }

  function placeTimeline(timeline, position) {
    if (!['bottom-center', 'bottom-start', 'bottom-end', 'top-start', 'top-end'].includes(position)) position = 'bottom-center';
    timeline.root.dataset.position = position;
  }

  function setTimelinePosition(position) {
    placeTimeline(lightbox.timeline, position);
    storageSet('stream-player-timeline', lightbox.timeline.root.dataset.position);
  }

  function setTimelineAppearance(value) {
    var mode = value === 'visible' ? 'visible' : 'invisible';
    lightbox.timeline.setAppearance(mode);
    storageSet('stream-player-timeline-appearance', mode);
  }

  function readLoopFeedback() {
    return {
      visual: storageGet('stream-loop-visual', storageGet('stream-player-loop-cue', '1') === '0' ? 'none' : 'fade'),
      audible: storageGet('stream-loop-audible', '0') === '1',
      sound: storageGet('stream-loop-sound', 'boop')
    };
  }

  function setLoopFeedback(field, value) {
    storageSet('stream-loop-' + field, field === 'audible' ? (value ? '1' : '0') : value);
    lightbox.timeline.setLoopFeedback(readLoopFeedback());
  }

  function buildRestoreControls() {
    var button = el('button', { type: 'button', class: 'restore-interface', title: 'Show controls (T)', 'aria-label': 'Show controls', 'aria-keyshortcuts': 'T' }, 'Controls');
    button.onclick = function () { setInfoMode('controls'); };
    return button;
  }

  function applyInfoMode(value) {
    infoMode = infoModes.includes(value) ? value : 'controls';
    document.documentElement.dataset.infoMode = infoMode;
    if (infoMode === 'clean' && lb?.open && document.activeElement.closest?.('.lightbox-bar')) {
      lightbox.root.focus({ preventScroll: true });
    }
  }

  function setInfoMode(value) {
    applyInfoMode(value);
    storageSet('stream-info-mode', infoMode);
    if (infoMode !== 'controls') setTimelineAppearance(infoMode === 'details' ? 'visible' : 'invisible');
  }

  function toggleInfoMode() {
    setInfoMode(infoModes[(infoModes.indexOf(infoMode) + 1) % infoModes.length]);
  }

  function setSeekSeconds(seconds) {
    var step = Number(seconds);
    if (![1, 3, 5, 10].includes(step)) step = 3;
    lightbox.timeline.setSeekSeconds(step);
    storageSet('stream-player-seek-step', String(step));
  }

  function playerSpeed(value) {
    var rate = Number(value);
    return playerSpeeds.includes(rate) ? rate : 1;
  }

  function applyPlayerSpeed(value) {
    var rate = playerSpeed(value);
    lightbox.speed.value = String(rate);
    var video = viewerVideo();
    if (video) {
      video.defaultPlaybackRate = rate;
      video.playbackRate = rate;
    }
  }

  function setPlayerSpeed(value) {
    applyPlayerSpeed(value);
    storageSet('stream-player-speed', lightbox.speed.value);
  }

  window.addEventListener('storage', function (event) {
    if (event.key === 'stream-player-loop') {
      videoLoopEnabled = event.newValue === '1';
      applyVideoLoop();
    } else if (event.key === 'stream-player-audio') {
      playerAudio = readPlayerAudio(event.newValue);
      applyPlayerAudio(viewerVideo());
      paintPlayerAudio();
    } else if (event.key === 'stream-player-timeline') {
      placeTimeline(lightbox.timeline, event.newValue);
    } else if (event.key === 'stream-player-timeline-appearance') {
      lightbox.timeline.setAppearance(event.newValue);
    } else if (event.key === 'stream-info-mode') {
      applyInfoMode(event.newValue);
    } else if (['stream-loop-visual', 'stream-loop-audible', 'stream-loop-sound'].includes(event.key)) {
      lightbox.timeline.setLoopFeedback(readLoopFeedback());
    } else if (event.key === 'stream-player-seek-step') {
      lightbox.timeline.setSeekSeconds(Number(event.newValue || 3));
    } else if (event.key === 'stream-player-speed') {
      applyPlayerSpeed(event.newValue);
    }
  });

  var editState = { rotation: 0, brightness: 100 };

  function resetEditState() {
    editState.rotation = 0;
    editState.brightness = 100;
    lightbox.brightnessSlider.value = '100';
    lightbox.volumeSlider.value = String(Math.round(playerAudio.volume * 100));
    lightbox.editPanel.classList.remove('open');
    lightbox.editPanel.inert = true;
    lightbox.infoPanel.classList.remove('open');
    lightbox.infoPanel.inert = true;
    lightbox.infoBtn.classList.remove('active');
    lightbox.editBtn.classList.remove('active');
    lightbox.more.open = false;
    lightbox.mediaWrap.dataset.zoomed = 'false';
  }

  function applyEditState() {
    var media = lightbox.mediaWrap.querySelector('img') || viewerVideo();
    if (!media) return;
    media.style.setProperty('--rotation', editState.rotation + 'deg');
    media.style.setProperty('--rotation-fit', editState.rotation % 180 && lb.item ? String(Math.min(1, lightbox.mediaWrap.clientHeight / Math.max(1, media.clientWidth), lightbox.mediaWrap.clientWidth / Math.max(1, media.clientHeight))) : '1');
    media.style.filter = editState.brightness !== 100 ? 'brightness(' + editState.brightness + '%)' : '';
  }

  function formatFileSize(bytes) {
    if (!bytes && bytes !== 0) return null;
    if (bytes < 1024) return bytes + ' B';
    var units = ['KB', 'MB', 'GB', 'TB'];
    var v = bytes;
    for (var i = 0; i < units.length; i++) {
      v /= 1024;
      if (v < 1024 || i === units.length - 1) return v.toFixed(v < 10 ? 2 : 1) + ' ' + units[i];
    }
  }

  function infoRow(label, value) {
    if (value === null || value === undefined || value === '') return '';
    function escapeHtml(raw) { return String(raw).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    }); }
    return '<dt>' + escapeHtml(label) + '</dt><dd>' + escapeHtml(value) + '</dd>';
  }

  function renderInfoPanel(item) {
    var info = item.info || {};
    var metadata = info.metadata || {};
    var cam = info.camera || {};
    var tech = info.tech || {};
    var rows = '';
    rows += infoRow('Filename', info.filename);
    if(isAdmin){rows += infoRow('Permanent media ID',item.mediaId);rows += infoRow('Link ID',item.id);}
    rows += infoRow('Artist label',item.displayCreator||item.creator);
    rows += infoRow('Type', item.type === 'photo' ? 'Photo' + (item.isAnimated ? ' (animated)' : '') : 'Video');
    if (item.width && item.height) rows += infoRow('Dimensions', item.width + ' × ' + item.height);
    rows += infoRow('Size', formatFileSize(info.size));
    rows += infoRow('File location', info.path);
    rows += infoRow('Pixels', item.width && item.height ? (item.width * item.height / 1000000).toFixed(2) + ' megapixels' : null);
    rows += infoRow('Imported into Stream', info.addedAt ? new Date(info.addedAt).toLocaleString() : null);
    rows += infoRow('File modified', info.mtime ? new Date(info.mtime).toLocaleString() : null);
    rows += infoRow('File created', info.birthtime ? new Date(info.birthtime).toLocaleString() : null);
    rows += infoRow('Download date', 'Not recorded by most media files');
    var labels = {Make:'Device maker',Model:'Device model',Software:'Software',DateTimeOriginal:'Shot date (embedded)',CreateDate:'Created date (embedded)',GPSLatitude:'Latitude',GPSLongitude:'Longitude',GPSAltitude:'Altitude',MIMEType:'File format',scanNote:'Metadata scan'};
    Object.keys(metadata).forEach(function (key) { rows += infoRow(labels[key] || key.replace(/([a-z])([A-Z])/g, '$1 $2'), metadata[key]); });
    (info.history || []).slice(0, 15).forEach(function (event) { rows += infoRow(new Date(event.at).toLocaleString(), event.action + (event.data.backup ? ' · Original: ' + event.data.backup : '')); });
    rows += infoRow('Album', info.album);
    rows += infoRow('Date', item.date ? new Date(item.date).toLocaleString() + (item.dateExact ? '' : ' (estimated)') : null);
    if (item.type === 'video') {
      rows += infoRow('Duration', item.duration ? formatDuration(item.duration) : null);
      rows += infoRow('Video codec', tech.videoCodec);
      rows += infoRow('Audio codec', tech.audioCodec);
      rows += infoRow('Preview rate', tech.previewFrameRate ? tech.previewFrameRate + ' fps' : 'Rebuild previews to update');
      rows += infoRow('Frame rate', tech.frameRate ? tech.frameRate + ' fps' : null);
      rows += infoRow('Bit rate', tech.bitRate ? Math.round(tech.bitRate / 1000) + ' kbps' : null);
    }
    if (cam.make || cam.model) rows += infoRow('Camera', [cam.make, cam.model].filter(Boolean).join(' '));
    rows += infoRow('Lens', cam.lens);
    rows += infoRow('Aperture', cam.aperture ? 'f/' + cam.aperture : null);
    rows += infoRow('Exposure', cam.exposureTime ? cam.exposureTime + ' s' : null);
    rows += infoRow('ISO', cam.iso);
    rows += infoRow('Focal length', cam.focalLength ? cam.focalLength + ' mm' : null);
    if (item.hasFace) rows += infoRow('Faces detected', item.faceCount || 'yes');
    if (item.objects && item.objects.length) rows += infoRow('Detected', item.objects.join(', '));
    if (item.hasText) rows += infoRow('Text found', item.ocrText);
    lightbox.infoList.innerHTML = rows || '<dt>No details available</dt>';
    if (isAdmin && item.availability === 'available') {
      lightbox.infoList.appendChild(el('dt', {}, 'Media repairs'));
      var repairCell = el('dd');
      function addRepair(label, kind) {
        var button = el('button', { type: 'button', class: 'dashboard-next' }, label);
        button.onclick = async function () {
          button.disabled = true;
          try {
            var response = await fetch('/api/notifications/repair-path', { method: 'POST',
              headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ itemId: item.id, kind: kind }) });
            var result = await response.json();
            if (!response.ok) throw Error(result.error || 'Could not start repair.');
            showToast('Repair requested. Follow it in Dashboard → Media repairs.');
          } catch (error) { showToast(error.message, 'error'); }
          finally { button.disabled = false; }
        };
        repairCell.appendChild(button);
      }
      addRepair('Rebuild this preview', 'scan');
      if (item.type === 'video') addRepair('Prepare playback copy', 'playback');
      lightbox.infoList.appendChild(repairCell);
    }
    if (isAdmin) {
      var statsBlock = el('div', { class: 'info-activity', 'aria-label': 'Viewing activity' });
      lightbox.infoList.querySelector('dd').after(statsBlock);
      function showStats(stats) {
        if (!stats) return;
        function duration(seconds) {
          seconds = Number(seconds) || 0;
          return seconds < 60 ? Number(seconds.toFixed(1)) + ' s' : formatDuration(seconds);
        }
        statsBlock.innerHTML = infoRow('Clicks', stats.clicks) + infoRow('Opens', stats.opens) +
          infoRow('Views', stats.views) + infoRow('Hovers', stats.hovers) +
          infoRow('Hover time', duration(stats.hover_seconds)) +
          (item.type === 'video' ? infoRow('Plays', stats.plays) + infoRow('Watch time', duration(stats.watch_seconds)) : '');
      }
      showStats(item.activity);
      window.StreamActivity.flush().then(function () {
        if (!statsBlock.isConnected || !lightbox.infoPanel.classList.contains('open')) return;
        return fetch('/api/activity?summary=1&item=' + encodeURIComponent(item.id))
          .then(function (response) { if (response.ok) return response.json(); })
          .then(function (result) { if (statsBlock.isConnected) showStats(result?.stats); });
      }).catch(function () {});
    }
  }

  var stopActivity = null;
  var stopFirstFrameMeasurement = null;
  function viewerVideo() {
    return lightbox.mediaWrap.querySelector('video:not(.player-cue)');
  }

  function fitLightbox(width, height) {
    var ratio = width / height;
    lightbox.frame.parentElement.style.setProperty('--frame-ratio', Number.isFinite(ratio) && ratio > 0 ? ratio : 16 / 9);
  }

  function bindViewerVideo(video, item) {
    if (video._streamViewerBound) return;
    video._streamViewerBound = true;
    video.setAttribute('controlslist', 'nodownload');
    var frame = lightbox.mediaWrap;
    function isActive() { return viewerVideo() === video; }
    function ready() {
      if (!isActive()) return;
      fitLightbox(video.videoWidth || item.width, video.videoHeight || item.height);
      frame.dataset.loadState = 'ready';
      frame.removeAttribute('aria-busy');
    }
    video.addEventListener('loadeddata', ready);
    video.addEventListener('playing', ready);
    video.addEventListener('volumechange', function () { rememberPlayerAudio(video); });
    video.addEventListener('play', updateBackgroundBusy);
    video.addEventListener('pause', updateBackgroundBusy);
    video.addEventListener('error', function () {
      if (!isActive()) return;
      frame.dataset.loadState = 'failed';
      frame.removeAttribute('aria-busy');
      window.StreamLibraryTools?.preparePlayback(video, item, forgetMissingItem);
    });
  }

  function activateScrubVideo(video) {
    applyPlayerAudio(video);
    bindViewerVideo(video, lb.item);
    if (slideshow.active) bindSlideshowEnded(video);
    stopActivity?.setMedia(video);
    if (videoStatsEnabled) startVideoStats();
    installMediaZoom(video);
    if (bg) bg.attachAudio(video);
    updateBackgroundBusy();
  }

  function releaseLightboxMedia() {
    lightbox.timeline.setMedia(null);
    if (stopActivity) { stopActivity(); stopActivity = null; }
    if (stopStatsSampling) { stopStatsSampling(); stopStatsSampling = null; }
    if (stopFirstFrameMeasurement) { stopFirstFrameMeasurement(); stopFirstFrameMeasurement = null; }
    if (bg) bg.detachAudio();
    var video = viewerVideo();
    if (video) {
      if (inPictureInPicture(video)) void leavePictureInPicture(video).catch(function () {});
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
    lightbox.mediaWrap.replaceChildren();
    lightbox.mediaWrap.removeAttribute('aria-busy');
    delete lightbox.mediaWrap.dataset.loadState;
  }
  function renderLightboxMedia(item) {
    releaseLightboxMedia();
    resetEditState();
    var frame = lightbox.mediaWrap;
    fitLightbox(item.width, item.height);
    frame.style.setProperty('--frame-color', item.color || '#24324c');
    frame.dataset.loadState = 'loading';
    frame.setAttribute('aria-busy', 'true');
    var media;
    function ready() {
      if (media.parentElement !== frame) return;
      fitLightbox(media.naturalWidth || item.width, media.naturalHeight || item.height);
      frame.dataset.loadState = 'ready';
      frame.removeAttribute('aria-busy');
    }
    if (item.type === 'photo') {
      media = el('img', { alt: item.filename });
      media.addEventListener('load', ready, { once: true });
      media.addEventListener('error', function () {
        if (media.parentElement !== frame) return;
        frame.dataset.loadState = 'failed';
        frame.removeAttribute('aria-busy');
        showToast('This image could not be loaded.', 'error');
      }, { once: true });
      if (item.urls.fullSrcset) media.srcset = item.urls.fullSrcset;
      media.src = item.urls.full;
    } else {
      media = document.createElement('video');
      stopFirstFrameMeasurement = window.StreamDiagnostics?.trackPlayer(media);
      bindViewerVideo(media, item);
      media.playsInline = true;
      applyPlayerAudio(media);
      media.autoplay = true;
      media.dataset.sourceKind = 'original';
      media._streamItem = item;
      media.defaultPlaybackRate = Number(lightbox.speed.value);
      media.playbackRate = Number(lightbox.speed.value);
      media.poster = item.urls.thumb;
      media.addEventListener('loadedmetadata', function () {
        if (viewerVideo() !== media) return;
        fitLightbox(media.videoWidth, media.videoHeight);
        if (slideshow.active) return;
        var position = window.StreamActivity.position?.(item) ?? item.resumePosition;
        var duration = media.duration;
        if (!Number.isFinite(position) || position <= 0 || !Number.isFinite(duration) ||
            position >= duration - Math.min(2, duration * .05)) return;
        media.currentTime = position;
      });
      if (slideshow.active) bindSlideshowEnded(media);
      media.src = item.urls.full;
    }
    frame.appendChild(media);
    if (item.type === 'video') {
      lightbox.timeline.setMedia(media);
      void media.play().catch(function () {});
    }
    if (item.type === 'photo' && media.complete && media.naturalWidth) ready();
    lightbox.root.classList.toggle('showing-video', item.type === 'video');
    lightbox.seeks.hidden = item.type !== 'video';
    lightbox.playVideoBtn.hidden = lightbox.muteVideoBtn.hidden = item.type !== 'video';
    lightbox.loopBtn.hidden = item.type !== 'video';
    applyVideoLoop();
    lightbox.statsBtn.style.display = item.type === 'video' ? '' : 'none';
    lightbox.speed.style.display = item.type === 'video' ? '' : 'none';
    lightbox.speedRow.hidden = item.type !== 'video';
    if (videoStatsEnabled && item.type === 'video') startVideoStats(); else stopVideoStats();
    stopActivity = window.StreamActivity.bind(media, item);
    installMediaZoom(media);
    renderSavedEditor(item);
    if (bg && item.type === 'video') { bg.setHoverColor(item.color); bg.attachAudio(media); }
    updateBackgroundBusy();
    lightbox.volumeGroup.style.display = item.type === 'video' ? '' : 'none';
  }

  function updateLightboxChrome() {
    paintFavorite();
    var digits = String(lb.total).length;
    var idx = String(lb.index + 1).padStart(digits, '0');
    var total = String(lb.total).padStart(digits, '0');
    lightbox.counter.innerHTML = lb.index < 0 ? '' : idx + '<span class="sep">/</span>' + total;
    lightbox.prevBtn.disabled = !viewerNeighbor(-1);
    lightbox.nextBtn.disabled = !viewerNeighbor(1);
    var item = lb.item;
    var extension = /\.([a-z0-9]{1,8})$/i.exec(item.filename);
    lightbox.caption.textContent = extension ? item.filename.slice(0, -extension[0].length) : item.filename;
    lightbox.caption.title = item.filename;
    lightbox.metadata.textContent = [
      extension?.[1].toUpperCase(),
      item.width && item.height ? item.width + ' × ' + item.height : null,
      item.type === 'video' && item.duration > 0 ? formatDuration(item.duration) : null,
      item.date && !Number.isNaN(Date.parse(item.date)) ? new Date(item.date).toLocaleDateString() : null,
      mediaDisplayFolder(item)
    ].filter(Boolean).join(' · ');
    if (lightbox.infoPanel.classList.contains('open')) renderInfoPanel(lb.item);
  }

  function viewerNeighbor(direction) {
    var neighbor = (direction < 0 ? lb.prev : lb.next) || (carouselMode ? lightbox.carousel.adjacent(direction) : null);
    return deletedItem(neighbor) ? null : neighbor;
  }

  function renderCarousel(nearby, focusStrip) {
    if (!lb.open || !carouselMode) {
      lightbox.carousel.hide();
      placeStatusDock(false);
      return;
    }
    placeStatusDock(true);
    lightbox.carousel.render(lb.item, lb.index, carouselCount, nearby, !dataSaverMode, focusStrip);
  }

  function setCarouselMode(enabled) {
    carouselMode = Boolean(enabled);
    storageSet('stream-carousel', carouselMode ? '1' : '0');
    lightbox.carouselBtn.setAttribute('aria-pressed', String(carouselMode));
    lightbox.carouselBtn.classList.toggle('active', carouselMode);
    renderCarousel();
    if (lb.open && carouselMode) readViewerNeighbors(lb.item.id);
  }

  function setCarouselCount(count) {
    if (![1, 3, 5].includes(count)) return;
    carouselCount = count;
    storageSet('stream-carousel-count', String(count));
    if (lb.open && carouselMode) renderCarousel();
  }

  function fetchNeighbors(id, withCarousel, signal) {
    var params = new URLSearchParams();
    if (state.folder) params.set('folder', state.folder);
    if (state.sort === 'folder' && state.subfolder) params.set('subfolder', state.subfolder);
    params.set('sort', state.sort);
    if (['random', 'less-seen', 'recommended'].includes(state.sort)) params.set('seed', state.seed);
    if (state.type) params.set('type', state.type);
    if (state.album) params.set('album', state.album);
    if (state.creator) params.set('creator', state.creator);
    if (state.dateField) params.set('dateField', state.dateField);
    if (state.dateFrom) params.set('dateFrom', state.dateFrom);
    if (state.dateTo) params.set('dateTo', state.dateTo);
    if (state.resolution) params.set('resolution', state.resolution);
    if (state.has) params.set('has', state.has);
    if (state.q) params.set('q', state.q);
    if (withCarousel) params.set('carousel', '1');
    return fetch('/api/item/' + encodeURIComponent(id) + '?' + params.toString(), { signal: signal }).then(async function (response) {
      var data = await response.json();
      if (data.code === 'MEDIA_SOURCE_MISSING') throw Object.assign(Error(data.error), { code: data.code });
      return data;
    });
  }

  function readViewerNeighbors(id) {
    lb.neighborsRequest?.abort();
    var request = lb.neighborsRequest = new AbortController();
    fetchNeighbors(id, carouselMode, request.signal).then(function (data) {
      if (!lb.open || lb.neighborsRequest !== request || !data.item || deletedItem(data.item)) return;
      if (lb.favoriteRevision) {
        ['favorite', 'pinned', 'bookmarked'].forEach(function (key) { data.item[key] = lb.item[key]; });
      }
      lb.item = data.item;
      lb.index = data.index;
      lb.total = data.total;
      lb.prev = data.prev;
      lb.next = data.next;
      if (carouselMode) renderCarousel(data.nearby?.filter(function (entry) { return !deletedItem(entry.item); }));
      updateLightboxChrome();
    }).catch(function (error) {
      if (error.code === 'MEDIA_SOURCE_MISSING' && lb.open && lb.neighborsRequest === request) forgetMissingItem(lb.item);
    });
  }

  function openLightbox(item, fromGrid, focusStrip) {
    if (deletedItem(item)) return;
    lb.generation++;
    var place = fromGrid ? rememberCurrentEntry() : history.state?.streamGallery;
    if (!lb.open) lb.returnFocus = document.activeElement;
    if(lb.open)window.StreamActivity.record(lb.item,'close');
    window.StreamActivity.record(item,'open');
    lb.open = true;
    lb.openedFromGrid = fromGrid || history.state?.streamFromGallery === true;
    lb.item = item;
    lb.favoriteRevision = 0;
    lb.prev = lb.next = null;
    lb.index = -1;
    lb.total = 0;
    document.body.classList.add('lb-open');
    cancelPreviewReadiness();
    previewController.suspend();
    lightbox.root.classList.add('open');
    lightbox.root.inert = false;
    window.StreamMediaTrash?.place(lightbox.root, lightbox.focusEnd);
    lightbox.root.setAttribute('aria-hidden', 'false');
    workspace.inert = true;
    (infoMode === 'clean' ? lightbox.root : lightbox.closeBtn).focus({ preventScroll: true });
    renderLightboxMedia(item);
    renderCarousel(null, focusStrip);
    if (fromGrid) {
      history.pushState({ streamItem: item.id, streamFromGallery: true, streamGallery: place }, '', galleryAddress(item.id));
    }
    readViewerNeighbors(item.id);
    updateLightboxChrome();
  }

  function closeLightboxUI() {
    if (!lb.open) return;
    var video = viewerVideo();
    if (isViewerFullscreen(video)) exitFullscreen(video).catch(function () {});
    window.StreamActivity.record(lb.item,'close');
    stopVideoStats();
    releaseLightboxMedia();
    lb.neighborsRequest?.abort();
    lightbox.carousel.hide();
    placeStatusDock(false);
    lightbox.statusDock.collapse();
    lb.open = false;
    updateBackgroundBusy();
    lightbox.root.classList.remove('open');
    document.body.classList.remove('lb-open');
    requestAnimationFrame(refillPreviews);
    if (bg) bg.detachAudio();
    lightbox.editPanel.classList.remove('open');
    lightbox.editBtn.classList.remove('active');
    lightbox.infoPanel.classList.remove('open');
    lightbox.infoBtn.classList.remove('active');
    workspace.inert = false;
    if (lb.returnFocus?.isConnected) lb.returnFocus.focus({ preventScroll: true });
    else header.querySelector('button')?.focus({ preventScroll: true });
    lightbox.root.inert = true;
    window.StreamMediaTrash?.place(appEl);
    lightbox.root.setAttribute('aria-hidden', 'true');
  }

  function closeLightbox() {
    if (!lb.open) return;
    closeLightboxUI();
    if (lb.openedFromGrid) {
      history.back();
    } else if (location.pathname !== '/') {
      history.pushState({ streamGallery: currentFolderPlace(history.state?.streamGallery) }, '', galleryAddress(null));
    }
  }

  function navigate(dir, fromSlideshow) {
    navigateToItem(viewerNeighbor(dir), fromSlideshow, false);
  }

  function navigateToItem(target, fromSlideshow, focusStrip) {
    if (!lb.open || !target || target.id === lb.item.id || deletedItem(target)) return;
    openLightbox(target, false, focusStrip);
    history.replaceState(Object.assign({}, history.state, { streamItem: target.id }), '', galleryAddress(target.id));
    if (fromSlideshow) scheduleSlideshowAdvance();
  }

  window.addEventListener('popstate', function () {
    stopSlideshow();
    var folder = new URLSearchParams(location.search).get('folder') || '';
    if (window.StreamFolders && folder !== (state.folder || '')) window.StreamFolders.select(folder, true);
    var pathname = location.pathname;
    var address = location.href;
    var m = pathname.match(/^\/([^/]+)$/);
    if (m && m[1]) {
      var id;
      try { id = decodeURIComponent(m[1]); } catch (_) { return; }
      if (lb.open && lb.item.id === id) return;
      fetchNeighbors(id).then(function (data) {
        if (location.href === address && data.item) openLightbox(data.item, false);
      }).catch(function () {});
    } else {
      closeLightboxUI();
    }
  });

  function openPlaybackOptions() {
    function open() {
      if (lb.open) window.StreamSettings.open('playback', lightbox.viewerSettingsBtn);
    }
    var video = viewerVideo();
    if (isViewerFullscreen(video) && !video?.webkitDisplayingFullscreen) {
      exitFullscreen(video).then(open).catch(function () { showToast('Exit fullscreen to open Playback options.'); });
    } else if (!video?.webkitDisplayingFullscreen) {
      open();
    }
  }

  function fullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement;
  }

  function isViewerFullscreen(video) {
    var active = fullscreenElement();
    return Boolean(video?.webkitDisplayingFullscreen || active === lightbox.card || active && active === video);
  }

  async function exitFullscreen(video) {
    if (video?.webkitDisplayingFullscreen && video.webkitExitFullscreen) {
      video.webkitExitFullscreen();
    } else if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else if (document.webkitFullscreenElement) {
      await document.webkitExitFullscreen();
    }
  }

  async function toggleFullscreen(target, video) {
    try {
      if (fullscreenElement() === target || video && isViewerFullscreen(video)) await exitFullscreen(video);
      else if (document.fullscreenEnabled && target.requestFullscreen) await target.requestFullscreen();
      else if (document.webkitFullscreenEnabled && target.webkitRequestFullscreen) await target.webkitRequestFullscreen();
      else if (video?.webkitEnterFullscreen) video.webkitEnterFullscreen();
      else showToast('Fullscreen is unavailable in this browser.', 'warning');
    } catch (_) { showToast('Fullscreen is unavailable in this browser.', 'warning'); }
  }

  function toggleViewerFullscreen() {
    return toggleFullscreen(lightbox.card, viewerVideo());
  }

  function inPictureInPicture(video) {
    return Boolean(video && (document.pictureInPictureElement === video ||
      video.webkitPresentationMode === 'picture-in-picture'));
  }

  function canPictureInPicture(video) {
    return Boolean(video && (
      document.pictureInPictureEnabled && video.requestPictureInPicture ||
      video.webkitSetPresentationMode && video.webkitSupportsPresentationMode?.('picture-in-picture')));
  }

  async function leavePictureInPicture(video) {
    if (document.pictureInPictureElement === video) await document.exitPictureInPicture();
    else if (video.webkitPresentationMode === 'picture-in-picture') video.webkitSetPresentationMode('inline');
  }

  async function togglePictureInPicture() {
    var video = viewerVideo();
    if (!canPictureInPicture(video) || pictureInPictureRequest) return false;
    pictureInPictureRequest = video;
    try {
      if (inPictureInPicture(video)) await leavePictureInPicture(video);
      else if (document.pictureInPictureEnabled && video.requestPictureInPicture) await video.requestPictureInPicture();
      else video.webkitSetPresentationMode('picture-in-picture');
      if (viewerVideo() !== video && inPictureInPicture(video)) await leavePictureInPicture(video);
      return true;
    } catch (_) {
      showToast('Could not open Picture-in-Picture on this browser.', 'error');
      return false;
    } finally {
      pictureInPictureRequest = null;
    }
  }

  var keyboardTile = null;
  function selectKeyboardTile(tile) {
    if (!tile?.isConnected) return false;
    keyboardTile?.removeAttribute('data-keyboard-current');
    keyboardTile = tile;
    tile.dataset.keyboardCurrent = '';
    tile.focus({ preventScroll: true });
    tile.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    return true;
  }

  function moveKeyboardTile(key, retried) {
    var current = document.activeElement.closest?.('.tile') || (keyboardTile?.isConnected ? keyboardTile : null);
    if (!current) return selectKeyboardTile(tileNearViewportTop() || grid.querySelector('.tile'));
    var box = current.getBoundingClientRect();
    var horizontal = key === 'ArrowLeft' || key === 'ArrowRight';
    var direction = key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 1;
    var axis = horizontal ? 'x' : 'y', cross = horizontal ? 'y' : 'x';
    var size = horizontal ? 'width' : 'height', crossSize = horizontal ? 'height' : 'width';
    var origin = box[axis] + box[size] / 2, crossOrigin = box[cross] + box[crossSize] / 2;
    var best = null, score = Infinity;
    grid.querySelectorAll('.tile').forEach(function (tile) {
      if (tile === current) return;
      var next = tile.getBoundingClientRect();
      var ahead = direction * (next[axis] + next[size] / 2 - origin);
      if (ahead <= 1) return;
      var overlap = Math.min(next[cross] + next[crossSize], box[cross] + box[crossSize]) - Math.max(next[cross], box[cross]);
      var aside = Math.abs(next[cross] + next[crossSize] / 2 - crossOrigin);
      var distance = ahead + (overlap > 1 ? aside * .2 : (aside + box[crossSize]) * 3);
      if (distance < score) { score = distance; best = tile; }
    });
    if (selectKeyboardTile(best)) return true;
    if (key === 'ArrowDown' && !retried && !state.done && !state.loading) {
      void loadMore().then(function () {
        if (!lb.open && document.activeElement === current) moveKeyboardTile(key, true);
      });
    }
    return false;
  }

  function textEntry(target) {
    return target.closest?.('input:not(.player-timeline input[type="range"]),textarea,select,[contenteditable]');
  }

  document.addEventListener('keydown', function (event) {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.isComposing || textEntry(event.target)) return;
    if (event.key === ' ') {
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      if (lb.open) lightbox.timeline.togglePlayback();
      else setPreviewPlayback();
    } else if (event.key === 'Tab' && !lb.open && !dashboardModal.root.classList.contains('open') &&
               !document.querySelector('dialog[open]') && window.StreamFolders?.keyboardTab(event.shiftKey)) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, true);

  document.addEventListener('keydown', function (e) {
    if (e.defaultPrevented || document.querySelector('dialog[open]')) return;
    var key = e.key.toLowerCase();
    if (['t', 'i'].includes(key) && !e.altKey && !e.ctrlKey && !e.metaKey && !e.isComposing && !textEntry(e.target)) {
      e.preventDefault();
      if (e.repeat) return;
      if (key === 't') toggleInfoMode();
      else setTimelineAppearance(lightbox.timeline.root.dataset.appearance === 'visible' ? 'invisible' : 'visible');
      return;
    }
    if (e.key.toLowerCase() === 'b' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.isComposing &&
        !dashboardModal.root.classList.contains('open') &&
        !e.target.closest?.('input:not(.player-timeline input[type="range"]),textarea,select,[contenteditable]')) {
      e.preventDefault();
      if (!e.repeat) {
        setStatusDock(statusDockMode === 'auto' ? 'fixed' : 'auto');
        showToast(statusDockMode === 'auto' ? 'Status dock auto-hides' : 'Status dock stays visible');
      }
      return;
    }
    if (isAdmin && e.key.toLowerCase() === 'r' && e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey &&
        !e.isComposing && !e.target.closest?.('input,textarea,select,[contenteditable]')) {
      e.preventDefault();
      if (!e.repeat) void window.StreamHostSettings.restart(showToast).catch(function (error) { showToast(error.message, 'error'); });
      return;
    }
    if (!lb.open) {
      if (e.isComposing || e.altKey || e.ctrlKey || e.metaKey ||
          dashboardModal.root.classList.contains('open') || textEntry(e.target) || window.StreamFolders?.isOpen()) return;
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        moveKeyboardTile(e.key);
        return;
      }
      if (key === 'enter' && keyboardTile?.isConnected && !e.target.closest?.('button,a,summary,.tile')) {
        e.preventDefault();
        if (!e.repeat) openLightbox(keyboardTile._item, true);
        return;
      }
      if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        if (!e.repeat) void toggleFullscreen(document.documentElement);
        return;
      }
      if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!e.repeat) shuffleLibrary();
        return;
      }
      if (e.key === '+' || e.key === '-') {
        e.preventDefault();
        applyTileSize(currentTileSize() + (e.key === '+' ? tileSizeStep : -tileSizeStep));
        return;
      }
      if (e.key.toLowerCase() !== 'c' || e.repeat) return;
      var tile = e.target.closest?.('.tile') || tileNearViewportTop() || grid.querySelector('.tile');
      if (!tile?._item) return;
      e.preventDefault();
      setCarouselMode(true);
      openLightbox(tile._item, true);
      return;
    }
    if (e.key === 'Tab') return;
    var video = viewerVideo();
    if (e.key === 'Escape' && (fullscreenElement() || video?.webkitDisplayingFullscreen)) return;
    if (e.key === 'Escape') { e.preventDefault(); stopSlideshow(); closeLightbox(); return; }
    if (e.target.closest?.('input:not(.player-timeline input),textarea,select,[contenteditable]') ||
        e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      if (e.target.closest?.('.lightbox-stats-text, .status-dock-items')) return;
      var direction = e.key === 'ArrowLeft' ? -1 : 1;
      e.preventDefault();
      if (!lightbox.timeline.seekStep(direction)) { stopSlideshow(); navigate(direction); }
      return;
    }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      if (e.target.closest?.('.lightbox-stats-text, .status-dock-items')) return;
      e.preventDefault();
      changePlayerVolume(e.key === 'ArrowUp' ? 1 : -1);
      return;
    }
    if (!['m', 'f', 'n', 'p', '/', 'd', 'l', 'c', 's'].includes(key) || key === 'm' && !video) return;
    e.preventDefault();
    if (e.repeat) return;
    switch (key) {
      case 'm': togglePlayerMute(); break;
      case 'f': void toggleViewerFullscreen(); break;
      case 'n': stopSlideshow(); navigate(1); break;
      case 'p': stopSlideshow(); navigate(-1); break;
      case '/': openPlaybackOptions(); break;
      case 'd': trashViewedItem(); break;
      case 'l': toggleFavorite(lb.item); break;
      case 'c': setCarouselMode(!carouselMode); break;
      case 's': shuffleLibrary(); break;
    }
  });

  var viewerSwipe = null;
  lightbox.mediaWrap.addEventListener('touchstart', function (e) {
    var start = e.touches[0];
    viewerSwipe = e.touches.length === 1 && lightbox.mediaWrap.dataset.zoomed !== 'true' &&
      !e.target.closest('button,a,input,select') ? { x: start.clientX, y: start.clientY } : null;
  }, { passive: true });
  lightbox.mediaWrap.addEventListener('touchend', function (e) {
    var start = viewerSwipe;
    viewerSwipe = null;
    if (!start || lightbox.mediaWrap.dataset.zoomed === 'true') return;
    var end = e.changedTouches[0];
    var dx = end.clientX - start.x;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(end.clientY - start.y)) {
      stopSlideshow();
      navigate(dx > 0 ? -1 : 1);
    }
  }, { passive: true });
  lightbox.mediaWrap.addEventListener('touchcancel', function () { viewerSwipe = null; });

  function showToast(message, type) {
    window.StreamMediaTrash?.notify?.(message, type);
  }

  function mountSignIn() {
    var setup = CONFIG.setupRequired;
    var page = entrance.scene('signin-entry');
    var content = el('div', { class: setup ? 'signin-content signin-setup' : 'signin-content' });
    var title = el('h1', { class: 'signin-title' });
    title.append(brandMark(), el('span', { class: 'entry-label' }, setup ? 'Set up your library' : 'VidStream'));
    content.append(title);
    var customName = CONFIG.title && !['Stream', 'VidStream'].includes(CONFIG.title);
    if (setup || customName) {
      var caption = el('p', { class: 'signin-caption' });
      caption.textContent = setup ? 'Use the one-time code from Start-Here or the server log. Choose a passphrase of 10–256 characters.' : CONFIG.title;
      content.append(caption);
    }
    var action = setup ? 'Create owner account' : 'Sign in';
    var card = el('form', { class: 'signin-card', 'aria-label': action });
    var error = el('p', { class: 'signin-error', id: 'signin-error', role: 'status' });
    var icons = {
      username: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2"/>',
      code: '<circle cx="8" cy="15" r="5"/><path d="m11.5 11.5 9-9M17 6l3 3m-6 0 2 2"/>',
      password: '<rect x="4.5" y="10" width="15" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>',
      visibility: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/><path class="signin-slash" d="m3 3 18 18"/>'
    };
    function glyph(name) {
      return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + icons[name] + '</svg>';
    }
    function field(name, label, autocomplete) {
      var row = el('div', { class: 'signin-field' }, glyph(name));
      var input = el('input', {
        type: name === 'username' ? 'text' : 'password', name: name, placeholder: label, 'aria-label': label,
        'aria-describedby': 'signin-error', autocomplete: autocomplete, autocapitalize: 'none', spellcheck: 'false', required: ''
      });
      input.addEventListener('input', function () { error.textContent = ''; });
      row.append(input);
      card.append(row);
      return input;
    }
    var username = CONFIG.loginNeedsUsername && !setup ? field('username', 'Username', 'username') : null;
    var code = setup ? field('code', 'Owner setup code', 'off') : null;
    var password = field('password', setup ? 'New passphrase' : 'Password', setup ? 'new-password' : 'current-password');
    if (setup) { password.minLength = 10; password.maxLength = 256; }
    var visibility = el('button', { type: 'button', class: 'signin-visibility',
      'aria-label': setup ? 'Show passphrase' : 'Show password', 'aria-pressed': 'false' }, glyph('visibility'));
    function reveal(show) {
      password.type = show ? 'text' : 'password';
      visibility.setAttribute('aria-pressed', String(show));
      visibility.title = (show ? 'Hide ' : 'Show ') + (setup ? 'passphrase' : 'password');
    }
    reveal(false);
    visibility.onclick = function () { reveal(password.type === 'password'); };
    password.parentElement.append(visibility);
    var submit = el('button', { type: 'submit', class: 'signin-submit', 'aria-label': action, title: action });
    if (setup) submit.append(action);
    submit.append(entrance.arrowIcon());
    (setup ? card : password.parentElement).append(submit);
    card.append(error);
    content.append(card);
    page.append(content);
    appEl.replaceChildren(page);
    window.StreamNodes?.mountLocked(appEl);
    if (!matchMedia('(pointer: coarse)').matches) (username || code || password).focus({ preventScroll: true });

    card.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (submit.disabled) return;
      reveal(false);
      submit.disabled = visibility.disabled = true;
      card.setAttribute('aria-busy', 'true');
      submit.setAttribute('aria-label', setup ? 'Creating owner account' : 'Signing in');
      error.textContent = '';
      var response, result;
      try {
        response = await fetch(setup ? '/api/setup' : '/api/login', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: username?.value.trim(), code: code?.value.trim(), password: password.value })
        });
        result = await response.json();
      } catch (_) {
        result = { error: 'Could not reach VidStream. Try again.' };
      }
      if (response?.ok && result?.ok) {
        content.inert = true;
        card.removeAttribute('aria-busy');
        submit.querySelector('path').setAttribute('d', 'm5 12 4.5 4.5L19 7');
        password.value = '';
        if (code) code.value = '';
        await entrance.authenticated(content);
        location.reload();
        return;
      }
      submit.disabled = visibility.disabled = false;
      submit.setAttribute('aria-label', action);
      card.removeAttribute('aria-busy');
      error.textContent = result?.error || 'Sign-in failed. Try again.';
      card.classList.add('modal-shake');
      setTimeout(function () { card.classList.remove('modal-shake'); }, 350);
      var invalidCode = setup && response?.status === 400 && /setup code/i.test(error.textContent);
      var retry = invalidCode ? code : password;
      if (response?.status === 401 || invalidCode) retry.value = '';
      retry.focus();
    });
  }

  measureColumns();

  foldersReady.then(function () {
    var entry = history.state || {};
    var reloadingGallery = !INITIAL_ITEM && performance.getEntriesByType('navigation')[0]?.type === 'reload';
    var place = (reloadingGallery ? currentFolderPlace() : null) || currentFolderPlace(entry.streamGallery);
    applyGalleryPlace(place);
    var id = INITIAL_ITEM?.id;
    if (id || location.pathname === '/') {
      var next = { streamGallery: place };
      if (id) {
        next.streamItem = id;
        next.streamFromGallery = entry.streamFromGallery === true;
      }
      history.replaceState(next, '', galleryAddress(id));
    }
    if (INITIAL_ITEM) openLightbox(INITIAL_ITEM, false);
    return restoreGallery(place);
  });
  window.addEventListener('stream:scan-requested', fetchLibraryStatus);
  fetchLibraryStatus();
  window.StreamDashboardNotifications.poll();
  setInterval(function () {
    if (document.hidden) return;
    fetchLibraryStatus();
    window.StreamDashboardNotifications.poll();
    refreshPendingPreviews();
  }, 10000);
})();
