(function () {
  'use strict';
  var labels = {
    unindexed: 'Media absent from catalog', failed: 'Absent with recorded import failure',
    catalogIssue: 'Catalog entry with an issue', catalogOnly: 'Catalog only', unverified: 'Could not verify on disk',
    unsupported: 'Unsupported files', unreadable: 'Unreadable directories'
  };
  function add(root, tag, value, className) {
    var node = document.createElement(tag);
    if (value !== undefined) node.textContent = value;
    if (className) node.className = className;
    root.appendChild(node); return node;
  }
  function button(root, label, action) {
    var result = add(root, 'button', label, 'dashboard-next');
    result.type = 'button'; result.onclick = action; return result;
  }
  function picker(root, label) {
    var field = add(root, 'label', label + ' ');
    return add(field, 'select', undefined, 'filter-select');
  }
  function number(count) { return count.toLocaleString(); }
  function time(value) { return new Date(value).toLocaleString(); }

  function mount(parent) {
    var panel = add(parent, 'section', undefined, 'dashboard-body inventory-panel');
    panel.hidden = true;
    add(panel, 'h3', 'Quick inventory');
    add(panel, 'p', 'Count files by walking directory entries. This reads names and file types without opening photos or decoding video.', 'modal-sub');
    var controls = add(panel, 'div', undefined, 'inventory-controls');
    var folder = picker(controls, 'Library');
    var run = button(controls, 'Count files', function () { change('capture'); });
    var compare = button(controls, 'Compare with catalog', function () { change('compare'); });
    add(panel, 'p', 'Count files saves one baseline for the selected library. A new count replaces the previous baseline after it finishes.', 'modal-sub');
    var cancel = button(controls, 'Cancel inventory', function () { change('cancel'); });
    var status = add(panel, 'p', '', 'modal-sub');
    status.setAttribute('role', 'status');
    var meter = window.StreamProgress.mount(panel);
    var report = add(panel, 'div');
    var details = add(panel, 'section');
    add(details, 'h4', 'Inspect paths');
    var filters = add(details, 'div', undefined, 'inventory-controls');
    var category = picker(filters, 'Result');
    Object.entries(labels).forEach(function (entry) { category.add(new Option(entry[1], entry[0])); });
    var root = picker(filters, 'Library root');
    var download = add(filters, 'a', 'Download these paths (CSV)', 'dashboard-next');
    download.download = '';
    var files = add(details, 'ul', undefined, 'inventory-paths');
    var count = add(details, 'p', '', 'modal-sub');
    var pages = add(details, 'div', undefined, 'inventory-controls');
    var previous = button(pages, 'Previous paths', function () { cursor = history.pop(); loadFiles(); });
    var next = button(pages, 'Next paths', function () { history.push(cursor); cursor = nextPath; loadFiles(); });
    var latest, revision = '', scopeKey, timer, statusRequest, listRequest, updating, cursor, nextPath, history = [];
    run.disabled = compare.disabled = true; cancel.hidden = details.hidden = true;
    folder.onchange = function () { if (latest) paint(latest); };
    category.onchange = root.onchange = function () { resetList(); };

    function resetList() {
      history = []; cursor = null;
      void loadFiles();
    }
    function summary(data) {
      report.replaceChildren();
      var saved = data.snapshot;
      details.hidden = !saved || !data.compatible;
      if (!saved) return;
      add(report, 'h4', saved.scope.name);
      add(report, 'p', 'Directory count from ' + time(saved.capturedAt) + ' to ' + time(saved.finishedAt) +
        '. Compared at ' + time(saved.comparedAt) + (saved.afterScan ? ' after a ' + saved.afterScan.status + ' scan.' : '.'), 'modal-sub');
      if (!data.compatible) {
        add(report, 'p', 'The mounted selection changed. Capture a new baseline to inspect or compare these folders.', 'modal-sub');
        return;
      }
      var t = saved.total;
      add(report, 'p', number(t.files) + ' regular files · ' + number(t.photos) + ' photos · ' + number(t.videos) +
        ' videos · ' + number(t.unsupported) + ' unsupported · ' + number(t.directories) + ' directories', 'dashboard-lead');
      var foot = number(t.excluded) + ' excluded entries (hidden names, archive and app storage, operating-system files, links or special files). Excluded directories were not traversed.';
      if (t.unreadable) foot += ' Partial inventory: ' + number(t.unreadable) + ' directories could not be fully read.';
      add(report, 'p', foot, 'modal-sub');
      var scroll = add(report, 'div', undefined, 'inventory-table');
      var table = add(scroll, 'table');
      var head = add(add(table, 'thead'), 'tr');
      ['Library root','Files','Supported','Catalog OK','Catalog issue','Absent','Import failed','Catalog only','Unverified'].forEach(function (title) { add(head, 'th', title).scope = 'col'; });
      var body = add(table, 'tbody');
      var options = root.value;
      root.replaceChildren(new Option('All roots', 'all'));
      function addRow(name, row) {
        var tr = add(body, 'tr'); add(tr, 'th', name).scope = 'row';
        [row.files, row.photos + row.videos, row.indexed, row.catalogIssue, row.unindexed, row.failed, row.catalogOnly, row.unverified || 0].forEach(function (n) { add(tr, 'td', number(n)); });
      }
      saved.groups.forEach(function (group, index) {
        addRow(group.path || 'Media root', group.counts);
        root.add(new Option(group.path || 'Media root', String(index)));
      });
      if (saved.groups.length > 1) addRow('Total', saved.total);
      if (options && Array.from(root.options).some(function (option) { return option.value === options; })) root.value = options;
      add(report, 'p', 'Absent files can still be waiting in an active scan. Catalog only means the catalog marks a file available and the inventory did not see its path. Files under unreadable directories appear separately as unverified. A completed scan refreshes this comparison using the saved names.', 'modal-sub');
      resetList();
    }
    async function loadFiles() {
      listRequest?.abort();
      if (panel.hidden || details.hidden || !latest?.snapshot) return;
      var signal = (listRequest = new AbortController()).signal;
      var query = new URLSearchParams({ result: category.value, revision: revision });
      if (root.value !== 'all') query.set('root', latest.snapshot.groups[Number(root.value)].path);
      download.href = '/api/inventory/files?' + query + '&format=csv';
      if (cursor !== null) query.set('after', cursor);
      previous.disabled = next.disabled = true;
      count.textContent = 'Loading paths…';
      try {
        var response = await fetch('/api/inventory/files?' + query, { signal: signal, cache: 'no-store' });
        var data = await response.json();
        if (!response.ok) throw Error(data.error || 'Could not load inventory paths.');
        if (signal.aborted) return;
        files.replaceChildren();
        data.rows.forEach(function (entry) {
          var row = add(files, 'li'); add(row, 'code', entry.path || '(Media root)');
          if (entry.detail) add(row, 'small', entry.detail);
        });
        count.textContent = data.rows.length ? 'Showing ' + number(data.rows.length) + ' paths on this page.' : 'No paths in this category.';
        nextPath = data.next;
        next.disabled = nextPath === null;
        previous.disabled = !history.length;
      } catch (error) { if (!signal.aborted) { files.replaceChildren(); count.textContent = error.message; } }
    }
    function paint(data) {
      latest = data;
      var job = data.job, key = JSON.stringify(data.folders);
      if (key !== scopeKey) {
        var value = scopeKey === undefined ? data.snapshot?.scope.id : folder.value; scopeKey = key;
        folder.replaceChildren(new Option('All configured media', ''));
        data.folders.forEach(function (item) { folder.add(new Option(item.name, item.id)); });
        if (Array.from(folder.options).some(function (opt) { return opt.value === value; })) folder.value = value;
      }
      if (job) folder.value = job.scope.id;
      cancel.hidden = !job;
      cancel.disabled = updating || job?.phase === 'Canceling';
      run.disabled = folder.disabled = Boolean(updating || job);
      compare.disabled = Boolean(updating || job || !data.compatible || folder.value !== data.snapshot?.scope.id);
      status.textContent = job ? job.phase + ' · ' + number(job.files) + ' files' + (job.path ? ' · ' + job.path : '') :
        data.error || (data.snapshot ? 'Saved inventory available.' : 'Choose a library to take the first inventory.');
      if (job) meter.set({ label: job.phase + ' · ' + number(job.files) + ' files' });
      else if (data.snapshot && !data.error) meter.set({ label: 'Inventory ready', value: 1, total: 1 });
      else meter.clear();
      var updated = data.snapshot?.comparedAt || '';
      if (revision !== updated || details.hidden === data.compatible) {
        revision = updated; summary(data);
      }
    }
    function schedule() {
      clearTimeout(timer);
      if (!panel.hidden && !document.hidden) timer = setTimeout(refresh, latest?.job ? 2000 : 12000);
    }
    async function refresh() {
      if (updating || panel.hidden || document.hidden) return;
      statusRequest?.abort();
      var signal = (statusRequest = new AbortController()).signal;
      try {
        var response = await fetch('/api/inventory', { signal: signal, cache: 'no-store' });
        if (!response.ok) throw Error('Could not read inventory status.');
        var data = await response.json();
        if (!signal.aborted) paint(data);
      } catch (error) { if (!signal.aborted) status.textContent = error.message; }
      finally { if (!signal.aborted) schedule(); }
    }
    async function change(action) {
      if (updating) return;
      updating = true; clearTimeout(timer); statusRequest?.abort();
      run.disabled = compare.disabled = cancel.disabled = true;
      try {
        var response = await fetch('/api/inventory', {
          method: 'POST', headers: { 'Content-Type':'application/json' }, body: JSON.stringify({ action: action, folder:folder.value })
        });
        var data = await response.json();
        if (!response.ok) throw Error(data.error || 'Inventory request failed.');
        updating = false;
        if (!panel.hidden) paint(data);
      } catch (error) {
        updating = false;
        if (!panel.hidden) { if (latest) paint(latest); else run.disabled = false; status.textContent = error.message; }
      } finally { schedule(); }
    }
    function visibility() { if (document.hidden) clearTimeout(timer); else refresh(); }
    return {
      open: function () {
        if (!panel.hidden) return;
        panel.hidden = false; revision = ''; document.addEventListener('visibilitychange', visibility); refresh();
      },
      close: function () {
        panel.hidden = true; clearTimeout(timer); statusRequest?.abort(); listRequest?.abort();
        document.removeEventListener('visibilitychange', visibility);
      }
    };
  }
  window.StreamQuickInventory = { mount: mount };
})();
