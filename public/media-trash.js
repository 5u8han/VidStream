(function () {
  'use strict';

  var config = JSON.parse(document.getElementById('app').dataset.config || '{}');
  var enabled = config.mediaTrashEnabled === true;
  var pendingMoves = new Set();
  var batchSize = 50;

  async function request(action, body) {
    var response = await fetch('/api/trash' + (action ? '/' + action : ''), body ? {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    } : undefined);
    var data = await response.json().catch(function () { return {}; });
    if (!response.ok) throw Error(data.error || 'VidStream could not access Trash.');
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

  async function deleteOriginal(item, callback, notify) {
    if (!item?.id || pendingMoves.has(item.id)) return false;
    var report = typeof notify === 'function' ? notify : window.alert.bind(window);
    if (!enabled) {
      report('Deleting originals requires a writable media mount and owner opt-in.');
      return false;
    }
    if (!window.confirm('Permanently delete “' + item.filename + '” from the library drive? This cannot be undone in VidStream.')) return false;
    pendingMoves.add(item.id);
    try {
      await request('delete-original', { itemId: item.id, sourceVersion: item.sourceVersion ?? null, confirm: true });
    } catch (error) {
      report(error.message);
      return false;
    } finally {
      pendingMoves.delete(item.id);
    }
    callback?.(item);
    return true;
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

  window.StreamMediaTrash = { enabled: function () { return enabled; }, deleteOriginal: deleteOriginal, mount: mount };
})();
