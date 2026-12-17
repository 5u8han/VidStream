(function () {
  'use strict';
  function node(tag, text, parent) {
    var n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    if (parent) parent.appendChild(n);
    return n;
  }
  async function api(url, body) {
    var r = await fetch(
      url,
      body === undefined
        ? {}
        : {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
          }
    );
    var j = await r.json();
    if (!r.ok) throw Object.assign(Error(j.error || j.reason || 'Request failed'), { code: j.code });
    return j;
  }
  function button(label, parent, action) {
    var b = node('button', label, parent);
    b.type = 'button';
    b.onclick = async function () {
      b.disabled = true;
      try {
        await action();
      } catch (e) {
        window.StreamMediaTrash?.notify(e.message, 'error');
      } finally {
        b.disabled = false;
      }
    };
    return b;
  }
  function select(label, values, parent) {
    var wrap = node('label', label, parent),
      s = node('select', undefined, wrap);
    s.setAttribute('aria-label', label);
    values.forEach(function (v) {
      var o = node('option', v[1], s);
      o.value = v[0];
    });
    return s;
  }
  function check(label, parent) {
    var wrap = node('label', label + ' ', parent),
      c = node('input', undefined, wrap);
    c.type = 'checkbox';
    return c;
  }
  function amount(n) {
    if (!Number.isFinite(n)) return 'Unavailable';
    var units = ['B', 'KB', 'MB', 'GB', 'TB'],
      i = 0;
    while (n >= 1000 && i < units.length - 1) {
      n /= 1000;
      i++;
    }
    return n.toFixed(i ? 1 : 0) + ' ' + units[i];
  }
  function toolCard(parent, title) {
    var section = node('section', undefined, parent);
    section.className = 'settings-card';
    node('h3', title, section);
    return section;
  }
  var workState, workControls;
  function updateLibraryStatus(data) {
    workState = { scanning: data.scanning, scanPaused: Boolean(data.progress?.pauseState), repairsPaused: data.repairWork?.paused === true,
      scanProgress: window.StreamProgress.scan(data), repairProgress: window.StreamProgress.repairs(data.repairWork) };
    if (workControls?.element.isConnected) workControls.paint();
    else workControls = null;
  }
  function queueControls(parent) {
    var row = node('div', undefined, parent);
    row.className = 'settings-tool-links';
    var scan = node('button', 'Indexing…', row);
    var repairs = node('button', 'Media repairs…', row);
    scan.type = repairs.type = 'button';
    var note = node('small', '', parent);
    note.setAttribute('role', 'status');
    var indexing = window.StreamProgress.mount(parent);
    var repairJobs = window.StreamProgress.mount(parent);
    var busy = false;
    function paint() {
      scan.disabled = repairs.disabled = busy || !workState;
      if (!workState) return;
      indexing.set(workState.scanProgress);
      repairJobs.set(workState.repairProgress);
      scan.textContent = workState.scanning ? (workState.scanPaused ? 'Resume indexing' : 'Pause indexing') : 'Start indexing';
      repairs.textContent = workState.repairsPaused ? 'Resume repairs' : 'Pause repairs';
    }
    async function change(repair) {
      if (busy || !workState) return;
      var before = workState;
      busy = true;
      paint();
      var result;
      try {
        if (repair) {
          result = await api('/api/repairs/control', { paused: !before.repairsPaused });
          workState.repairsPaused = result.paused;
          note.textContent = result.paused ? 'Repairs paused. Any current file can finish.' : 'Repairs resumed.';
        } else if (before.scanning) {
          result = await api('/api/scan-control', { paused: !before.scanPaused });
          workState.scanPaused = Boolean(result.pauseState);
          note.textContent = result.pauseState ? 'Indexing paused. Active operations can finish.' : 'Indexing resumed.';
        } else {
          result = await api('/api/rescan', {});
          if (result.started) workState.scanning = true;
          note.textContent = result.queued ? 'Indexing queued.' : 'Indexing started.';
        }
      } catch (error) {
        note.textContent = error.message;
      } finally {
        busy = false;
        paint();
        window.dispatchEvent(new Event('stream:scan-requested'));
      }
    }
    scan.onclick = function () { return change(false); };
    repairs.onclick = function () { return change(true); };
    workControls = { element: row, paint: paint };
    paint();
  }
  function maintenance(work, storageColumn) {
    var workload = toolCard(work, 'Background processing');
    queueControls(workload);
    var preset = select(
        'Background work',
        [
          ['browse', 'Browse comfortably'],
          ['balanced', 'Balanced'],
          ['process', 'Process faster']
        ],
        workload
      ),
      status = node('pre', 'Select Refresh status to inspect current work.', workload);
    preset.onchange = function () {
      api('/api/work/preset', { preset: preset.value })
        .then(refresh)
        .catch(function (e) {
          status.textContent = e.message;
        });
    };
    async function refresh() {
      var r = await api('/api/work');
      preset.value = r.work.preset;
      status.textContent =
        r.work.active
          .map(function (t) {
            return t.kind + ': ' + t.label;
          })
          .join('\n') || 'No background work running.';
      status.textContent += '\n' + r.work.queued.length + ' queued · ' + r.work.note;
      var failed = r.work.recent
        .filter(function (t) {
          return t.state === 'failed' || t.state === 'interrupted';
        })
        .slice(0, 5);
      failed.forEach(function (t) {
        status.textContent += '\n' + t.label + ': ' + t.error;
      });
    }
    button('Refresh status', workload, refresh);
    button('Refresh metadata & previews', workload, async function () {
      if (!window.confirm('Request a full refresh of metadata and previews for the library? This can take time and read original media again.')) return;
      var result = await api('/api/rescan', { force: true });
      status.textContent = result.queued ? 'Full refresh queued.' : 'Full refresh started.';
      window.dispatchEvent(new Event('stream:scan-requested'));
    });
    var backup = toolCard(storageColumn, 'Storage and backups');
    var storage = node('pre', '', backup);
    var measure = window.StreamProgress.mount(backup);
    button('Measure storage', backup, async function () {
      measure.set({ label: 'Measuring disk usage' });
      var r;
      try { r = await api('/api/maintenance/storage'); }
      catch (error) { measure.clear(); throw error; }
      measure.set({ label: 'Disk usage measured', value: 1, total: 1 });
      var cache = r.allocation?.cache;
      var categories = cache?.categories || {};
      var sizes = { thumb: 'Thumbnails', large: 'Viewing-size photos', poster: 'Video posters', preview: 'Optimized video previews', playback: 'Compatibility copies', 'viewed-source': 'Cached original playback' };
      var allocation = Object.entries(categories).map(function (entry) {
        return (sizes[entry[0]] || entry[0]) + ': ' + amount(entry[1].allocatedBytes) + ' on disk · ' + entry[1].files.toLocaleString() + ' files';
      });
      if (r.allocation?.cacheBacking) {
        allocation.push('Disk backing and snapshots: ' + amount(r.allocation.cacheBacking.allocatedBytes));
        var viewed = r.allocation.cacheBacking.categories?.['viewed-source'];
        if (viewed) allocation.push('Cached original playback on disk: ' + amount(viewed.allocatedBytes));
      }
      if (r.media?.photo) allocation.push('Measured gallery bytes per indexed photo: ' + amount(((categories.thumb?.allocatedBytes || 0) + (categories.large?.allocatedBytes || 0)) / r.media.photo));
      if (r.media?.video) allocation.push('Measured gallery bytes per indexed video: ' + amount(((categories.poster?.allocatedBytes || 0) + (categories.preview?.allocatedBytes || 0)) / r.media.video));
      storage.textContent = [
        'Original media: ' + amount(r.originalMediaBytes),
        'Preview cache: ' + amount(cache?.allocatedBytes ?? r.cacheBytes),
        'Application data: ' + amount(r.allocation?.data?.allocatedBytes ?? r.dataBytes),
        'Original archive: ' + amount(r.allocation?.archive?.allocatedBytes ?? r.archiveBytes),
        ...allocation,
        'Free on data disk: ' + amount(r.freeBytes),
        'Free on cache disk: ' + amount(r.cacheFreeBytes),
        r.mediaRamCache?.limitBytes
          ? 'Host RAM media cache: ' + amount(r.mediaRamCache.bytes) + ' / ' + amount(r.mediaRamCache.limitBytes) +
            (r.mediaRamCache.memoryPressure ? ' · paused while memory is low' : '')
          : 'Host RAM media cache: off',
        r.cacheRetention?.limitBytes ? 'Managed video cache: ' + amount(r.cacheRetention.bytes) + ' / ' + amount(r.cacheRetention.limitBytes) : 'Managed video cache: no eviction budget',
        r.note,
        'Folders: ' + JSON.stringify(r.paths, null, 2)
      ].join('\n');
    });
    var snapshot = window.StreamProgress.mount(backup);
    button('Create catalog backup', backup, async function () {
      snapshot.set({ label: 'Creating catalog backup' });
      var r;
      try { r = await api('/api/maintenance/backup', {}); }
      catch (error) { snapshot.clear(); throw error; }
      snapshot.set({ label: 'Catalog backup ready', value: 1, total: 1 });
      var link = node('a', 'Download consistent catalog snapshot', backup);
      link.href = r.url;
      link.download = r.name;
      node('p', r.note, backup);
    });
  }

  function fileTools(parent) {
    var relink = node('details', undefined, parent);
    node('summary', 'File path and artist label', relink);
    node(
      'p',
      'Copy the permanent media ID from the player Info panel. Relinking preserves its history, requires identical bytes, and refuses paths already owned by another item. Artist labels apply to the selected item and do not rename folders.',
      relink
    );
    var relinkStatus = node('p', '', relink);
    relinkStatus.setAttribute('role', 'status');
    var idLabel = node('label', 'Permanent media ID or link ID ', relink),
      mediaId = node('input', undefined, idLabel);
    mediaId.type = 'text';
    mediaId.setAttribute('aria-label', 'Media to manage');
    var pathLabel = node('label', 'New path relative to the media folder ', relink),
      relativePath = node('input', undefined, pathLabel);
    relativePath.type = 'text';
    relativePath.placeholder = 'Artist/video.mp4';
    button('Relink moved media', relink, async function () {
      var r = await api('/api/items/' + encodeURIComponent(mediaId.value.trim()) + '/relink', {
        path: relativePath.value.trim()
      });
      relinkStatus.textContent = 'Relinked ' + r.item.filename + '; identity and history retained.';
    });
    var aliasLabel = node('label', 'Artist display label (empty restores folder label) ', relink),
      alias = node('input', undefined, aliasLabel);
    alias.type = 'text';
    alias.maxLength = 120;
    button('Save artist label', relink, async function () {
      await api('/api/items/' + encodeURIComponent(mediaId.value.trim()) + '/preferences', {
        creatorAlias: alias.value
      });
      relinkStatus.textContent = 'Artist label saved. Refresh the gallery to see the new label.';
    });
  }

  function retention(parent) {
    var pane = toolCard(parent, 'History retention');
    var status = node('p', '', pane);
    status.setAttribute('role', 'status');
    var label = node('label', 'Retain raw activity for this many days: ', pane),
      days = node('input', undefined, label);
    days.type = 'number';
    days.min = '7';
    days.max = '3650';
    days.value = '90';
    var consent = check(
      'Remove older raw events, keeping cumulative counts and viewing positions',
      pane
    );
    button('Apply raw-event retention', pane, async function () {
      if (!consent.checked) throw Error('Check the event-removal confirmation first');
      var r = await api('/api/maintenance/retention', { days: Number(days.value), confirm: true });
      status.textContent = r.removed + ' old raw events removed. ' + r.note;
    });
  }
  function accountAndActivity(parent) {
    var grid = node('div', undefined, parent);
    grid.className = 'dashboard-account-grid';
    var account = toolCard(grid, 'Account');
    var mode = node('p', 'Reading sign-in settings…', account);
    button('Sign out', account, window.StreamSignOut);
    var history = toolCard(grid, 'Viewing history');
    var enabled = check('Record media activity', history);
    enabled.disabled = true;
    var status = node('p', '', history);
    status.setAttribute('role', 'status');
    var pending = window.StreamActivity?.pending() || 0;
    if (pending) node('p', pending + ' activity records waiting to sync from this browser.', history);
    async function readAccount() {
      var data = await api('/api/settings');
      if (!parent.isConnected) return;
      mode.textContent = data.security?.mode || 'Passphrase sign-in';
      enabled.checked = data.tracking !== false;
      enabled.disabled = false;
      window.StreamActivity?.setEnabled(enabled.checked);
      status.textContent = 'Saves hovers, opens and views. Playback position is saved separately.';
      retry.hidden = true;
    }
    var retry = button('Retry account settings', history, readAccount);
    retry.hidden = true;
    enabled.onchange = async function () {
      var wanted = enabled.checked;
      enabled.disabled = true;
      try {
        await api('/api/settings', { tracking: wanted });
        window.StreamActivity?.setEnabled(wanted);
        status.textContent = wanted ? 'Viewing history is on.' : 'Viewing history is off.';
      } catch (error) { enabled.checked = !wanted; status.textContent = error.message; }
      finally { enabled.disabled = false; }
    };
    readAccount().catch(function (error) {
      mode.textContent = 'Sign-in settings unavailable';
      status.textContent = error.message; retry.hidden = false;
    });
    retention(grid);
    var events = node('details', undefined, parent);
    node('summary', 'Recent viewing activity', events);
    var list = node('div', undefined, events);
    list.className = 'settings-activity-list';
    var cursor = null, loaded = false;
    var more = button('Load more activity', events, async function () {
      var page = await api('/api/activity' + (cursor ? '?before=' + encodeURIComponent(cursor) : ''));
      if (!parent.isConnected) return;
      if (!loaded && !page.events.length) node('p', 'No activity recorded yet.', list);
      page.events.forEach(function (event) {
        var row = node('article', undefined, list);
        node('strong', event.path, row);
        node('small', event.action + ' · ' + new Date(event.occurred_at).toLocaleString(), row);
      });
      loaded = true; cursor = page.next; more.hidden = !cursor;
    });
    events.addEventListener('toggle', function () { if (events.open && !loaded && !more.disabled) more.click(); });
  }
  async function preparePlayback(video, item, onMissing) {
    if (video._preparingPlayback) return;
    video._preparingPlayback = true;
    try {
      for (var attempt = 0; attempt < 180; attempt++) {
        if (!video.isConnected) return;
        var r = await api('/api/items/' + item.id + '/playback', { retry: attempt === 0 });
        if (!video.isConnected) return;
        if (r.state === 'failed') throw Error(r.error);
        if (r.state === 'completed') {
          video.dataset.sourceKind = 'compatible';
          video.src = r.url;
          await video.play().catch(function () {});
          return;
        }
        if (attempt === 0) window.StreamMediaTrash?.notify('Preparing a compatible playback copy…', { type: 'info', key: 'playback-' + item.id });
        await new Promise(function (resolve) {
          setTimeout(resolve, 1000);
        });
      }
      throw Error('Preparation is still running; reopen the video after checking Maintenance.');
    } catch (e) {
      if (!video.isConnected) return;
      if (e.code === 'MEDIA_SOURCE_MISSING') onMissing?.(item);
      else window.StreamMediaTrash?.notify(e.message, { type: 'error', key: 'playback-' + item.id });
    } finally {
      video._preparingPlayback = false;
    }
  }
  window.StreamLibraryTools = {
    maintenance: maintenance,
    updateLibraryStatus: updateLibraryStatus,
    accountAndActivity: accountAndActivity,
    fileTools: fileTools,
    preparePlayback: preparePlayback
  };
})();
