(function () {
  'use strict';
  var key = 'stream-toolbar';
  var items = {
    folders: 'Folders', node: 'Node', search: 'Search', previews: 'Play / pause previews',
    volume: 'Volume', options: 'Options', dashboard: 'Dashboard', settings: 'Settings'
  };
  var defaults = ['folders', 'search', 'previews', 'volume', 'settings'];
  var header, slot, compact = false, frame = 0;
  var current = read();

  function read() {
    var saved;
    try { saved = JSON.parse(localStorage.getItem(key) || 'null'); } catch (_) {}
    return {
      full: saved?.full === true,
      labels: saved?.labels !== false,
      refraction: saved?.refraction !== false,
      items: Array.isArray(saved?.items) ? saved.items.filter(function (id) { return Object.hasOwn(items, id); }) : defaults.slice()
    };
  }

  function save() {
    try { localStorage.setItem(key, JSON.stringify(current)); } catch (_) {}
    paint(true);
  }

  function paint(force = false) {
    if (!header) return;
    var next = !current.full && (compact ? scrollY > 16 : scrollY > 64);
    if (next === compact && !force) return;
    if (next && !compact) slot.style.setProperty('--toolbar-space', header.offsetHeight + 'px');
    header.classList.toggle('dock-compact', next);
    header.classList.toggle('dock-labels', current.labels);
    header.classList.toggle('dock-refract', current.refraction);
    header.querySelectorAll('[data-toolbar-part]').forEach(function (node) {
      node.classList.toggle('dock-omitted', !current.items.includes(node.dataset.toolbarPart));
      if (next && node.classList.contains('dock-omitted')) {
        node.querySelectorAll('details[open]').forEach(function (panel) { panel.open = false; });
      }
    });
    var restore = header.querySelector('.dock-restore');
    restore.hidden = !next || Array.from(header.querySelectorAll('[data-toolbar-part]')).some(function (node) {
      return !node.classList.contains('dock-omitted') && node.children.length > 0;
    });
    if (next !== compact || force) {
      compact = next;
      window.dispatchEvent(new Event('stream:dock-layout'));
    }
    if (!compact) slot.style.removeProperty('--toolbar-space');
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(function () { frame = 0; paint(); });
  }

  function mount(toolbar, openSettings) {
    header = toolbar;
    slot = document.createElement('div');
    slot.className = 'toolbar-slot';
    header.before(slot);
    slot.appendChild(header);
    header.querySelector('.header-title')?.setAttribute('data-toolbar-part', 'folders');
    header.querySelector('.node-switcher')?.setAttribute('data-toolbar-part', 'node');
    var restore = document.createElement('button');
    restore.type = 'button';
    restore.className = 'dock-restore icon-btn';
    restore.setAttribute('aria-label', 'Toolbar settings');
    restore.innerHTML = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" stroke-width="2" stroke-linecap="round"/></svg>';
    restore.onclick = function () { openSettings(restore); };
    header.appendChild(restore);

    var filter = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    filter.setAttribute('class', 'dock-filter-def');
    filter.setAttribute('aria-hidden', 'true');
    filter.innerHTML = '<filter id="vidstream-glass-refraction" x="-10%" y="-25%" width="120%" height="150%"><feTurbulence type="fractalNoise" baseFrequency=".018 .065" numOctaves="1" seed="13" result="glass"/><feDisplacementMap in="SourceGraphic" in2="glass" scale="8" xChannelSelector="R" yChannelSelector="G"/></filter>';
    slot.appendChild(filter);

    addEventListener('scroll', schedule, { passive: true });
    addEventListener('resize', schedule);
    addEventListener('storage', function (event) { if (event.key === key) { current = read(); paint(true); } });
    new MutationObserver(function () { paint(true); }).observe(header, { childList: true });
    paint(true);
  }

  function settings(parent) {
    var card = document.createElement('section');
    card.className = 'settings-card dock-settings';
    parent.appendChild(card);
    function heading(value) {
      var title = document.createElement('h3');
      title.textContent = value;
      card.appendChild(title);
    }
    function choice(label, checked, change, container = card) {
      var row = document.createElement('label');
      var input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = checked;
      input.onchange = function () { change(input.checked); save(); };
      row.append(input, document.createTextNode(label));
      container.appendChild(row);
      return input;
    }
    heading('Toolbar behavior');
    choice('Keep the full toolbar while scrolling', current.full, function (value) { current.full = value; });
    choice('Reveal a control label on hover', current.labels, function (value) { current.labels = value; });
    choice('Glass refraction', current.refraction, function (value) { current.refraction = value; });
    heading('Controls in the compact dock');
    var group = document.createElement('div');
    group.className = 'dock-choices';
    card.appendChild(group);
    for (var id of Object.keys(items)) {
      (function (id) {
        choice(items[id], current.items.includes(id), function (value) {
          current.items = current.items.filter(function (part) { return part !== id; });
          if (value) current.items.push(id);
        }, group);
      })(id);
    }
    var reset = document.createElement('button');
    reset.type = 'button';
    reset.className = 'settings-small-button';
    reset.textContent = 'Restore defaults';
    reset.onclick = function () {
      try { localStorage.removeItem(key); } catch (_) {}
      current = { full: false, labels: true, refraction: true, items: defaults.slice() };
      save();
      card.remove();
      settings(parent);
      parent.querySelector('input')?.focus();
    };
    card.appendChild(reset);
  }

  window.StreamDock = { mount: mount, settings: settings };
})();
