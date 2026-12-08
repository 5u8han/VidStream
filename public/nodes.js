(function () {
  'use strict';
  var app = document.getElementById('app');
  if (!app) return;
  var config = JSON.parse(app.dataset.config || '{}');
  var snapshot = null, subscribers = new Set();
  var homeKey = 'stream-node-home', returnKey = 'stream-node-return';
  var home = '', confirmedHome = '', homeConfirmed = false;
  var fetches = new Set();

  function rootAddress(value) {
    if (typeof value !== 'string' || value.length > 2048 || /[\u0000-\u0020]/.test(value)) return null;
    try {
      var url = new URL(value);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
          url.pathname !== '/' || url.search || url.hash) return null;
      return url.origin;
    } catch (_) { return null; }
  }
  function saveHome(value) {
    home = rootAddress(value) || '';
    confirmedHome = home; homeConfirmed = Boolean(home);
    try {
      if (home) localStorage.setItem(homeKey, JSON.stringify({ url: home, confirmed: true }));
      else localStorage.removeItem(homeKey);
    } catch (_) {}
    try { sessionStorage.removeItem(returnKey); } catch (_) {}
  }
  try {
    var previous = localStorage.getItem(homeKey), record = null;
    try { record = JSON.parse(previous || 'null'); } catch (_) {}
    var remembered = record && record.confirmed === true ? rootAddress(record.url) : null;
    if (remembered) { confirmedHome = remembered; home = remembered; homeConfirmed = true; }
    else if (previous) localStorage.removeItem(homeKey);
  } catch (_) {}
  try {
    var sessionReturn = rootAddress(sessionStorage.getItem(returnKey));
    if (sessionReturn) { home = sessionReturn; homeConfirmed = sessionReturn === confirmedHome; }
  } catch (_) {}
  if (location.hash.startsWith('#vidstream-home=')) {
    var incoming = null;
    try {
      var parameters = new URLSearchParams(location.hash.slice(1));
      if (Array.from(parameters.keys()).length === 1) incoming = rootAddress(parameters.get('vidstream-home'));
    } catch (_) {}
    if (incoming) {
      home = incoming; homeConfirmed = incoming === confirmedHome;
      try { sessionStorage.setItem(returnKey, incoming); } catch (_) {}
    }
    history.replaceState(history.state, '', location.pathname + location.search);
  }
  function destination(value) {
    var origin = rootAddress(value);
    if (!origin) return null;
    var target = new URL(origin);
    target.hash = 'vidstream-home=' + encodeURIComponent(home || location.origin);
    return target.href;
  }
  function text(tag, value, parent, className) {
    var node = document.createElement(tag);
    if (value !== undefined && value !== null) node.textContent = value;
    if (className) node.className = className;
    if (parent) parent.appendChild(node);
    return node;
  }
  function action(label, parent, handler, className) {
    var button = text('button', label, parent, className || 'node-button');
    button.type = 'button';
    button.addEventListener('click', handler);
    return button;
  }
  function notify() { subscribers.forEach(function (fn) { fn(snapshot); }); }
  function accept(value) {
    if (!value || !value.self || !Array.isArray(value.peers) || !Array.isArray(value.nearby)) throw Error('Invalid library directory response');
    snapshot = value; notify(); return value;
  }
  async function api(path, body, owner) {
    var controller = new AbortController();
    fetches.add(controller);
    var timeout = setTimeout(function () { controller.abort(); }, 10000);
    var dialog = owner && owner.closest('dialog');
    function closed() { if (!dialog.open) controller.abort(); }
    if (dialog) dialog.addEventListener('close', closed);
    try {
      var response = await fetch(path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
        cache: 'no-store',
      });
      var result = await response.json();
      if (!response.ok) throw Error(result.error || 'Could not contact this library');
      return result;
    } finally {
      clearTimeout(timeout); fetches.delete(controller);
      if (dialog) dialog.removeEventListener('close', closed);
    }
  }
  function returnLink(parent, className) {
    if (!home || home === location.origin) return null;
    var link = text('a', null, parent, className || 'node-return');
    link.href = home + '/'; link.rel = 'noopener';
    link.setAttribute('aria-label', homeConfirmed ? 'Return to starting library' : 'Return to linked library');
    text('span', homeConfirmed ? '← Starting library' : '← Return to library', link);
    text('small', new URL(home).host, link);
    if (!homeConfirmed) text('small', 'From navigation link', link, 'node-return-hint');
    return link;
  }
  function currentName() { return snapshot?.self.name || config.node?.name || config.title || 'This library'; }
  function connectionState(peer) {
    if (peer.status === 'identity-changed') return { blocked: true, label: 'Identity changed · review connection', className: 'is-changed' };
    if (peer.online === true) return { label: 'Online', className: 'is-online' };
    if (peer.online === false) return { label: 'Offline · open anyway', className: 'is-offline' };
    return { label: 'Not checked · open anyway', className: 'is-unchecked' };
  }

  function mount(header) {
    if (!header || header.querySelector('.node-switcher')) return;
    header.classList.add('has-node-switcher');
    var wrap = text('div', null, header, 'node-switcher');
    var trigger = action('', wrap, function () { window.StreamSettings.open('nodes', trigger); }, 'node-trigger');
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-controls', 'stream-nodes');
    trigger.setAttribute('aria-expanded', 'false');
    text('span', null, trigger, 'node-trigger-icon').setAttribute('aria-hidden', 'true');
    text('span', 'Nodes', trigger, 'node-nav-label');
    text('span', 'Node', trigger, 'node-kind');
    var label = text('strong', currentName(), trigger, 'node-trigger-label');
    var badge = text('span', '', trigger, 'node-role-badge');
    badge.setAttribute('aria-hidden', 'true');
    text('span', '', trigger, 'node-trigger-arrow morph-trigger-chevron').setAttribute('aria-hidden', 'true');
    var morph = window.StreamMorph.mount(trigger, 'center');
    morph.surface.classList.add('morph-node');
    function render() {
      label.textContent = currentName();
      badge.textContent = (snapshot?.self.role || config.node?.role) === 'node' ? 'This node' : 'This server';
      trigger.setAttribute('aria-label', 'Switch node · ' + currentName());
    }
    render();
    subscribers.add(render);
  }

  function mountLocked(parent) {
    if (!parent || parent.querySelector('.node-locked-return')) return;
    if (returnLink(parent, 'node-locked-return')) parent.classList.add('has-node-return');
  }

  async function settings(pane, morph) {
    if (!pane || !config.isAdmin) return;
    pane.replaceChildren(); pane.classList.add('node-settings');
    var dialog = pane.closest('dialog'), initialized = false, poll = null;
    function alive() { return pane.isConnected && (!dialog || dialog.open); }
    var status = text('p', 'Loading library connections…', pane, 'node-status');
    status.setAttribute('role', 'status');
    function message(value, error) { if (!alive()) return; status.textContent = value; status.classList.toggle('is-error', Boolean(error)); }
    async function run(button, operation) {
      if (button.disabled) return;
      button.disabled = true;
      try { await operation(); }
      catch (error) { if (error.name !== 'AbortError') message(error.message, true); }
      finally { if (button.isConnected) button.disabled = false; }
    }
    function group(title) {
      var section = text('section', null, pane, 'node-settings-group');
      var heading = text('h3', title, section);
      return {
        section: section,
        heading: heading,
        grid: text('div', null, section, 'node-settings-grid'),
        editors: text('div', null, morph ? null : section, 'node-editor-host')
      };
    }
    var connections = group(morph ? 'Nodes' : 'Connections');
    var installation = group('This installation');
    var connectionSummary, currentRow;
    if (morph) {
      connections.section.classList.add('node-connections');
      installation.section.classList.add('node-installation');
      connectionSummary = text('p', 'Reading node status…', null, 'node-connection-summary');
      connections.heading.after(connectionSummary);
      currentRow = text('div', null, null, 'node-current-row');
      connections.grid.before(currentRow);
    }
    if (morph) pane.append(connections.editors, installation.editors);
    var selectedEditor = null, settingCount = 0, controls = [];
    function showEditor(editor) {
      if (selectedEditor) {
        selectedEditor.panel.hidden = true;
        selectedEditor.button.setAttribute('aria-expanded', 'false');
        if (addNode && selectedEditor === manual) addNode.setAttribute('aria-expanded', 'false');
      }
      selectedEditor = selectedEditor === editor ? null : editor;
      if (!selectedEditor) return;
      selectedEditor.panel.hidden = false;
      selectedEditor.button.setAttribute('aria-expanded', 'true');
      if (addNode && selectedEditor === manual) addNode.setAttribute('aria-expanded', 'true');
    }
    function editor(label, group) {
      var panel = text('section', null, group.editors, 'node-settings-section');
      panel.id = 'node-editor-' + (++settingCount);
      panel.setAttribute('aria-label', label);
      panel.hidden = true;
      var button = action(null, group.grid, function () { showEditor(setting); }, 'node-setting-button');
      button.setAttribute('aria-expanded', 'false');
      button.setAttribute('aria-controls', panel.id);
      var copy = text('span', null, button, 'node-setting-copy');
      text('span', label, copy, 'node-setting-name');
      var value = text('small', null, copy, 'node-setting-value');
      value.setAttribute('aria-hidden', 'true');
      value.hidden = true;
      var setting = { label: label, panel: panel, button: button, value: value };
      return setting;
    }
    function summary(setting, value) {
      var canShow = Boolean(value);
      setting.value.hidden = !canShow;
      setting.value.textContent = canShow ? value : '';
      setting.value.title = canShow ? value : '';
      setting.button.setAttribute('aria-label', canShow ? setting.label + ' · ' + value : setting.label);
    }
    function editorForm(setting) {
      return text('form', null, setting.panel, 'node-form');
    }
    function field(label, parent, type) {
      var wrap = text('label', label, parent, 'node-field');
      var input = text('input', null, wrap); input.type = type || 'text'; input.setAttribute('aria-label', label);
      return input;
    }
    function saveField(form, key, value) {
      var button = text('button', 'Save', form, 'node-button');
      button.type = 'submit';
      button.disabled = true;
      controls.push(button);
      form.addEventListener('submit', function (event) {
        event.preventDefault();
        void run(button, async function () {
          var data = await api('/api/nodes/settings', { [key]: value() }, pane);
          if (!alive()) return;
          accept(data);
          message('Library setting saved.');
        });
      });
    }
    var libraryName = editor('Library name', installation), nameForm = editorForm(libraryName);
    var name = field(libraryName.label, nameForm); name.maxLength = 80; name.required = true;
    saveField(nameForm, 'name', function () { return name.value.trim(); });

    var machineRole = editor('Machine role', installation), roleForm = editorForm(machineRole);
    var roleLabel = text('label', machineRole.label, roleForm, 'node-field');
    var role = text('select', null, roleLabel);
    text('option', 'Server', role).value = 'server';
    text('option', 'Node', role).value = 'node';
    text('p', 'Servers add connections. Nodes serve their own library.', roleForm, 'node-help');
    saveField(roleForm, 'role', function () { return role.value; });

    var libraryAddress = editor('Library address', installation), addressForm = editorForm(libraryAddress);
    var address = field(libraryAddress.label, addressForm, 'url'); address.placeholder = 'http://192.168.1.50'; address.autocomplete = 'url';
    saveField(addressForm, 'url', function () {
      var url = address.value.trim();
      if (url && !rootAddress(url)) throw Error('Enter a complete http:// or https:// address without a path, password, query or fragment.');
      return url;
    });

    var discoverySetting = editor('Discovery', installation), discoveryForm = editorForm(discoverySetting);
    var discoveryLabel = text('label', null, discoveryForm, 'node-check');
    var discovery = text('input', null, discoveryLabel); discovery.type = 'checkbox'; discovery.setAttribute('aria-label', 'Find nearby libraries');
    text('span', 'Find nearby libraries', discoveryLabel);
    var discoveryStatus = text('p', '', discoveryForm, 'node-help');
    saveField(discoveryForm, 'discoveryEnabled', function () { return discovery.checked; });

    var manual = editor(morph ? 'Connect Existing' : 'Add node', morph ? installation : connections);
    manual.button.hidden = true;
    if (morph) {
      installation.grid.prepend(manual.button);
      manual.button.classList.add('node-connect-action');
      summary(manual, 'Use an address');
    }
    var addForm = editorForm(manual);
    var otherAddress = field('Other library address', addForm, 'url'); otherAddress.required = true; otherAddress.placeholder = 'http://192.168.1.60'; otherAddress.autocomplete = 'url';
    var addNode;
    if (morph) {
      morph.extras.replaceChildren();
      addNode = action('+', morph.extras, function () {
        showEditor(manual);
        if (selectedEditor === manual) otherAddress.focus({ preventScroll: true });
      }, 'morph-add-node');
      addNode.setAttribute('aria-label', 'Add node');
      addNode.setAttribute('aria-controls', manual.panel.id);
      addNode.setAttribute('aria-expanded', 'false');
      addNode.hidden = true;
    }
    var check = text('button', 'Check library', addForm, 'node-button'); check.type = 'submit';
    var verifiedBox = text('div', null, manual.panel, 'node-verified'); verifiedBox.hidden = true;
    var checkGeneration = 0;
    otherAddress.addEventListener('input', function () { checkGeneration++; verifiedBox.hidden = true; verifiedBox.replaceChildren(); });
    async function checkPeer(value) {
      var generation = ++checkGeneration;
      verifiedBox.hidden = true; verifiedBox.replaceChildren();
      var url = rootAddress(value);
      if (!url) throw Error('Enter a complete http:// or https:// address without a path, password, query or fragment.');
      message('Checking this library address…');
      var result = await api('/api/nodes/probe', { url: url }, pane);
      if (!alive() || generation !== checkGeneration) return;
      var peer = result.peer;
      if (!peer || !rootAddress(peer.url) || typeof peer.id !== 'string') throw Error('Invalid library identity response');
      verifiedBox.hidden = false;
      text('strong', peer.name, verifiedBox);
      text('span', peer.url, verifiedBox, 'node-address');
      text('p', 'Verify this is the intended machine before saving the connection.', verifiedBox, 'node-help');
      var existing = (snapshot?.peers || []).find(function (entry) { return entry.id === peer.id; });
      var changingAddress = Boolean(existing && existing.url !== peer.url);
      if (changingAddress) text('p', 'This is the same library at a new address. Its saved address is ' + existing.url + '.', verifiedBox, 'node-help');
      action(changingAddress ? 'Update saved address' : 'Add to switcher', verifiedBox, function (event) {
        void run(event.currentTarget, async function () {
          var data = await api('/api/nodes/add', { url: peer.url, expectedId: peer.id, replaceAddress: changingAddress }, pane);
          if (!alive()) return;
          accept(data); verifiedBox.hidden = true; verifiedBox.replaceChildren(); otherAddress.value = '';
          message(changingAddress ? 'Saved address updated.' : 'Library added to the switcher.');
        });
      });
      message('Library found. Review it before adding.');
    }
    addForm.addEventListener('submit', function (event) { event.preventDefault(); void run(check, function () { return checkPeer(otherAddress.value.trim()); }); });
    var savedSection = text('section', null, pane, 'node-switch-section');
    if (!morph) pane.prepend(savedSection);
    else currentRow.after(savedSection);
    var homeLink = text('div', null, savedSection, 'node-home-link');
    var starting = editor('Starting node', connections);
    var homeActions = text('div', null, starting.panel, 'node-home-actions');
    function paintHome() {
      homeLink.replaceChildren();
      homeActions.replaceChildren();
      returnLink(homeLink);
      summary(starting, !home ? 'Automatic' : home === location.origin ? 'This node' : 'Another node');
      if (home && home !== location.origin && !homeConfirmed)
        action('Remember return address', homeActions, function () { saveHome(home); paintHome(); });
      if (home !== location.origin || !homeConfirmed)
        action('Set this as my starting node', homeActions, function () { saveHome(location.origin); paintHome(); });
      else text('p', 'This is your starting node.', homeActions, 'node-help');
    }
    paintHome();
    var savedList = text('div', null, savedSection, 'node-peer-list');
    var saved = editor('Saved nodes', connections);
    connections.grid.insertBefore(saved.button, starting.button);
    var managedList = text('div', null, saved.panel, 'node-peer-list');
    var refresh = action('Refresh status', saved.panel, function () {
      void run(refresh, async function () {
        accept(await api('/api/nodes/refresh', {}, pane));
        if (!alive()) return;
        message('Checking saved library status…');
        var attempts = 0;
        clearTimeout(poll);
        async function update() {
          if (!alive() || pane.hidden || document.hidden) return;
          try {
            var data = await api('/api/nodes', undefined, pane);
            if (!alive()) return;
            accept(data);
            if (data.refreshing && ++attempts < 12) poll = setTimeout(update, 1000);
            else message(data.refreshing ? 'Some libraries are still being checked. Their saved connections are retained.' : 'Library status updated.');
          } catch (error) { if (error.name !== 'AbortError') message(error.message, true); }
        }
        poll = setTimeout(update, 800);
      });
    });
    var nearby = editor('Nearby nodes', connections);
    nearby.button.hidden = true;
    var nearbyList = text('div', null, nearby.panel, 'node-peer-list');
    function paintPeers(data, list, editing) {
      list.replaceChildren();
      if (!data.peers.length && editing) text('p', 'No other libraries saved yet.', list, 'node-help');
      data.peers.forEach(function (peer) {
        var state = connectionState(peer);
        var row = text('article', null, list, 'node-peer');
        var href = destination(peer.url), canOpen = href && !state.blocked && !editing;
        var info = text(canOpen ? 'a' : 'div', null, row, 'node-peer-info');
        if (canOpen) { info.href = href; info.rel = 'noopener'; }
        text('strong', peer.name, info); text('small', peer.url, info, 'node-address');
        text('span', state.label, info, 'node-state ' + state.className);
        if (state.blocked && !editing) text('small', 'Review this address under Saved nodes.', info, 'node-help');
        if (!editing) return;
        var remove = action('Remove', row, function () {
          void run(remove, async function () {
            var updated = await api('/api/nodes/remove', { id: peer.id }, pane);
            if (!alive()) return;
            accept(updated); message('Connection removed.');
          });
        }, 'node-button node-remove');
        remove.setAttribute('aria-label', 'Remove ' + peer.name);
      });
    }
    function render(data) {
      if (!pane.isConnected) { subscribers.delete(render); clearTimeout(poll); return; }
      if (!alive() || !data) return;
      var canAdd = data.self.role !== 'node';
      if (!initialized) {
        name.value = data.self.name || currentName(); address.value = data.self.url || '';
        discovery.checked = Boolean(data.self.discoveryEnabled); role.value = canAdd ? 'server' : 'node';
        controls.forEach(function (control) { control.disabled = false; });
        initialized = true;
      }
      summary(libraryName, data.self.name);
      summary(machineRole, canAdd ? 'Server' : 'Node');
      summary(libraryAddress, data.self.url || 'Not set');
      summary(discoverySetting, data.self.discoveryEnabled ? 'On' : 'Off');
      summary(saved, data.peers.length + ' saved');
      summary(nearby, data.nearby.length + ' found');
      manual.button.hidden = !canAdd;
      nearby.button.hidden = !canAdd;
      if (addNode) addNode.hidden = !canAdd;
      if (morph) {
        var onlineCount = data.peers.filter(function (peer) { return peer.online === true && !connectionState(peer).blocked; }).length;
        connectionSummary.textContent = onlineCount + ' connected · ' + data.peers.length + ' saved';
        currentRow.replaceChildren();
        var info = text('div', null, currentRow, 'node-peer-info');
        text('strong', data.self.name || currentName(), info);
        text('span', canAdd ? 'This server' : 'This node', info, 'node-state is-online');
      }
      if (!canAdd) {
        if (selectedEditor === manual || selectedEditor === nearby) showEditor(selectedEditor);
        checkGeneration++; verifiedBox.hidden = true; verifiedBox.replaceChildren();
      }
      discoveryStatus.textContent = data.discovery?.error ? 'Discovery unavailable: ' + data.discovery.error : data.discovery?.active ? 'Nearby discovery is active on this network.' : data.self.discoveryEnabled ? 'Discovery is enabled but not active. Check the library address and network.' : 'Nearby discovery is off.';
      refresh.hidden = !data.peers.length;
      paintPeers(data, savedList, false);
      paintPeers(data, managedList, true);
      nearbyList.replaceChildren();
      if (!data.nearby.length) text('p', 'No nearby libraries detected.', nearbyList, 'node-help');
      data.nearby.forEach(function (peer) {
        var row = text('article', null, nearbyList, 'node-peer');
        var info = text('div', null, row, 'node-peer-info');
        text('strong', peer.name, info); text('small', peer.url, info, 'node-address');
        text('span', 'Unverified nearby library', info, 'node-state');
        var candidate = rootAddress(peer.url);
        var parsed = candidate && new URL(candidate);
        if (parsed && parsed.protocol === 'https:' && (/^\d+\.\d+\.\d+\.\d+$/.test(parsed.hostname) || parsed.hostname.startsWith('['))) {
          text('small', 'HTTPS requires the hostname on its certificate. Enter that hostname under Other library address.', info, 'node-help');
          action('Enter certificate hostname', row, function () {
            checkGeneration++; verifiedBox.hidden = true; verifiedBox.replaceChildren();
            showEditor(manual);
            otherAddress.value = 'https://'; otherAddress.focus();
            otherAddress.scrollIntoView({ block: 'center' });
            message('Enter this machine’s certificate hostname and published port, then choose Check library.');
          });
        }
        var button = action('Check library', row, function () {
          showEditor(manual);
          otherAddress.value = peer.url;
          void run(button, function () { return checkPeer(peer.url); });
        });
        button.setAttribute('aria-label', 'Check nearby ' + peer.name);
      });
    }
    subscribers.add(render);
    function closed() {
      if (dialog.open) return;
      clearTimeout(poll);
      subscribers.delete(render);
      dialog.removeEventListener('close', closed);
    }
    if (dialog) dialog.addEventListener('close', closed);
    try {
      var data = await api('/api/nodes', undefined, pane);
      if (!alive()) return;
      accept(data); message('');
    } catch (error) { if (error.name !== 'AbortError') message(error.message, true); }
  }

  window.addEventListener('pagehide', function () { fetches.forEach(function (controller) { controller.abort(); }); fetches.clear(); });
  window.StreamNodes = { mount: mount, mountLocked: mountLocked, settings: settings };
})();
