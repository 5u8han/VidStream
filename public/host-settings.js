(function () {
  'use strict';
  var folderDraft = null;
  var restartJob = null;

  function element(tag, parent, text, className) {
    var item = document.createElement(tag);
    if (text !== undefined) item.textContent = text;
    if (className) item.className = className;
    parent.appendChild(item);
    return item;
  }

  async function request(body) {
    var response = await fetch('/api/host', {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store', signal: AbortSignal.timeout(15000)
    });
    var value = await response.json().catch(function () { return null; });
    if (!response.ok || !value) {
      var message = response.status === 401 || response.status === 403 ? 'Sign in again on this machine to read host settings.' : 'Host settings are temporarily unavailable.';
      throw Object.assign(Error(value?.error || message), { status: response.status });
    }
    return value;
  }

  function restart(report) {
    if (restartJob) return restartJob;
    if (!window.confirm('Restart VidStream on this machine? Playback and indexing will pause. The tab refreshes when the service returns.')) {
      return Promise.resolve(false);
    }
    restartJob = restartService(report || function () {}).finally(function () { restartJob = null; });
    return restartJob;
  }

  async function restartService(report) {
    report('Requesting a restart of this VidStream service…');
    var accepted = await request({ action: 'restart' });
    var deadline = Date.now() + 10 * 60_000;
    var offline = false;
    report('Restart requested. Waiting for the service to return…');
    while (Date.now() < deadline) {
      await new Promise(function (resolve) { setTimeout(resolve, offline ? 2500 : 1000); });
      var state;
      try { state = await request(); }
      catch (error) {
        if (error.status === 401 || error.status === 403) throw error;
        offline = true;
        continue;
      }
      offline = false;
      var job = state.job;
      if (job?.id !== accepted.id || job.action !== 'restart') continue;
      if (job.state === 'failed') throw Error(job.message || 'The host could not complete the restart.');
      if (job.state === 'done') {
        report('VidStream restarted. Refreshing this tab…');
        window.location.reload();
        return true;
      }
    }
    throw Error('This tab could not confirm the restart. Check Settings → Host when VidStream returns.');
  }

  function mount(pane, dialog, mode) {
    var folderManager = mode === 'folders';
    var sources = [], sourceNames = new Map(), roots = [], trail = [], revision = '', connected = false;
    var dirty = false, busy = false, lastURL = '', role = 'server', nativePicker = false, canRestart = false;
    var originalPaths = [], originalWritable = false, originalMixed = false;
    var initialLoad = true;
    var status = element('p', pane, 'Connecting to the machine running VidStream…', 'host-status');
    status.setAttribute('role', 'status');
    var hostMeter = window.StreamProgress.mount(pane);
    var address = element('p', pane, undefined, 'host-address');
    address.hidden = true;
    var form = element('fieldset', pane, undefined, 'host-editor');
    var folders = card('Top-level media folders');
    var list = element('ol', folders, undefined, 'host-source-list');
    var add = element('div', folders, undefined, 'host-actions');
    var pathInput = element('input', add);
    pathInput.placeholder = 'Absolute path on the host';
    pathInput.setAttribute('aria-label', 'New media folder on the host');
    var addPath = button(add, 'Add path', function () { selectSource(pathInput.value); });
    var pick = button(add, 'Browse host…', async function () {
      if (!browser.hidden) { browser.hidden = true; return; }
      browser.hidden = false;
      showRoots();
    });
    var native = button(add, 'Choose on host desktop…', async function () {
      note('Choose folders on the Docker machine’s desktop, or cancel the dialog there.');
      var selected = await command('pick-folders');
      var additions = (selected.paths || []).filter(function (path) { return !sources.includes(path); });
      if (!additions.length) { note(selected.paths?.length ? 'Those folders are already in the list.' : 'Folder selection canceled.'); return; }
      if (role === 'node' && sources.length + additions.length > 1) throw Error('A node uses one media folder. Remove its current folder to replace it.');
      if (sources.length + additions.length > 256) throw Error('Select up to 256 media folders.');
      sources.push(...additions);
      drawSources(); changed();
    });
    var transfer = element('div', folders, undefined, 'host-actions folder-transfer');
    var transferStatus = window.StreamFolderList.mount(transfer, {
      kind: 'mounts',
      read: function () { return sources.map(path => [path]); },
      resolveShortcuts: function (rows) {
        var aliases = new Map(Array.from(sourceNames, function ([path, name]) { return [name, path]; }));
        return rows.map(function ([name, relative]) {
          var path = aliases.get(relative || name);
          if (!path) throw Error('“' + (relative || name) + '” is not an existing mount on this host. Import the host folder CSV with absolute paths.');
          return [path];
        });
      },
      stage: function (rows) {
        if (busy) throw Error('Wait for the current host action to finish, then import again.');
        var paths = rows.map(row => row[0]);
        if (role === 'node' && paths.length > 1 && paths.some(path => !sourceNames.has(path))) {
          throw Error('Select one folder for a node, or change its role to Server before adding more.');
        }
        sources = paths;
        browser.hidden = true;
        drawSources();
        changed();
        if (!connected) return 'Folder list staged. Connect the host helper before applying it.';
        if (!dirty) return 'The imported list already matches Docker.';
      }
    });
    var browser = element('div', folders, undefined, 'host-browser');
    browser.hidden = true;
    browser.setAttribute('aria-label', 'Host folder browser');
    var permissionLabel = element('label', folders, undefined, 'host-media-access');
    var writable = element('input', permissionLabel);
    writable.type = 'checkbox';
    element('span', permissionLabel, 'Allow deletion and disk favorite tags');
    writable.onchange = changed;
    element('p', folders, 'This permits changes to files within the selected mounts.');
    var resources = card('Memory and network');
    var fields = element('div', resources, undefined, 'host-fields');
    var memory = field(fields, 'Maximum RAM (GiB)', 'number', '2');
    var swap = field(fields, 'Additional swap (GiB)', 'number', '0');
    memory.min = '1'; swap.min = '0'; memory.max = swap.max = '99999';
    element('p', resources, 'The RAM ceiling covers indexing, playback and cached media. Leave memory for the host or Docker Desktop VM.');
    var access = element('select', element('label', fields, 'Network access'));
    [['local', 'This machine only'], ['lan', 'Local network'], ['specific', 'Specific IPv4 address']].forEach(function (entry) {
      access.add(new Option(entry[1], entry[0]));
    });
    var bind = field(fields, 'Listen address', 'text', '127.0.0.1');
    var host = field(fields, 'Hostname or IP for viewers', 'text', '127.0.0.1');
    var port = field(fields, 'HTTP port', 'number', '80');
    port.min = '1'; port.max = '65535';
    element('p', resources, 'Port 80 opens at the hostname alone. Ports such as 8080 need a port in the address. HTTPS requires a TLS proxy.');
    var actions = element('div', form, undefined, 'host-actions host-save-actions');
    var save = button(actions, 'Save to compose.yaml', async function () {
      var result = await command('save', Object.assign({ revision: revision }, configuration()));
      revision = result.revision;
      if (result.folders) setSources(result);
      showAddress(result.url);
      dirty = false;
      note('Saved to this host’s compose.yaml. Choose Apply and restart to use these settings.' + addressHint());
    });
    var updateFolders = button(actions, 'Update Docker to load folders', async function () {
      if (!sources.length) throw Error('Choose at least one media folder.');
      var body = { revision: revision, folders: sources.slice() };
      if (accessModeChanged()) body.mediaWritable = writable.checked;
      var confirmation = 'Load this folder list in Docker now? Playback will pause briefly while the gallery restarts.';
      if (body.mediaWritable === true) confirmation += ' The selected libraries will allow deletion and disk tagging.';
      if (!window.confirm(confirmation)) return;
      note('Saving the folder list and restarting the gallery…');
      var info = await command('apply-folders', body);
      if (!info.revision) return;
      revision = info.revision; setSources(info);
      dirty = false;
      if (folderManager) folderDraft = null;
      note('');
      transferStatus('Docker loaded ' + sources.length + (sources.length === 1 ? ' folder.' : ' folders.'));
      if ('mediaWritable' in body) { window.location.reload(); return; }
      try { await window.StreamFolders.reloadAfterApply(); }
      catch (_) { note('Docker loaded your folders. Refresh the gallery to reload its folder menu.'); }
    });
    updateFolders.classList.add('host-update-folders');
    var template = element('details', resources);
    element('summary', template, 'Prepare a setup file for another machine');
    var setup = element('div', template, undefined, 'host-fields');
    var templateRole = element('select', element('label', setup, 'Machine role'));
    templateRole.add(new Option('Server', 'server'));
    templateRole.add(new Option('Node · one folder', 'node'));
    var theme = element('select', element('label', setup, 'Default theme'));
    [['Light', 'light-table'], ['Dark', 'darkroom'], ['Follow device', 'system']].forEach(function (entry) { theme.add(new Option(entry[0], entry[1])); });
    var destinations = element('textarea', element('label', template, 'Destination folders · one absolute path per line', 'host-field'));
    destinations.rows = 3;
    destinations.placeholder = 'Leave blank to use this instance’s folders';
    element('p', template, 'Use the destination machine’s paths. Put the downloaded compose.yaml beside Start-Here on that machine and choose Start existing VidStream. The guided launcher can build the local image.');
    button(template, 'Download compose.yaml', exportCompose);
    var service = card('Run or move this instance');
    var layout = element('p', service);
    var runActions = element('div', service, undefined, 'host-actions');
    var restartCurrent = button(runActions, 'Restart VidStream', function () { return restart(note); });
    restartCurrent.setAttribute('aria-keyshortcuts', 'Shift+R');
    var power = button(runActions, 'Open power page', async function () {
      var url = await pairPower();
      location.assign(url.href);
    });
    element('p', service, 'Bookmark the power page to start the gallery after shutdown. Its recovery code unlocks it on a new browser.');
    var apply = button(actions, 'Apply and restart', function () {
      return lifecycle('apply', 'Restart this instance using the saved compose.yaml? Playback and scanning will pause.' + addressHint());
    });
    var resume = field(service, 'Start again after (minutes, 0 to stay stopped)', 'number', '0');
    resume.min = '0'; resume.max = '1440';
    var stop = button(service, 'Stop instance', function () {
      if (!resume.reportValidity()) return;
      var minutes = Number(resume.value);
      return lifecycle('stop', minutes ? 'Stop this instance for ' + minutes + ' minutes? Leave the host helper running for the scheduled start.' : 'Stop this instance and switch to its browser power page?', { resumeMinutes: minutes });
    });
    var migrate = button(service, 'Prepare to move…', function () {
      return lifecycle('migrate', 'Stop this instance and prepare its storage for copying? Wait for the power page to show Ready to copy before moving compose.yaml and vidstream-local.');
    });
    element('p', service, 'For a move, copy compose.yaml and vidstream-local together once the host confirms completion. Remap the media paths on the destination, then choose Start existing VidStream there.');
    var hostColumns = element('div', form, undefined, 'compact-column');
    var deploymentColumn = element('div', form, undefined, 'compact-column');
    if (folderManager) {
      form.classList.add('host-editor-folders');
      form.append(folders);
      save.remove(); apply.remove();
      hostColumns.remove();
      deploymentColumn.remove();
      resources.remove();
      service.remove();
    } else {
      folders.remove(); updateFolders.remove();
      hostColumns.append(service);
      deploymentColumn.append(resources);
    }
    form.appendChild(actions);
    var refresh = button(pane, 'Read host settings again', async function () {
      if (!dirty || window.confirm('Discard the unsaved changes in this form and reload the host settings?')) {
        await load(!initialLoad);
        initialLoad = false;
      }
    });
    if (folderManager) {
      refresh.textContent = 'Reload folders';
      actions.prepend(refresh);
      address.remove();
    }
    access.onchange = function () {
      if (access.value === 'local') host.value = '127.0.0.1';
      else if (host.value === '127.0.0.1') host.value = ['localhost', '127.0.0.1'].includes(location.hostname) ? '' : location.hostname;
      if (access.value === 'lan') bind.value = '0.0.0.0';
      networkFields();
    };
    function networkFields() {
      bind.parentElement.hidden = access.value !== 'specific';
      host.readOnly = access.value === 'local';
    }
    resources.addEventListener('input', changed);
    resources.addEventListener('change', changed);
    pathInput.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') { event.preventDefault(); addPath.click(); }
    });

    function card(title) {
      var section = element('section', form, undefined, 'settings-card');
      element('h3', section, title);
      return section;
    }
    function field(parent, title, type, initial) {
      var label = element('label', parent, title, 'host-field');
      var input = element('input', label);
      input.type = type; input.value = initial; input.required = true;
      return input;
    }
    function note(message, error) {
      status.textContent = message;
      status.classList.toggle('is-error', Boolean(error));
    }
    function available() { return pane.isConnected && dialog.open; }
    function paint() {
      form.inert = busy;
      form.setAttribute('aria-busy', String(busy));
      refresh.disabled = busy;
      save.disabled = !connected || !revision || !dirty;
      apply.disabled = stop.disabled = migrate.disabled = !connected || !revision || dirty;
      restartCurrent.disabled = !connected || !canRestart;
      restartCurrent.title = canRestart ? 'Restart the running service (Shift+R)' : 'Connect the latest Start-Here host helper';
      power.disabled = !connected || !revision;
      pick.disabled = !connected || (role === 'node' && sources.length > 0);
      native.hidden = !nativePicker;
      native.disabled = !connected || (role === 'node' && sources.length > 0);
      updateFolders.disabled = !connected || !revision || !dirty || !sources.length;
      writable.disabled = !connected;
      addPath.disabled = role === 'node' && sources.length > 0;
    }
    function accessModeChanged() {
      return originalMixed !== writable.indeterminate || originalWritable !== writable.checked;
    }
    function changed(event) {
      if (event && template.contains(event.target)) return;
      dirty = folderManager ? accessModeChanged() ||
        originalPaths.length !== sources.length || sources.some((path, index) => path !== originalPaths[index]) : true;
      if (folderManager) folderDraft = dirty ? { paths: sources.slice(), writable: accessModeChanged() ? writable.checked : null } : null;
      paint(); note(folderManager ? (dirty ? 'Draft ready. Review the list, then choose Update Docker to load folders.' : 'Current folders match Docker.') : 'Unsaved settings');
    }
    function restoreDraft(discard) {
      if (!folderManager) return;
      if (discard) { folderDraft = null; transferStatus(''); }
      if (!folderDraft) return;
      sources = folderDraft.paths.slice();
      if (folderDraft.writable !== null) {
        writable.indeterminate = false;
        writable.checked = folderDraft.writable;
      }
      drawSources();
      changed();
    }
    function button(parent, title, action) {
      var item = element('button', parent, title, 'settings-small-button');
      item.type = 'button';
      item.onclick = async function () {
        if (busy) return;
        busy = true; paint();
        try { await action(); }
        catch (error) { if (available()) note(error.message, true); }
        finally { busy = false; paint(); }
      };
      return item;
    }
    function setSources(info) {
      sources = info.folders.map(function (folder) { return folder.path; });
      sourceNames = new Map(info.folders.map(function (folder) { return [folder.path, folder.name]; }));
      roots = info.roots || [];
      originalPaths = sources.slice();
      originalWritable = info.mediaWritable === true;
      originalMixed = !originalWritable && info.folders.some(folder => folder.writable);
      writable.checked = originalWritable; writable.indeterminate = originalMixed;
      browser.hidden = true;
      drawSources();
    }
    function drawSources() {
      list.replaceChildren();
      sources.forEach(function (path, index) {
        var row = element('li', list);
        var info = element('span', row);
        element('strong', info, sourceNames.get(path) || path.split(/[\\/]/).filter(Boolean).pop() || path);
        element('small', info, (index === 0 ? 'Default · ' : '') + path);
        var order = element('div', row, undefined, 'host-row-actions');
        function move(delta) {
          var destination = index + delta;
          sources.splice(destination, 0, sources.splice(index, 1)[0]);
          changed(); drawSources();
        }
        var up = button(order, '↑', function () { move(-1); });
        var down = button(order, '↓', function () { move(1); });
        up.setAttribute('aria-label', 'Move ' + path + ' earlier');
        down.setAttribute('aria-label', 'Move ' + path + ' later');
        up.disabled = index === 0; down.disabled = index === sources.length - 1;
        var remove = button(order, 'Remove', function () { sources.splice(index, 1); changed(); drawSources(); });
        remove.setAttribute('aria-label', 'Remove mount for ' + path);
      });
    }
    function selectSource(value) {
      var path = value.trim();
      if (!path) throw Error('Choose or enter a host folder first.');
      if (sources.includes(path)) throw Error('This folder is already selected.');
      if (role === 'node' && sources.length > 0) throw Error('A node has one media folder. Remove the current mount to replace it.');
      if (sources.length >= 256) throw Error('Select up to 256 media folders.');
      sources.push(path); pathInput.value = ''; browser.hidden = true;
      changed(); drawSources();
    }
    function showRoots() {
      trail = []; browser.replaceChildren();
      element('strong', browser, 'Media locations on the Docker host');
      roots.forEach(function (root) { button(browser, root.path, function () { return browse(root.path, [], 0); }); });
      element('p', browser, roots.length ? 'Pick a folder within a mounted media drive, personal media location or approved tree.' :
        'No mounted media locations are available. Connect the NAS or DAS to this host. You can also choose a folder on its desktop.');
    }
    async function browse(path, ancestors, offset) {
      var result = await command('browse', { path: path, offset: offset });
      if (!available()) return;
      trail = ancestors;
      if (!offset) {
        browser.replaceChildren();
        element('strong', browser, result.path);
        var row = element('div', browser, undefined, 'host-actions');
        button(row, 'Back', function () {
          if (!trail.length) return showRoots();
          return browse(trail[trail.length - 1], trail.slice(0, -1), 0);
        });
        if (result.selectable !== false) button(row, 'Use this folder', function () { selectSource(result.path); });
      }
      browser.querySelector('.host-more')?.remove();
      (result.folders || []).forEach(function (folder) {
        button(browser, folder.name + ' ›', function () { return browse(folder.path, ancestors.concat(result.path), 0); });
      });
      if (result.nextOffset != null) {
        button(browser, 'More folders', function () { return browse(path, ancestors, result.nextOffset); }).classList.add('host-more');
      } else if (!offset && !result.folders.length) element('p', browser, 'No subfolders here.');
    }
    function configuration(paths = sources) {
      if (!paths.length) throw Error('Choose at least one top-level media folder.');
      for (var input of [memory, swap, host, port].concat(access.value === 'specific' ? [bind] : [])) {
        if (!input.checkValidity()) {
          if (!folderManager) input.reportValidity();
          throw Error(folderManager ? 'Check Memory and network in Settings before saving folders.' : 'Check the highlighted host setting.');
        }
      }
      return { folders: paths.slice(), deployment: {
        memory: Number(memory.value), swap: Number(swap.value), port: Number(port.value),
        bind: access.value === 'specific' ? bind.value.trim() : access.value === 'lan' ? '0.0.0.0' : '127.0.0.1',
        host: host.value.trim()
      } };
    }
    function showAddress(value) {
      lastURL = value || '';
      address.replaceChildren();
      address.hidden = !lastURL;
      if (!lastURL) return;
      var url;
      try { url = new URL(lastURL); } catch (_) { return; }
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return;
      var loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
      element('span', address, loopback ? 'Saved address on the Docker host · ' : 'Saved address after restart · ');
      if (loopback && !['127.0.0.1', 'localhost'].includes(location.hostname)) {
        element('code', address, url.origin);
      } else {
        var link = element('a', address, url.origin);
        link.href = url.origin;
      }
    }
    function addressHint() { return lastURL ? ' Saved address: ' + lastURL + '.' : ''; }
    async function exportCompose() {
      var paths = destinations.value.trim() ? destinations.value.split(/\r?\n/).map(function (path) { return path.trim(); }).filter(Boolean) : sources;
      var body = Object.assign(configuration(paths), { role: templateRole.value, theme: theme.value });
      var response = await fetch('/api/host/compose', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
      });
      if (!response.ok) throw Error((await response.json()).error || 'Could not export Compose.');
      var url = URL.createObjectURL(await response.blob());
      var link = element('a', pane);
      link.href = url; link.download = 'compose.yaml'; link.click(); link.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
      note('Downloaded a new setup template using the folders and limits shown here.');
    }
    async function waitFor(id, action) {
      var task = { inspect: 'Reading host configuration', browse: 'Reading host folders', save: 'Saving configuration',
        apply: 'Restarting gallery', restart: 'Restarting gallery', stop: 'Stopping gallery', migrate: 'Preparing portable storage',
        'apply-folders': 'Applying folder mounts', 'pick-folders': 'Waiting for folder selection', power: 'Connecting to power controls' }[action] || 'Working on host';
      var completed = false;
      hostMeter.set({ label: task });
      try {
        var result = await pollHost(id, action);
        completed = result !== null;
        return result || {};
      } finally {
        if (completed && !['inspect', 'browse', 'power'].includes(action)) {
          hostMeter.set({ label: task + ' · Complete', value: 1, total: 1 });
        } else hostMeter.clear();
      }
    }
    async function pollHost(id, action) {
      var lifecycleAction = ['apply', 'apply-folders', 'restart', 'stop', 'migrate'].includes(action);
      var started = Date.now(), reconnecting = false;
      while (available()) {
        await new Promise(function (resolve) { setTimeout(resolve, reconnecting ? 2500 : 800); });
        if (!available()) break;
        var result;
        try { result = await request(); }
        catch (error) {
          if (!lifecycleAction || error.status === 401 || error.status === 403) throw error;
          connected = false;
          if ((action === 'apply' || action === 'apply-folders' || action === 'restart') &&
              Date.now() - started < (action === 'apply-folders' ? 35 * 60_000 : action === 'restart' ? 10 * 60_000 : 120_000)) {
            reconnecting = true;
            note('Restart requested. Waiting for the app at this address…' + addressHint());
            continue;
          }
          if (action === 'migrate') {
            note('The webapp is offline. Before copying, find READY TO COPY for job ' + id + ' in .vidstream-host-actions.log beside compose.yaml.');
          } else if (action === 'stop') {
            note('The host accepted the stop request. Check .vidstream-host-actions.log for job ' + id + ' to confirm shutdown.');
          } else {
            note('The host accepted the restart request. Open the saved address to reconnect.' + addressHint());
          }
          return null;
        }
        if (!available()) break;
        connected = Boolean(result.connected && result.managed);
        canRestart = result.canRestart === true;
        var job = result.job;
        if (!job || job.id !== id) throw Error('The host job changed. Read the current host settings before trying again.');
        if (job.state === 'failed') throw Error(job.message || 'Host request failed.');
        if (job.state === 'done') { note(job.message || 'Host request finished.'); return job.result || {}; }
        if (!result.connected || Date.now() - started > (lifecycleAction ? 35 * 60 : action === 'pick-folders' ? 4 * 60 : 2 * 60) * 1000) {
          throw Error('Still waiting for confirmation. Reopen Host & folders to see the latest result.');
        }
        note((job.message || 'Waiting for the host…') + (lifecycleAction ? ' Job ' + id + '.' : ''));
      }
      throw Error('Host panel closed.');
    }
    async function command(action, data) {
      var started = await request(Object.assign({ action: action }, data));
      if (action === 'migrate') note('Migration accepted. Match job ' + started.id + ' in .vidstream-host-actions.log before copying.');
      return waitFor(started.id, action);
    }
    async function pairPower() {
      note('Connecting to this machine’s power page…');
      var result = await command('power');
      if (!Number.isInteger(result.port) || result.port < 1024 || result.port > 65535) throw Error('The host returned an invalid power port.');
      var url = new URL('/vidstream-host/', location.href);
      if (url.protocol !== 'https:') url.port = result.port;
      var check;
      try {
        var probe = await fetch(new URL('check', url), { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(5000) });
        if (probe.ok) check = await probe.json();
      } catch (_) {}
      if (check?.service !== 'vidstream-power') {
        throw Error(location.protocol === 'https:' ?
          'Route /vidstream-host/ through the HTTPS proxy to the host power port ' + result.port + ', then try again.' :
          'This browser cannot reach ' + url.origin + '. Check the host firewall or forward the power port through your SSH tunnel.');
      }
      await request({ action: 'pair-power', claim: result.claim });
      return url;
    }
    async function lifecycle(action, confirmation, data) {
      if (!window.confirm(confirmation)) return;
      if (action === 'stop' || action === 'migrate') {
        var url;
        try { url = await pairPower(); }
        catch (error) {
          if (!window.confirm(error.message + ' Continue without the browser power page? You can start the instance using Start-Here on the host.')) return;
        }
        if (url) {
          var submitted = await request(Object.assign({ action: action }, data));
          url.searchParams.set('job', submitted.id);
          location.assign(url.href);
          return;
        }
      }
      note('Sending request to the host…');
      await command(action, data);
    }
    async function load(discardDraft) {
      var state = await request();
      connected = Boolean(state.connected && state.managed);
      canRestart = state.canRestart === true;
      var previous = state.job;
      if (!connected) {
        revision = ''; roots = [];
        restoreDraft(discardDraft);
        note(state.managed ? 'To enable live controls, choose Start existing VidStream in Start-Here on this host.' :
          folderManager ? 'This installation uses manual mounts. Edit the media mounts in its Compose file.' : 'Manual installation. You can download a setup template here. Start-Here connects the host controls.');
        paint(); return;
      }
      if (previous && ['running', 'queued'].includes(previous.state)) {
        await waitFor(previous.id, previous.action);
        if (!connected || !available()) return;
      }
      var info = await command('inspect');
      if (!available()) return;
      nativePicker = Boolean(info.nativePicker);
      revision = info.revision; role = info.role || 'server'; templateRole.value = role;
      setSources(info);
      var settings = info.deployment;
      showAddress(settings.url);
      memory.value = settings.memory; swap.value = settings.swap;
      bind.value = settings.bind; host.value = settings.host; port.value = settings.port;
      access.value = settings.bind === '127.0.0.1' ? 'local' : settings.bind === '0.0.0.0' ? 'lan' : 'specific';
      layout.textContent = info.storage === 'legacy' ? 'This installation uses Docker volumes. Preparing a move copies them to portable storage and retains the old volumes.' : 'Portable storage uses the vidstream-local folder alongside compose.yaml.';
      dirty = false;
      restoreDraft(discardDraft);
      networkFields(); paint();
      if (previous?.state === 'failed') note(previous.message || 'The previous host operation failed.', true);
      else if (!dirty) note(folderManager ? '' : 'Connected to the host.' + addressHint());
    }
    networkFields(); paint(); refresh.click();
  }

  window.StreamHostSettings = { mount: mount, restart: restart };
})();
