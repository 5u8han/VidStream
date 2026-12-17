(function () {
  'use strict';
  var config = JSON.parse(document.getElementById('app').dataset.config || '{}');
  var folders = [], selected = '', remembered = null, trigger, panel, label, host, morph, folderMenuOpen = false, pendingAction, tabbing = false;
  var managedByMounts = false, loadFailed = false, shortcutDraft = null;
  var scanStatus = {}, scanRows = new Map(), expandedInfo = '';
  var statusLabels = { success: 'Successful', partial: 'Completed with issues', failed: 'Failed', interrupted: 'Interrupted' };
  var storageKey = 'stream-folder-' + (config.node?.id || 'local');
  var startKey = 'stream-start-page-' + (config.node?.id || 'local');
  var startPage = '@entry', startupFolder, initialFolders;
  try { remembered = localStorage.getItem(storageKey); } catch (_) {}
  try { startPage = localStorage.getItem(startKey) || '@entry'; } catch (_) {}

  async function prepareStart(parent) {
    if (location.pathname !== '/') return;
    var requested = new URLSearchParams(location.search).get('folder');
    var target = requested ?? (startPage === '@all' ? '' : startPage === '@entry' ? null : startPage);
    if (target) {
      try {
        initialFolders = await request();
        if (!initialFolders.folders.some(function (folder) { return folder.id === target; })) target = null;
      } catch (_) { target = null; }
    }
    if (target === null) await window.StreamEntrance.enterLibrary(parent);
    startupFolder = target ?? remembered ?? '';
  }
  function startControl(select) {
    function paintStart() {
      select.replaceChildren(new Option('Enter Library', '@entry'), new Option('All media', '@all'));
      var group = element('optgroup', undefined, select);
      group.label = 'Folders';
      folders.forEach(function (folder) { group.append(new Option(folder.name, folder.id)); });
      if (!folders.length) group.remove();
      select.value = validFolder(startPage) || startPage === '@all' ? startPage : '@entry';
    }
    paintStart();
    window.addEventListener('stream:folder-change', paintStart);
    select.onchange = function () {
      try {
        localStorage.setItem(startKey, select.value);
        startPage = select.value;
      } catch (_) {
        paintStart();
        window.StreamMediaTrash?.notify('This browser could not save the start page.', { type: 'error' });
      }
    };
  }

  function element(tag, text, parent, className) {
    var value = document.createElement(tag);
    if (text !== undefined) value.textContent = text;
    if (className) value.className = className;
    if (parent) parent.appendChild(value);
    return value;
  }
  async function request(body) {
    var response = await fetch('/api/folders', body === undefined ? {} : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    var data = await response.json();
    if (!response.ok) throw Error(data.error || 'Could not load folders.');
    return data;
  }
  function notify(initial, history, settingsChanged) {
    window.dispatchEvent(new CustomEvent('stream:folder-change', { detail: {
      id: selected, configured: configured(), initial: Boolean(initial), history: Boolean(history),
      settingsChanged: Boolean(settingsChanged)
    } }));
  }
  function configured() { return managedByMounts || folders.length > 0; }
  function paint() {
    if (!trigger) return;
    var current = folders.find(function (folder) { return folder.id === selected; });
    label.textContent = current?.name || 'All media';
    trigger.title = current?.name || 'All media';
    trigger.setAttribute('aria-label', 'Choose media folder: ' + (current ? current.name : 'All media'));
    panel.replaceChildren();
    var items = element('div', undefined, panel, 'folder-menu-items');
    var list = element('div', undefined, items, 'folder-menu-list');
    list.setAttribute('role', 'group'); list.setAttribute('aria-label', 'Media folders');
    scanRows.clear();
    function option(id, name, folder) {
      var row = element('div', undefined, list, 'folder-scan-row');
      var button = element('button', name, row, 'folder-option');
      button.type = 'button';
      button.setAttribute('aria-pressed', String(selected === id));
      button.onclick = function () { close(function () { select(id); }); };
      if (!folder) return;
      var scan = element('button', 'Scan', row, 'folder-scan-action');
      scan.type = 'button';
      scan.setAttribute('aria-label', 'Scan ' + folder.name);
      var info = element('button', 'ⓘ', row, 'folder-scan-action');
      info.type = 'button';
      info.setAttribute('aria-label', 'Last scan for ' + folder.name);
      info.setAttribute('aria-controls', 'folder-scan-' + id);
      var details = element('p', undefined, row, 'folder-scan-details');
      details.id = 'folder-scan-' + id;
      details.setAttribute('role', 'status');
      var progress = window.StreamProgress.mount(row);
      scanRows.set(id, { folder: folder, scan: scan, info: info, details: details, progress: progress });
      scan.onclick = async function () {
        scan.disabled = true;
        expandedInfo = id;
        try {
          var response = await fetch('/api/rescan', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ folder: id })
          });
          var result = await response.json();
          if (!response.ok) throw Error(result.error || result.reason || 'Scan could not start.');
          rowNotice(id, result.queued ? 'Scan queued.' : 'Scan started.');
          window.dispatchEvent(new Event('stream:scan-requested'));
        } catch (error) { rowNotice(id, error.message); }
        finally { scan.disabled = false; renderScanRows(); }
      };
      info.onclick = function () { expandedInfo = expandedInfo === id ? '' : id; renderScanRows(); };
    }
    if (loadFailed) {
      element('p', 'Folder shortcuts could not load. Reload to try again.', items, 'folder-menu-note');
    } else {
      if (!managedByMounts) option('', 'All media');
      folders.forEach(function (folder) { option(folder.id, folder.name, folder); });
      renderScanRows();
      if (managedByMounts) option('', 'All media');
      if (!folders.length) element('p', managedByMounts ? 'No media folders are mounted.' : 'Choose the folders you want here. Nested folders are included.', items, 'folder-menu-note');
    }
    var manage = element('button', undefined, panel, 'folder-manage'); manage.type = 'button';
    element('span', undefined, manage, 'folder-manage-icon').setAttribute('aria-hidden', 'true');
    element('span', 'Manage folders', manage);
    manage.setAttribute('aria-haspopup', 'dialog');
    manage.onclick = function () { close(function () { window.StreamSettings?.open('folder-management', trigger); }); };
  }
  function rowNotice(id, message) {
    var row = scanRows.get(id);
    if (row) row.notice = message;
  }
  function renderScanRows() {
    scanRows.forEach(function (row, id) {
      var path = row.folder.path;
      var active = scanStatus.scanning && scanStatus.progress?.folder === path;
      var queued = scanStatus.queued?.some(function (job) { return job.folder === path; });
      row.scan.textContent = active ? 'Scanning' : queued ? 'Queued' : 'Scan';
      row.scan.disabled = Boolean(active || queued);
      row.details.hidden = expandedInfo !== id;
      row.info.setAttribute('aria-expanded', String(!row.details.hidden));
      row.progress.set(row.details.hidden ? null : active ? window.StreamProgress.scan(scanStatus)
        : queued ? { label: 'Waiting to index this folder' } : null);
      if (row.details.hidden) return;
      var saved = scanStatus.folders?.find(function (entry) { return entry.path === path; })?.lastScan;
      var text = row.notice || '';
      if (row.notice && (active || queued || saved?.at !== row.oldScanAt)) row.notice = '';
      row.oldScanAt = saved?.at;
      if (active) text = 'Scanning ' + (scanStatus.progress.phase || 'media') + '.';
      else if (queued) text = 'Queued for scan.';
      if (saved) {
        var count = function (value) { return Number(value || 0).toLocaleString(); };
        var media = Number(saved.photos || 0) + Number(saved.videos || 0);
        text += (text ? ' ' : '') + (statusLabels[saved.status] || saved.status || 'Completed') +
          ' · ' + new Date(saved.at).toLocaleString() + ' · ' + count(saved.files) + ' files · ' +
          count(saved.directories) + ' folders checked · ' + count(media) + ' media (' +
          count(saved.photos) + ' photos, ' + count(saved.videos) + ' videos).';
        var issues = Number(saved.failed || 0) + Number(saved.unreadableDirectories || 0);
        if (issues) text += ' ' + count(issues) + ' errors.';
      } else if (!active && !queued) {
        text += (text ? ' ' : '') + 'No saved scan yet.';
      }
      row.details.textContent = text;
    });
  }
  function updateScanStatus(data) {
    scanStatus = data || {};
    if (panel && !panel.hidden) renderScanRows();
  }
  function validFolder(id) {
    return id === '' || folders.some(function (folder) { return folder.id === id; });
  }
  function defaultFolder(primaryId) {
    if (!managedByMounts) return '';
    return folders.find(function (folder) { return folder.id === primaryId; })?.id || folders[0]?.id || '';
  }
  function folderForAlbum(album) {
    if (!album) return '';
    return folders.reduce(function (match, folder) {
      var prefix = folder.path;
      if (prefix && (album === prefix || album.startsWith(prefix + '/')) &&
          (!match || prefix.length > match.path.length)) return folder;
      return match;
    }, null)?.id || '';
  }
  function update(data, initial, changed, album) {
    loadFailed = false;
    managedByMounts = data.managedByMounts === true;
    folders = Array.isArray(data.folders) ? data.folders : [];
    var old = selected;
    if (initial) {
      var requested = new URLSearchParams(location.search).get('folder');
      if (startupFolder !== undefined) selected = validFolder(startupFolder) ? startupFolder : '';
      else if (validFolder(requested)) selected = requested;
      else if (album !== undefined) selected = folderForAlbum(album);
      else selected = validFolder(remembered) ? remembered : defaultFolder(data.primaryFolderId);
    } else if (!validFolder(selected)) {
      selected = defaultFolder(data.primaryFolderId);
      rememberSelection();
    }
    paint();
    if (initial || old !== selected || changed) notify(initial, false, changed);
  }
  function rememberSelection() {
    remembered = selected;
    try { localStorage.setItem(storageKey, selected); } catch (_) {}
  }
  function select(id, history) {
    if (!validFolder(id)) return false;
    selected = id;
    rememberSelection();
    paint(); notify(false, history);
    return true;
  }
  function hide() {
    folderMenuOpen = false;
    delete document.documentElement.dataset.folderKeyboard;
    morph.close();
    document.removeEventListener('click', outsideClick, true);
    var action = pendingAction; pendingAction = null;
    if (action) queueMicrotask(action); else trigger.focus({ preventScroll: true });
  }
  function close(action) {
    pendingAction = action || null;
    if (window.StreamNavigation?.has('folders')) window.StreamNavigation.leave('folders');
    else hide();
  }
  function show() {
    folderMenuOpen = true;
    paint();
    morph.open(panel, 338);
    document.addEventListener('click', outsideClick, true);
    (panel.querySelector('[aria-pressed="true"]') || panel.querySelector('.folder-manage'))?.focus({ preventScroll: true });
  }
  function open() {
    if (folderMenuOpen) { close(); return; }
    if (window.StreamNavigation && !window.StreamNavigation.enter('folders', { back: hide, forward: show })) return;
    show();
  }
  function keyboardTab(reverse) {
    if (!trigger) return false;
    if (!folderMenuOpen) {
      document.documentElement.dataset.folderKeyboard = '';
      open();
      if (!folderMenuOpen) delete document.documentElement.dataset.folderKeyboard;
      return folderMenuOpen;
    }
    var options = Array.from(panel.querySelectorAll('.folder-option:not(:disabled)'));
    if (!options.length) return false;
    var current = options.indexOf(document.activeElement);
    var next = current < 0 ? (reverse ? options.length - 1 : 0)
      : (current + (reverse ? -1 : 1) + options.length) % options.length;
    options[next].focus();
    return true;
  }
  function outsideClick(event) {
    if (host.contains(event.target)) return;
    var next = event.target.closest('button');
    if (!next || !next.closest('.header')) next = null;
    event.preventDefault(); event.stopImmediatePropagation();
    close(next ? function () { if (next.isConnected) { next.focus({ preventScroll: true }); next.click(); } } : null);
  }
  function mount(title, album) {
    host = title; host.classList.add('folder-switcher'); host.replaceChildren();
    trigger = element('button', undefined, host, 'folder-trigger'); trigger.type = 'button';
    trigger.setAttribute('aria-expanded', 'false'); trigger.setAttribute('aria-controls', 'folder-menu');
    element('span', undefined, trigger, 'folder-trigger-icon').setAttribute('aria-hidden', 'true');
    label = element('span', 'Folders', trigger, 'folder-trigger-label');
    element('span', undefined, trigger, 'folder-trigger-arrow').setAttribute('aria-hidden', 'true');
    panel = element('section', undefined, null, 'folder-menu'); panel.id = 'folder-menu';
    panel.setAttribute('aria-label', 'Choose media folder');
    morph = window.StreamMorph.mount(trigger, 'start');
    trigger.onclick = open;
    host.addEventListener('keydown', function (event) {
      if (!folderMenuOpen) return;
      tabbing = event.key === 'Tab';
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        var buttons = Array.from(panel.querySelectorAll('button:not(:disabled)'));
        var index = buttons.indexOf(document.activeElement);
        if (event.key === 'Home') index = 0;
        else if (event.key === 'End') index = buttons.length - 1;
        else index = (index + (event.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length;
        event.preventDefault(); buttons[index]?.focus();
      }
    });
    host.addEventListener('focusout', function () {
      if (!tabbing) return;
      tabbing = false;
      queueMicrotask(function () {
        var next = document.activeElement;
        if (folderMenuOpen && !host.contains(next)) close(function () { next?.focus({ preventScroll: true }); });
      });
    });
    paint();
    var pending = initialFolders ? Promise.resolve(initialFolders) : request();
    initialFolders = null;
    return pending.then(function (data) { update(data, true, false, album); }).catch(function () {
      loadFailed = true; selected = ''; paint(); notify(true);
    });
  }

  async function settings(pane, { mountManager } = {}) {
    pane.classList.add('folder-settings-content');
    var status = element('p', 'Loading folders…', pane, 'settings-footnote'); status.setAttribute('role', 'status');
    var data;
    try { data = await request(); } catch (error) { status.textContent = error.message; return; }
    if (!pane.isConnected) return;
    function message(text, error) {
      status.textContent = text;
      status.classList.toggle('is-error', Boolean(error));
    }
    if (data.managedByMounts) {
      status.textContent = '';
      if (mountManager) mountManager(element('div', undefined, pane, 'folder-mount-manager'));
      if (!data.folders.length) return;
      var running = element('details', undefined, pane, 'mounted-folders');
      element('summary', 'Active gallery folders (' + data.folders.length + ')', running);
      var mounted = element('ul', undefined, running);
      data.folders.forEach(function (folder) { element('li', folder.name, mounted); });
      return;
    }
    status.textContent = '';
    var list = element('div', undefined, pane, 'folder-edit-list');
    var rows = [];
    function readDraft() {
      return rows.map(function (entry) {
        var folder = { name: entry.name.value.trim(), path: entry.path.value.trim() };
        if (entry.id) folder.id = entry.id;
        return folder;
      });
    }
    function rememberDraft() { shortcutDraft = readDraft(); }
    function row(folder) {
      var wrap = element('div', undefined, list, 'folder-edit-row');
      var nameLabel = element('label', 'Menu name', wrap);
      var name = element('input', undefined, nameLabel); name.value = folder.name || ''; name.maxLength = 80;
      name.placeholder = 'Anime'; name.setAttribute('aria-label', 'Folder menu name');
      var pathLabel = element('label', 'Folder inside media', wrap);
      var path = element('input', undefined, pathLabel); path.value = folder.path || ''; path.maxLength = 2048;
      path.placeholder = 'Entertainment/Anime'; path.setAttribute('aria-label', 'Folder path inside media');
      var remove = element('button', 'Remove', wrap, 'settings-small-button'); remove.type = 'button';
      var entry = { id: folder.id, name: name, path: path, wrap: wrap }; rows.push(entry);
      name.oninput = path.oninput = rememberDraft;
      remove.onclick = function () {
        rows = rows.filter(function (value) { return value !== entry; });
        wrap.remove();
        rememberDraft();
      };
      return name;
    }
    (shortcutDraft || data.folders).forEach(row);
    if (shortcutDraft) message('Unsaved folder draft.');
    var actions = element('div', undefined, pane, 'folder-edit-actions');
    if (data.canAddFolders !== false) {
      var add = element('button', 'Add folder', actions, 'settings-small-button'); add.type = 'button';
      add.onclick = function () { row({}).focus(); rememberDraft(); };
    }
    var transferStatus = window.StreamFolderList.mount(actions, {
      kind: 'shortcuts',
      read: function () { return rows.map(entry => [entry.name.value.trim(), entry.path.value.trim()]); },
      stage: function (entries) {
        if (save.disabled) throw Error('Wait for the folder menu to finish saving.');
        var remaining = new Set(data.folders);
        function take(path, name) {
          for (var folder of remaining) {
            if (folder.path === path && (name === undefined || folder.name === name)) {
              remaining.delete(folder);
              return folder.id;
            }
          }
        }
        var draft = entries.map(function ([name, path]) {
          return { name: name, path: path, id: take(path, name) };
        });
        draft.forEach(function (entry) {
          if (!entry.id) entry.id = take(entry.path);
          if (!entry.id && data.canAddFolders === false) throw Error('Switch this machine to Server before adding a new folder shortcut.');
        });
        list.replaceChildren(); rows = []; draft.forEach(row);
        rememberDraft();
        if (draft.length === data.folders.length && draft.every(function (entry, index) {
          var saved = data.folders[index];
          return entry.id === saved.id && entry.name === saved.name && entry.path === saved.path;
        })) {
          shortcutDraft = null;
          return 'The imported list already matches the saved menu.';
        }
      }
    });
    var save = element('button', 'Save folder menu', actions, 'settings-small-button'); save.type = 'button';
    save.onclick = async function () {
      var submitted = rows.slice();
      var controls = Array.from(pane.querySelectorAll('input,button')).map(function (control) {
        var state = { control: control, disabled: control.disabled }; control.disabled = true; return state;
      });
      status.textContent = 'Saving folders…';
      try {
        var result = await request({ folders: readDraft() });
        result.folders.forEach(function (folder, index) { submitted[index].id = folder.id; });
        data = result;
        shortcutDraft = null;
        update(result, false, true);
        if (pane.isConnected) { transferStatus(''); message('Folder menu saved.'); }
      } catch (error) { if (pane.isConnected) message(error.message, true); }
      finally { controls.forEach(function (state) { state.control.disabled = state.disabled; }); }
    };
  }
  async function reloadAfterApply() {
    update(await request(), false, true);
  }
  window.StreamFolders = {
    prepareStart: prepareStart, startControl: startControl, reloadAfterApply: reloadAfterApply,
    mount: mount, settings: settings, updateScanStatus: updateScanStatus, select: select,
    keyboardTab: keyboardTab, isOpen: function () { return folderMenuOpen; },
    selected: function () { return selected; },
    selectedPath: function () { return folders.find(function (folder) { return folder.id === selected; })?.path || ''; },
    choices: function () { return folders.map(function (folder) { return { id: folder.id, name: folder.name }; }); },
    configured: configured
  };
})();
