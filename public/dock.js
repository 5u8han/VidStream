(function () {
  'use strict';
  var key = 'stream-toolbar';
  var items = {
    folders: 'Folders', node: 'Node', search: 'Search', previews: 'Play / pause previews',
    volume: 'Volume', media: 'Photo, video and favorite filters', options: 'Options',
    dashboard: 'Dashboard', settings: 'Settings'
  };
  var defaults = ['folders', 'media', 'search', 'previews', 'volume', 'settings'];
  var header, slot, compact = false, frame = 0, updateOverflow;
  var current = read();

  function read() {
    var saved;
    try { saved = JSON.parse(localStorage.getItem(key) || 'null'); } catch (_) {}
    var visible = Array.isArray(saved?.items) ? saved.items.filter(function (id) { return Object.hasOwn(items, id); }) : defaults.slice();
    if (saved && !saved.version && !visible.includes('media')) visible.push('media');
    return {
      version: 1,
      full: saved?.full === true,
      labels: saved?.labels !== false,
      items: visible
    };
  }

  function save() {
    try { localStorage.setItem(key, JSON.stringify(current)); } catch (_) {}
    paint(true);
  }

  function paint(force = false) {
    if (!header) return;
    if (header.querySelector('.morph-slot.morph-attached, .dock-overflow-trigger[aria-expanded="true"], [aria-controls="stream-dashboard"][aria-expanded="true"]')) return;
    var next = !current.full && (compact ? scrollY > 16 : scrollY > 64);
    if (next === compact && !force) return;
    if (next && !compact) slot.style.setProperty('--toolbar-space', slot.offsetHeight + 'px');
    header.classList.toggle('dock-compact', next);
    header.classList.toggle('dock-labels', current.labels);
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
    updateOverflow?.();
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(function () { frame = 0; paint(); });
  }

  function mountOverflow(controls) {
    var parts = Array.from(controls.children);
    var track = document.createElement('div');
    track.className = 'dock-control-track';
    track.append(...parts);
    var more = document.createElement('div');
    more.className = 'dock-overflow';
    more.hidden = true;
    var trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'dock-overflow-trigger icon-btn';
    trigger.setAttribute('aria-label', 'More toolbar controls');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', 'dock-overflow-list');
    trigger.title = 'More toolbar controls';
    trigger.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>';
    var list = document.createElement('div');
    list.id = 'dock-overflow-list';
    list.className = 'dock-overflow-list';
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', 'More toolbar controls');
    list.hidden = true;
    list.inert = true;
    more.append(trigger, list);
    controls.append(track, more);

    function positionOverflow() {
      var bounds = trigger.getBoundingClientRect();
      var viewport = window.StreamMorph.viewportBounds();
      var width = Math.min(300, viewport.right - viewport.left);
      var right = Math.min(viewport.right, Math.max(viewport.left + width, bounds.right));
      list.style.setProperty('--dock-overflow-width', width + 'px');
      list.style.setProperty('--dock-overflow-right', (bounds.right - right) + 'px');
      list.style.setProperty('--dock-overflow-space', Math.max(44, viewport.bottom - bounds.bottom) + 'px');
    }

    function open(value, focus) {
      var wasOpen = !list.hidden;
      if (value) {
        list.style.setProperty('--dock-more-span', trigger.offsetWidth + 'px');
        positionOverflow();
        window.visualViewport?.addEventListener('resize', positionOverflow);
      } else if (wasOpen) window.visualViewport?.removeEventListener('resize', positionOverflow);
      list.hidden = !value;
      list.inert = !value;
      trigger.setAttribute('aria-expanded', String(value));
      if (wasOpen && !value) requestAnimationFrame(function () { paint(true); });
      if (!focus) return;
      var destination = value ? list.querySelector('button:not(:disabled), summary') : trigger;
      destination?.focus({ preventScroll: true });
    }
    trigger.onclick = function () { open(list.hidden, list.hidden); };
    more.addEventListener('keydown', function (event) {
      if (!list.hidden && event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]')) {
        event.preventDefault(); open(false, true);
      }
    });
    document.addEventListener('pointerdown', function (event) {
      if (!list.hidden && !more.contains(event.target) && !document.querySelector('dialog[open], .dashboard-scrim.open')) open(false, false);
    });

    function arrange(parent, ordered) {
      var next = parent.firstElementChild;
      for (var child of ordered) {
        if (child === next) next = next.nextElementSibling;
        else parent.insertBefore(child, next);
      }
    }

    var measureFrame = 0;
    function measure() {
      if (header.querySelector('.morph-slot.morph-attached, [aria-controls="stream-dashboard"][aria-expanded="true"]') || trigger.getAttribute('aria-expanded') === 'true') return;
      var focused = document.activeElement;
      if (more.hidden) more.classList.add('dock-overflow-measuring');
      list.classList.add('dock-overflow-measuring');
      var widths = parts.map(function (part) { return part.getBoundingClientRect().width; });
      var buttonWidth = trigger.getBoundingClientRect().width;
      more.classList.remove('dock-overflow-measuring');
      list.classList.remove('dock-overflow-measuring');
      var gap = parseFloat(getComputedStyle(controls).columnGap) || 0;
      var available = controls.clientWidth;
      if (compact) {
        var chrome = Array.from(header.children).filter(function (part) {
          return part !== controls && !part.classList.contains('dock-tooltip') && part.offsetWidth;
        });
        var headerStyle = getComputedStyle(header);
        var slotStyle = getComputedStyle(slot);
        var outerSpacing = parseFloat(slotStyle.paddingLeft) + parseFloat(slotStyle.paddingRight) || 12;
        available = slot.clientWidth - outerSpacing - chrome.reduce(function (total, part) { return total + part.offsetWidth; }, 0) -
          chrome.length * parseFloat(headerStyle.columnGap) - parseFloat(headerStyle.paddingLeft) - parseFloat(headerStyle.paddingRight) - 2;
      }
      var visibleWidths = widths.filter(function (width) { return width > 0; });
      var fullWidth = visibleWidths.reduce(function (sum, width) { return sum + width; }, 0) + Math.max(0, visibleWidths.length - 1) * gap;
      var split = parts.length;
      if (fullWidth > available + 0.5) {
        var used = buttonWidth;
        split = widths.findIndex(function (width) {
          if (!width) return false;
          used += width + gap;
          return used > available + 0.5;
        });
        if (split < 0) split = parts.length;
      }
      var hasOverflow = split < parts.length;
      var focusInOverflow = more.contains(focused);
      arrange(track, parts.slice(0, split));
      arrange(list, parts.slice(split));
      more.hidden = !hasOverflow;
      if (!hasOverflow) open(false, false);
      if (focused !== document.activeElement || (focusInOverflow && !hasOverflow)) {
        var stillVisible = track.contains(focused) || (!list.hidden && list.contains(focused));
        var next = stillVisible ? focused : hasOverflow ? trigger : track.querySelector('button, summary');
        next?.focus({ preventScroll: true });
      }
    }

    function scheduleMeasure() {
      if (!measureFrame) measureFrame = requestAnimationFrame(function () { measureFrame = 0; measure(); });
    }
    var resize = new ResizeObserver(scheduleMeasure);
    resize.observe(slot);
    resize.observe(controls);
    resize.observe(track);
    for (var child of header.children) if (child !== controls) resize.observe(child);
    return scheduleMeasure;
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
    restore.hidden = true;
    restore.className = 'dock-restore icon-btn';
    restore.setAttribute('aria-label', 'Toolbar settings');
    restore.innerHTML = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" stroke-width="2" stroke-linecap="round"/></svg>';
    restore.onclick = function () { openSettings(restore); };
    header.appendChild(restore);
    updateOverflow = mountOverflow(header.querySelector('.header-controls'));

    var tooltip = document.createElement('span');
    tooltip.className = 'dock-tooltip';
    tooltip.setAttribute('aria-hidden', 'true');
    header.appendChild(tooltip);
    function clearTooltip() { tooltip.removeAttribute('data-visible'); }
    function revealTooltip(event) {
      if (!compact || !current.labels || event.pointerType === 'touch') return;
      var anchor = event.target.closest('button[aria-label]');
      if (!anchor || anchor.contains(event.relatedTarget) ||
          anchor.closest('.morph-pane, .dock-overflow-list') ||
          header.querySelector('.morph-slot.morph-attached')) return;
      tooltip.textContent = anchor.title || anchor.getAttribute('aria-label');
      var bounds = anchor.getBoundingClientRect();
      var half = tooltip.offsetWidth / 2;
      var center = Math.min(innerWidth - half - 8, Math.max(half + 8, bounds.left + bounds.width / 2));
      tooltip.style.setProperty('--dock-tooltip-left', center - header.getBoundingClientRect().left + 'px');
      tooltip.setAttribute('data-visible', '');
    }
    header.addEventListener('pointerover', revealTooltip);
    header.addEventListener('pointerout', function (event) {
      if (!event.target.closest('button')?.contains(event.relatedTarget)) clearTooltip();
    });
    header.addEventListener('focusin', revealTooltip);
    header.addEventListener('pointerleave', clearTooltip);
    header.addEventListener('focusout', clearTooltip);
    header.addEventListener('click', clearTooltip);
    addEventListener('scroll', schedule, { passive: true });
    addEventListener('resize', schedule);
    addEventListener('stream:morph-change', function () { clearTooltip(); paint(true); });
    addEventListener('stream:dock-layout', clearTooltip);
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
      current = { version: 1, full: false, labels: true, items: defaults.slice() };
      save();
      card.remove();
      settings(parent);
      parent.querySelector('input')?.focus();
    };
    card.appendChild(reset);
  }

  window.StreamDock = { mount: mount, settings: settings };
})();
