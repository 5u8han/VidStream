(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root && root.document) root.StreamEntrance = api.install(root);
})(typeof window === 'undefined' ? null : window, function () {
  'use strict';

  function createState(storage) {
    var memory = Object.create(null), unavailable = !storage;
    var prefix = 'stream-entrance-v1:';
    function read(name) {
      if (!unavailable) {
        try { memory[name] = storage.getItem(prefix + name); return memory[name]; }
        catch (_) { unavailable = true; }
      }
      return memory[name] || null;
    }
    function write(name, value) {
      memory[name] = value;
      if (!unavailable) {
        try {
          if (value === null) storage.removeItem(prefix + name);
          else storage.setItem(prefix + name, value);
        } catch (_) { unavailable = true; }
      }
    }
    return {
      needsWelcome: function () { return read('welcome') !== '1'; },
      welcomeSeen: function () { write('welcome', '1'); },
      needsGallery: function () { return read('gallery') !== '1'; },
      gallerySeen: function () { write('gallery', '1'); },
      signedIn: function () { write('welcome', null); write('gallery', null); },
    };
  }

  function install(win) {
    var doc = win.document, storage = null;
    try { storage = win.localStorage; } catch (_) { }
    var state = createState(storage);
    var reduced = win.matchMedia('(prefers-reduced-motion: reduce)');
    var running = new Map();
    function saved(key) {
      try { return storage && storage.getItem(key); } catch (_) { return null; }
    }
    function motionAllowed() {
      return !reduced.matches && saved('stream-data-saver') !== '1' &&
        (doc.documentElement.dataset.effects || saved('stream-effects') || 'full') === 'full';
    }
    function finish(node) {
      var entry = running.get(node);
      if (!entry) return;
      win.clearTimeout(entry.timer);
      node.removeEventListener('animationend', entry.end);
      node.removeEventListener('animationcancel', entry.end);
      node.classList.remove(entry.name);
      node.style.removeProperty('--entrance-delay');
      running.delete(node);
    }
    function reveal(node, name, delay) {
      if (!node || !motionAllowed()) return;
      finish(node);
      var entry = { name: name };
      entry.end = function (event) { if (event.target === node) finish(node); };
      node.addEventListener('animationend', entry.end);
      node.addEventListener('animationcancel', entry.end);
      node.style.setProperty('--entrance-delay', (delay || 0) + 'ms');
      running.set(node, entry);
      node.classList.add(name);
      entry.timer = win.setTimeout(function () { finish(node); }, 850);
    }
    function cancel() { Array.from(running.keys()).forEach(finish); }
    reduced.addEventListener('change', function () { if (reduced.matches) cancel(); });
    win.addEventListener('pagehide', cancel);

    function text(tag, value, className) {
      var node = doc.createElement(tag);
      if (value) node.textContent = value;
      if (className) node.className = className;
      return node;
    }
    function ribbon(side) {
      var svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 1440 550');
      svg.setAttribute('preserveAspectRatio', 'none');
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('class', 'entry-ribbon entry-' + side);
      var gradient = 'ribbon-' + side;
      var paths = '';
      for (var i = 0; i < 38; i++) {
        var t = i / 37;
        var d = 'M-20 ' + (105 + t * 320) + ' C430 ' + (580 - t * 630) +
          ' 790 ' + (-260 + t * 820) + ' 1460 ' + (215 - t * 220);
        paths += '<path d="' + d + '" opacity="' + (.12 + .68 * (1 - t) ** 4) + '"/>';
      }
      svg.innerHTML = '<defs><linearGradient id="' + gradient + '">' +
        '<stop stop-color="var(--entry-a)" stop-opacity=".1"/>' +
        '<stop offset=".32" stop-color="var(--entry-a)"/>' +
        '<stop offset=".62" stop-color="var(--entry-b)"/>' +
        '<stop offset="1" stop-color="var(--entry-a)" stop-opacity=".2"/>' +
        '</linearGradient></defs><g fill="none" stroke="url(#' + gradient + ')" stroke-width="1.2">' + paths + '</g>';
      return svg;
    }
    function scene(name) {
      var page = text('main', '', 'entry-scene ' + name);
      var now = Date.now();
      // Carry the wave phase across the authenticated document reload.
      page.style.setProperty('--north-phase', -(now % 34000) + 'ms');
      page.style.setProperty('--south-phase', -(now % 42000) + 'ms');
      page.append(ribbon('north'), ribbon('south'));
      return page;
    }
    function arrowIcon() {
      var arrow = text('span', '', 'entry-arrow');
      arrow.setAttribute('aria-hidden', 'true');
      arrow.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h16m-7-7 7 7-7 7"/></svg>';
      return arrow;
    }
    function enterLibrary(parent) {
      var page = scene('library-entry');
      var button = text('button', '', 'library-enter');
      button.type = 'button';
      button.append(text('span', 'Enter Library', 'entry-label'), arrowIcon());
      page.append(button);
      parent.append(page);
      return new Promise(function (resolve) {
        function enter() {
          doc.removeEventListener('keydown', keyboard);
          page.remove();
          resolve();
        }
        function keyboard(event) {
          if (event.key !== 'Enter' || event.isComposing || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
          event.preventDefault();
          enter();
        }
        doc.addEventListener('keydown', keyboard);
        button.addEventListener('click', enter, { once: true });
      });
    }
    return {
      state: state,
      scene: scene,
      arrowIcon: arrowIcon,
      enterLibrary: enterLibrary,
      cancel: cancel,
      shell: function (header) {
        if (state.needsWelcome()) {
          state.welcomeSeen();
          reveal(header, 'entrance-shell');
        }
      },
      authenticated: function (card) {
        state.signedIn();
        if (!motionAllowed() || doc.hidden || !card.animate) return;
        var animation = card.animate([
          { opacity: 1, transform: 'translateY(0) scale(1)' },
          { opacity: 0, transform: 'translateY(-12px) scale(1.025)' }
        ], { duration: 240, fill: 'forwards', easing: 'cubic-bezier(.4,0,.35,1)' });
        return Promise.race([animation.finished.catch(function () {}), new Promise(function (resolve) {
          win.setTimeout(resolve, 300);
        })]);
      },
      gallery: function (grid, skipAnimation) {
        if (!state.needsGallery() || !grid.querySelector('.tile')) return;
        state.gallerySeen();
        if (skipAnimation || !motionAllowed()) return;
        var visible = Array.from(grid.querySelectorAll('.tile')).slice(0, 36).filter(function (tile) {
          var rect = tile.getBoundingClientRect();
          return rect.bottom > 0 && rect.top < win.innerHeight;
        }).slice(0, 18);
        visible.forEach(function (tile, index) { reveal(tile, 'entrance-tile', Math.min(index * 20, 240)); });
      },
      loading: function (status) {
        status.replaceChildren();
        var first = state.needsGallery();
        status.classList.toggle('entrance-loading', first);
        if (first) {
          var mark = text('span', null, 'entrance-loading-mark');
          mark.setAttribute('aria-hidden', 'true');
          if (!motionAllowed()) mark.style.animation = 'none';
          status.append(mark, text('span', 'Opening your library…', 'entrance-loading-copy'));
        } else status.textContent = 'Loading…';
      },
      loaded: function (status) { status.classList.remove('entrance-loading'); status.replaceChildren(); },
    };
  }
  return { createState: createState, install: install };
});
