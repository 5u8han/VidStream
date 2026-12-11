(function () {
  'use strict';

  var config = JSON.parse(document.getElementById('app').dataset.config || '{}');
  var enabled = config.mediaTrashEnabled === true;
  var pendingMoves = new Set();
  var undoTimers = new Map();
  var batchSize = 50;
  var stack = node('div', 'media-undo-stack');
  stack.setAttribute('role', 'region');
  stack.setAttribute('aria-label', 'Recent deletions');
  var announcement = node('span', 'visually-hidden');
  announcement.setAttribute('role', 'status');
  stack.appendChild(announcement);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) undoTimers.forEach(function (paint) { paint(); });
  });

  async function request(action, body) {
    var response = await fetch('/api/trash' + (action ? '/' + action : ''), body ? {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    } : undefined);
    var data = await response.json().catch(function () { return {}; });
    if (!response.ok) throw Object.assign(Error(data.error || 'VidStream could not access Trash.'), { status: response.status });
    if (action ? data.ok !== true : typeof data.enabled !== 'boolean' || !Array.isArray(data.items))
      throw Error('VidStream returned an unexpected Trash response. Refresh to check the file.');
    return data;
  }

  function node(tag, className, value) {
    var element = document.createElement(tag);
    if (className) element.className = className;
    if (value) element.textContent = value;
    return element;
  }

  function button(label) {
    var element = node('button', 'dashboard-next', label);
    element.type = 'button';
    return element;
  }

  function place(parent, before = null) {
    if (stack.parentElement !== parent) parent.insertBefore(stack, before);
  }

  function addUndo(item, result, restore, report, elapsed = 0, announce = true) {
    var duration = result.undoMs;
    var remaining = Number.isFinite(result.undoUntil) && Number.isFinite(result.serverNow)
      ? result.undoUntil - result.serverNow : duration;
    remaining = Math.min(remaining, duration) - elapsed;
    if (!Number.isFinite(remaining) || remaining <= 0 || undoTimers.has(result.undoId)) return;

    var row = node('div', 'media-undo');
    var clock = node('span', 'media-undo-clock');
    var secondsLeft = node('span', 'media-undo-seconds');
    clock.appendChild(secondsLeft);
    clock.setAttribute('aria-hidden', 'true');
    var wave = node('span', 'media-undo-wave');
    wave.setAttribute('aria-hidden', 'true');
    for (var index = 0; index < 5; index++) wave.appendChild(node('span'));
    var message = node('div', 'media-undo-message');
    var name = node('span', 'media-undo-name', 'Deleted ' + item.filename);
    name.title = item.filename;
    var time = node('span', 'media-undo-time');
    message.append(name, time);
    var action = node('button', 'media-undo-button', 'Undo');
    action.type = 'button';
    action.setAttribute('aria-label', 'Undo deletion of ' + item.filename);
    var fuse = node('span', 'media-undo-fuse');
    fuse.setAttribute('aria-hidden', 'true');
    row.append(clock, wave, message, action, fuse);
    row.style.setProperty('--undo-duration', remaining + 'ms');
    row.style.setProperty('--undo-start-fraction', String(remaining / duration));
    row.style.setProperty('--undo-start-angle', (remaining / duration * 360) + 'deg');
    announcement.after(row);
    if (announce) announcement.textContent = item.filename + ' deleted. You have ' + Math.ceil(remaining / 1000) + ' seconds to undo.';

    var started = performance.now();
    var wallStart = Date.now();
    var timer;
    var restoring = false;
    function left() {
      return remaining - Math.max(performance.now() - started, Date.now() - wallStart);
    }
    function remove(restoreFocus) {
      var hasFocus = row.contains(document.activeElement) || restoreFocus && document.activeElement === document.body;
      clearTimeout(timer);
      undoTimers.delete(result.undoId);
      row.remove();
      if (hasFocus) (stack.querySelector('.media-undo-button:not(:disabled)') ||
        stack.parentElement?.querySelector('.lightbox-bar button, .header button'))?.focus({ preventScroll: true });
    }
    function paint() {
      clearTimeout(timer);
      var millis = left();
      if (millis <= 0 && !restoring) { remove(); return; }
      var seconds = Math.max(0, Math.ceil(millis / 1000));
      var fraction = Math.max(0, millis / duration);
      secondsLeft.textContent = String(seconds);
      time.textContent = restoring ? 'Restoring to its folder…' : 'Permanent removal in ' + seconds + 's';
      row.dataset.urgency = seconds <= 2 ? 'critical' : seconds <= 5 ? 'near' : 'normal';
      row.style.setProperty('--undo-fraction', String(fraction));
      row.style.setProperty('--undo-angle-count', (fraction * 360) + 'deg');
      if (millis > 0) timer = setTimeout(paint, Math.max(1, millis - (seconds - 1) * 1000));
    }
    undoTimers.set(result.undoId, paint);
    paint();
    action.onclick = async function () {
      if (left() <= 0) { remove(); return; }
      var restoreFocus = row.contains(document.activeElement);
      restoring = true;
      action.disabled = true;
      row.dataset.restoring = '';
      paint();
      try {
        await request('undo', { id: result.undoId });
      } catch (error) {
        restoring = false;
        action.disabled = false;
        delete row.dataset.restoring;
        report(error.message);
        if (error.status === 410) remove(restoreFocus);
        else paint();
        return;
      }
      remove(restoreFocus);
      restore?.(item);
      report('Restored ' + item.filename);
    };
  }

  async function recover(restore, report) {
    if (!enabled) return;
    var started = performance.now();
    try {
      var result = await request('undo-window');
      var elapsed = performance.now() - started;
      for (var entry of result.pending) {
        addUndo({ id: entry.itemId, filename: entry.filename },
          { ...entry, undoMs: result.undoMs, serverNow: result.serverNow }, restore, report, elapsed, false);
      }
    } catch {}
  }

  async function deleteOriginal(item, callback, restore, notify) {
    if (!item?.id || pendingMoves.has(item.id)) return false;
    var report = typeof notify === 'function' ? notify : window.alert.bind(window);
    if (!enabled) {
      report('Deleting originals requires a writable media mount and owner opt-in.');
      return false;
    }
    pendingMoves.add(item.id);
    try {
      var result = await request('delete-original', { itemId: item.id, sourceVersion: item.sourceVersion ?? null });
      callback?.(item);
      if (result.undoId && result.undoMs > 0) addUndo(item, result, restore, report);
      else if (result.alreadyMissing) report('Removed the missing file from the library.');
      return true;
    } catch (error) {
      report(error.message);
      return false;
    } finally {
      pendingMoves.delete(item.id);
    }
  }

  function mount(parent, callbacks = {}) {
    var pane = node('section', 'dashboard-body dashboard-trash');
    pane.hidden = true;
    pane.setAttribute('aria-label', 'Trash');
    var tools = node('div', 'dashboard-notification-tools');
    var title = node('h3', '', 'Trash');
    var refresh = button('Refresh');
    tools.append(title, refresh);
    var info = node('p', 'modal-sub');
    var status = node('p', 'modal-sub');
    status.setAttribute('role', 'status');
    var list = node('ul', 'dashboard-notification-list');
    var more = button('Show more');
    more.hidden = true;
    pane.append(tools, info, status, list, more);
    parent.appendChild(pane);

    var rows = [], rendered = 0, sequence = 0, committing = false;
    var disabledCopy = 'Enable deletion in Manage folders and apply the Docker changes to write to these libraries.';

    function updateList() {
      more.hidden = rendered >= rows.length;
      if (!rows.length) info.textContent = enabled ? 'Your trash is empty.' : disabledCopy;
    }

    function renderBatch() {
      var firstNewAction;
      for (var end = Math.min(rows.length, rendered + batchSize); rendered < end; rendered++) {
        var item = rows[rendered];
        var row = node('li', 'dashboard-notification dashboard-trash-row');
        var heading = node('div', 'dashboard-notification-title');
        heading.appendChild(node('strong', '', item.relPath));
        if (item.at && Number.isFinite(Date.parse(item.at))) {
          var time = node('time', '', new Date(item.at).toLocaleString());
          time.dateTime = item.at;
          heading.appendChild(time);
        }
        row.appendChild(heading);
        if (item.state === 'trashed' && enabled) {
          var actions = node('div', 'dashboard-notification-actions');
          var restore = button('Restore');
          var remove = button('Delete permanently');
          remove.classList.add('dashboard-trash-delete');
          restore.onclick = action('restore', item, row, restore, remove);
          remove.onclick = action('delete', item, row, restore, remove);
          actions.append(restore, remove);
          row.appendChild(actions);
          firstNewAction ||= restore;
        } else if (item.state !== 'trashed') {
          row.appendChild(node('p', 'modal-sub', 'Needs attention. Reconnect the original media mount and refresh.'));
        }
        list.appendChild(row);
      }
      updateList();
      return firstNewAction;
    }

    function action(kind, item, row, restore, remove) {
      return async function () {
        if (committing || refresh.disabled) return;
        var permanent = kind === 'delete';
        if (permanent && !window.confirm('Permanently delete “' + item.relPath + '” from storage? This cannot be undone.')) return;
        committing = true;
        var opened = sequence;
        refresh.disabled = restore.disabled = remove.disabled = true;
        status.textContent = permanent ? 'Deleting from storage…' : 'Restoring…';
        try {
          await request(kind, permanent ? { id: item.id, confirm: true } : { id: item.id });
          if (!permanent) callbacks.onRestore?.(item);
          if (pane.hidden) return;
          if (opened !== sequence) {
            await load();
            return;
          }
          var next = row.nextElementSibling || row.previousElementSibling;
          rendered--;
          rows = rows.filter(function (entry) { return entry.id !== item.id; });
          row.remove();
          updateList();
          status.textContent = permanent ? 'Permanently deleted.' : 'Restored to its original folder.';
          (next?.querySelector('button') || (more.hidden ? refresh : more)).focus({ preventScroll: true });
        } catch (error) {
          if (!pane.hidden && opened === sequence) status.textContent = error.message;
        } finally {
          committing = restore.disabled = remove.disabled = false;
          if (opened === sequence) refresh.disabled = false;
        }
      };
    }

    async function load() {
      var current = ++sequence;
      refresh.disabled = true;
      status.textContent = 'Loading Trash…';
      try {
        var data = await request();
        if (current !== sequence || pane.hidden) return;
        enabled = data.enabled === true;
        rows = data.items;
        rendered = 0;
        list.replaceChildren();
        info.textContent = enabled
          ? 'Restore a file to its original folder or permanently remove it from storage.'
          : disabledCopy;
        renderBatch();
        status.textContent = '';
      } catch (error) {
        if (current === sequence && !pane.hidden) status.textContent = error.message;
      } finally {
        if (current === sequence) refresh.disabled = false;
      }
    }

    refresh.onclick = load;
    more.onclick = function () {
      var next = renderBatch();
      (next || (more.hidden ? refresh : more)).focus({ preventScroll: true });
    };

    return {
      open: function () {
        if (!pane.hidden) return;
        pane.hidden = false;
        load();
      },
      close: function () {
        sequence++;
        pane.hidden = true;
        rows = [];
        rendered = 0;
        list.replaceChildren();
        more.hidden = true;
        info.textContent = '';
        status.textContent = '';
      }
    };
  }

  window.StreamMediaTrash = { enabled: function () { return enabled; }, deleteOriginal: deleteOriginal, place: place, mount: mount, recover: recover };
})();
