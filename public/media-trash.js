(function () {
  'use strict';

  var config = JSON.parse(document.getElementById('app').dataset.config || '{}');
  var enabled = config.mediaTrashEnabled === true;
  var pendingMoves = new Set();
  var undoTimers = new Map();
  var notices = new Map(), activeTimers = new Set();
  var reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  var circumference = 2 * Math.PI * 16;
  var home = document.getElementById('app'), homeBefore = null;
  var batchSize = 50;
  var stack = node('div', 'notification-stack');
  stack.setAttribute('role', 'region');
  stack.setAttribute('aria-label', 'Notifications');
  var announcement = node('span', 'visually-hidden');
  announcement.setAttribute('role', 'status');
  var urgentAnnouncement = node('span', 'visually-hidden');
  urgentAnnouncement.setAttribute('role', 'alert');
  stack.append(announcement, urgentAnnouncement);
  function refreshTimers() {
    if (!document.hidden) activeTimers.forEach(function (paint) { paint(true); });
  }
  document.addEventListener('visibilitychange', refreshTimers);
  reducedMotion.addEventListener('change', refreshTimers);
  new MutationObserver(refreshTimers).observe(document.documentElement, {
    attributes: true, attributeFilter: ['data-effects', 'data-lightweight']
  });
  document.addEventListener('fullscreenchange', mountStack);
  document.addEventListener('webkitfullscreenchange', mountStack);
  new MutationObserver(function (changes) {
    if (activeTimers.size && changes.some(function (change) { return change.target.matches('dialog'); })) mountStack();
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });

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
    home = parent;
    homeBefore = before;
    mountStack();
  }

  function mountStack() {
    var modal = Array.from(document.querySelectorAll('dialog:modal')).pop();
    var fullscreen = document.fullscreenElement || document.webkitFullscreenElement;
    var parent = modal || home;
    if (!modal && fullscreen && fullscreen.tagName !== 'VIDEO' && !fullscreen.contains(home)) parent = fullscreen;
    if (!parent || stack.parentElement === parent) return;
    parent.insertBefore(stack, parent === home && homeBefore?.parentElement === home ? homeBefore : null);
    refreshTimers();
  }

  function bubble(title, mode, actionLabel, actionName) {
    mountStack();
    var row = node('div', 'notification-bubble');
    row.dataset.type = mode;
    var clock = node('span', 'notification-clock');
    var secondsLeft = node('span', 'notification-seconds');
    var dial = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    dial.setAttribute('viewBox', '0 0 40 40');
    var track = document.createElementNS(dial.namespaceURI, 'circle');
    track.setAttribute('cx', '20');
    track.setAttribute('cy', '20');
    track.setAttribute('r', '16');
    var ring = track.cloneNode();
    ring.setAttribute('stroke-dasharray', String(circumference));
    dial.append(track, ring);
    clock.append(dial, secondsLeft);
    clock.setAttribute('aria-hidden', 'true');
    var wave = node('span', 'notification-wave');
    wave.setAttribute('aria-hidden', 'true');
    for (var index = 0; index < 8; index++) wave.appendChild(node('span'));
    var message = node('div', 'notification-message');
    var heading = node('span', 'notification-title', title);
    heading.title = title;
    var detail = node('span', 'notification-detail');
    message.append(heading, detail);
    var action = node('button', mode === 'undo' ? 'notification-action media-undo-button' : 'notification-action', actionLabel);
    action.type = 'button';
    action.setAttribute('aria-label', actionName);
    var fuse = node('span', 'notification-fuse');
    var fill = node('span', 'notification-fill');
    fuse.appendChild(fill);
    fuse.setAttribute('aria-hidden', 'true');
    row.append(clock, wave, message, action, fuse);
    urgentAnnouncement.after(row);
    return { row: row, secondsLeft: secondsLeft, ring: ring, fill: fill, detail: detail, action: action };
  }

  function track(view, duration, remaining, message, expired) {
    var row = view.row;
    var started = performance.now();
    var wallStart = Date.now();
    var timer, lastSecond, ringMotion, barMotion;
    function left() {
      return remaining - Math.max(performance.now() - started, Date.now() - wallStart);
    }
    function remove(restoreFocus) {
      var hasFocus = row.contains(document.activeElement) || restoreFocus && document.activeElement === document.body;
      clearTimeout(timer);
      ringMotion?.cancel();
      barMotion?.cancel();
      activeTimers.delete(paint);
      var neighbor = row.nextElementSibling?.querySelector('button:not(:disabled)') ||
        row.previousElementSibling?.querySelector('button:not(:disabled)');
      row.remove();
      expired();
      if (hasFocus) {
        (neighbor || (stack.parentElement?.matches('dialog') ? stack.parentElement.querySelector('button') :
          stack.parentElement?.querySelector('.lightbox-bar button, .header button')))?.focus({ preventScroll: true });
      }
    }
    function progress(millis) {
      ringMotion?.cancel();
      barMotion?.cancel();
      var fraction = Math.max(0, millis / duration);
      var dash = (1 - fraction) * circumference + 'px';
      var scale = 'scaleX(' + fraction + ')';
      view.ring.style.strokeDashoffset = dash;
      view.fill.style.transform = scale;
      if (millis <= 0 || reducedMotion.matches || !view.ring.animate ||
          document.documentElement.matches('[data-effects="off"], [data-lightweight]')) {
        ringMotion = barMotion = null;
        return;
      }
      var timing = { duration: millis, easing: 'linear', fill: 'forwards' };
      ringMotion = view.ring.animate([{ strokeDashoffset: dash }, { strokeDashoffset: circumference + 'px' }], timing);
      barMotion = view.fill.animate([{ transform: scale }, { transform: 'scaleX(0)' }], timing);
    }
    function paint(resync) {
      clearTimeout(timer);
      var millis = left();
      if (millis <= 0 && !row.hasAttribute('data-restoring')) { remove(); return; }
      var seconds = Math.max(0, Math.ceil(millis / 1000));
      if (seconds !== lastSecond) {
        var digit = node('span', 'notification-digit', String(seconds));
        if (lastSecond != null) digit.dataset.previous = String(lastSecond);
        view.secondsLeft.replaceChildren(digit);
        row.dataset.urgency = seconds <= 3 ? 'critical' : seconds <= 6 ? 'near' : 'normal';
        row.toggleAttribute('data-vibrating', seconds <= 5);
        lastSecond = seconds;
      }
      view.detail.textContent = message(seconds);
      if (resync || !ringMotion || millis <= 0) progress(millis);
      if (millis > 0) timer = setTimeout(paint, Math.max(1, millis - (seconds - 1) * 1000));
    }
    activeTimers.add(paint);
    paint();
    return { left: left, remove: remove, paint: paint };
  }

  function notify(message, options = {}) {
    if (!message) return;
    if (typeof options === 'string') options = { type: options };
    var type = ['info', 'success', 'warning', 'error', 'debug'].includes(options?.type) ? options.type : 'info';
    var duration = options?.preview ? 10000 : type === 'warning' || type === 'error' ? 15000 : 12000;
    var key = typeof options?.key === 'string' ? options.key : null;
    if (key) notices.get(key)?.remove();
    var view = bubble(String(message), type, '×', 'Dismiss notification');
    view.action.classList.add('notification-close');
    if (options?.action?.label && typeof options.action.run === 'function') {
      var action = node('button', 'notification-action', String(options.action.label));
      action.type = 'button';
      action.onclick = async function () {
        action.disabled = true;
        try { await options.action.run(); }
        catch (error) { notify(error.message || 'The notification action could not finish.', 'error'); }
        finally { action.disabled = false; }
      };
      view.action.before(action);
    }
    var timeout = track(view, duration, duration, function () { return ''; }, function () { if (key) notices.delete(key); });
    view.action.onclick = function () { timeout.remove(); };
    if (key) notices.set(key, timeout);
    (type === 'error' ? urgentAnnouncement : announcement).textContent = String(message);
  }

  function addUndo(item, result, restore, report, elapsed = 0, announce = true) {
    var duration = result.undoMs;
    var remaining = Number.isFinite(result.undoUntil) && Number.isFinite(result.serverNow)
      ? result.undoUntil - result.serverNow : duration;
    remaining = Math.min(remaining, duration) - elapsed;
    if (!Number.isFinite(remaining) || remaining <= 0 || undoTimers.has(result.undoId)) return;

    var view = bubble('Deleted ' + item.filename, 'undo', '↩ Undo', 'Undo deletion of ' + item.filename);
    view.row.classList.add('media-undo');
    var timeout = track(view, duration, remaining, function (seconds) {
      return view.row.hasAttribute('data-restoring') ? 'Restoring to its folder…' : 'Permanent removal in ' + seconds + 's';
    }, function () { undoTimers.delete(result.undoId); });
    undoTimers.set(result.undoId, timeout);
    if (announce) announcement.textContent = item.filename + ' deleted. You have ' + Math.ceil(remaining / 1000) + ' seconds to undo.';

    var action = view.action, row = view.row;
    action.onclick = async function () {
      if (timeout.left() <= 0) { timeout.remove(); return; }
      var restoreFocus = row.contains(document.activeElement);
      action.disabled = true;
      row.dataset.restoring = '';
      timeout.paint();
      try {
        await request('undo', { id: result.undoId });
      } catch (error) {
        action.disabled = false;
        delete row.dataset.restoring;
        report(error.message, 'error');
        if (error.status === 410) timeout.remove(restoreFocus);
        else timeout.paint();
        return;
      }
      timeout.remove(restoreFocus);
      restore?.(item);
      report('Restored ' + item.filename, 'success');
    };
  }

  async function recover(restore, report = notify) {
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
    var report = typeof notify === 'function' ? notify : window.StreamMediaTrash.notify;
    if (!enabled) {
      report('Deleting originals requires a writable media mount and owner opt-in.', 'warning');
      return false;
    }
    pendingMoves.add(item.id);
    try {
      var result = await request('delete-original', { itemId: item.id, sourceVersion: item.sourceVersion ?? null });
      callback?.(item);
      if (result.undoId && result.undoMs > 0) addUndo(item, result, restore, report);
      else if (result.alreadyMissing) report('Removed the missing file from the library.', 'info');
      return true;
    } catch (error) {
      report(error.message, 'error');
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

  window.StreamMediaTrash = { enabled: function () { return enabled; }, deleteOriginal: deleteOriginal, place: place, mount: mount, recover: recover, notify: notify };
})();
