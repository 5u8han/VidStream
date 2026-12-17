(function () {
  'use strict';
  var OVERSCAN = 1050;
  var MAX_PAGES = 12;

  function create(root, { render, discard, estimate }) {
    var pages = [], mounted = new Set(), frame = 0;
    var pinned = null;
    var observer = new ResizeObserver(measure);

    function position(from) {
      var top = from ? pages[from - 1].bottom : 0;
      for (var i = from; i < pages.length; i++) {
        var page = pages[i];
        page.top = top;
        page.bottom = top += page.height;
      }
      for (var page of mounted) page.element.style.top = page.top + 'px';
      root.style.setProperty('--gallery-height', top + 'px');
    }

    function measure(entries) {
      var from = pages.length, above = 0, viewportTop = -root.getBoundingClientRect().top;
      for (var entry of entries) {
        var page = entry.target._galleryPage;
        if (page.element !== entry.target) continue;
        var height = Math.max(1, entry.target.offsetHeight);
        if (height === page.height) continue;
        if (page.bottom <= viewportTop) above += height - page.height;
        page.height = height;
        from = Math.min(from, page.index);
      }
      if (from === pages.length) return;
      position(from);
      if (above) window.scrollBy({ top: above, behavior: 'instant' });
      schedule();
    }

    function attach(page) {
      if (page.element) return;
      var element = render(page.items, page.cursor, page.previous);
      element._galleryPage = page;
      element.style.top = page.top + 'px';
      var next = Array.from(mounted).filter(other => other.index > page.index).sort((a, b) => a.index - b.index)[0];
      root.insertBefore(element, next?.element || root.querySelector(':scope > .sentinel'));
      page.element = element;
      mounted.add(page);
      observer.observe(element);
    }

    function release(page) {
      if (!page.element) return;
      observer.unobserve(page.element);
      discard(page.element);
      page.element.remove();
      page.element = null;
      mounted.delete(page);
    }

    function firstAt(y) {
      var low = 0, high = pages.length;
      while (low < high) {
        var mid = Math.floor((low + high) / 2);
        if (pages[mid].bottom <= y) low = mid + 1;
        else high = mid;
      }
      return low;
    }

    function sync() {
      var top = -root.getBoundingClientRect().top;
      var begin = firstAt(top - OVERSCAN);
      var end = firstAt(top + innerHeight + OVERSCAN) + 1;
      if (end - begin > MAX_PAGES) {
        begin = Math.max(begin, firstAt(top) - 2);
        end = begin + MAX_PAGES;
      }
      var wanted = new Set(pages.slice(begin, end));
      if (pinned) wanted.add(pinned);
      for (var page of mounted) {
        if (!wanted.has(page) && !page.element.contains(document.activeElement)) release(page);
      }
      for (var page of wanted) attach(page);
    }

    function schedule() {
      if (!frame) frame = requestAnimationFrame(function () { frame = 0; sync(); });
    }

    function pageFor(id) {
      return pages.find(page => page.items.some(item => item.id === id));
    }

    function findTile(page, id) {
      return page?.element?.querySelector('[data-item-id="' + CSS.escape(id) + '"]') || null;
    }

    addEventListener('scroll', schedule, { passive: true });
    root.addEventListener('focusout', schedule);

    return {
      updateItem: function (id, changes) {
        var item = pageFor(id)?.items.find(function (entry) { return entry.id === id; });
        if (item) Object.assign(item, changes);
      },
      removeItem: function (id) {
        var page = pageFor(id);
        if (!page) return;
        var tile = findTile(page, id);
        if (tile) {
          discard(tile);
          var group = tile.closest('.gallery-folder-group');
          tile.remove();
          if (group && !group.querySelector('.tile')) group.remove();
        }
        page.items = page.items.filter(function (item) { return item.id !== id; });
        var next = pages[page.index + 1];
        if (next) next.previous = page.items.at(-1) || page.previous;
        page.height = Math.max(1, page.element?.offsetHeight || estimate(page.items, page.previous));
        position(page.index);
        schedule();
      },
      empty: function () { return !pages.some(function (page) { return page.items.length; }); },
      append: function (items, cursor) {
        var previous = pages.at(-1);
        var before = previous?.items.at(-1);
        var page = { items, cursor, previous: before, index: pages.length, height: estimate(items, before) };
        pages.push(page);
        position(page.index);
        sync();
      },
      showItem: function (id) {
        pinned = pageFor(id) || null;
        if (pinned) attach(pinned);
        return findTile(pinned, id);
      },
      unpin: function () { pinned = null; schedule(); },
      resize: function (place) {
        if (!pages.length) return;
        var y = -root.getBoundingClientRect().top;
        var exactPage = place?.itemId && pageFor(place.itemId);
        var anchor = exactPage || pages[firstAt(y)];
        var before = anchor?.top;
        if (exactPage) attach(exactPage);
        for (var page of pages) page.height = page.element ? page.element.offsetHeight : estimate(page.items, page.previous);
        position(0);
        var tile = findTile(exactPage, place?.itemId);
        var shift = tile ? tile.getBoundingClientRect().top - place.offset : anchor ? anchor.top - before : 0;
        if (shift) window.scrollBy({ top: shift, behavior: 'instant' });
        sync();
      },
      clear: function () {
        for (var page of mounted) release(page);
        pages = [];
        pinned = null;
        root.style.removeProperty('--gallery-height');
      },
      stats: function () { return { mountedPages: mounted.size, loadedPages: pages.length }; }
    };
  }

  window.StreamGalleryWindow = { create };
})();
