(function () {
  'use strict';

  function createElement(tag, className) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    return node;
  }

  function thumbnail(item) {
    return item.urls.thumbSrcset?.match(/^\S+/)?.[0] || item.urls.thumb;
  }

  function mount(stage, frame, footer, activate, changeCount, previewSource = function (url) { return url; }) {
    var left = createElement('div', 'carousel-side-rail carousel-side-rail-before');
    var right = createElement('div', 'carousel-side-rail');
    var bar = createElement('div', 'carousel-filmstrip');
    var strip = createElement('div', 'carousel-track');
    var count = createElement('select', 'carousel-count');
    var toggleLabel = 'Items in carousel';
    count.title = toggleLabel;
    count.setAttribute('aria-label', toggleLabel);
    [1, 3, 5].forEach(function (value) { count.add(new Option(String(value) + ' up', String(value))); });
    count.onchange = function () { changeCount(Number(count.value)); };
    strip.setAttribute('role', 'group');
    strip.setAttribute('aria-label', 'Carousel filmstrip');
    bar.append(count, strip);
    stage.insertBefore(left, frame);
    frame.after(right);
    footer.insertBefore(bar, footer.lastElementChild);

    var card = stage.closest('.lightbox-card');
    var cards = new Map();
    var frames = new Map();
    var entries = [];
    var centerId = null;

    function manageSidePlayback() {
      var fullscreen = document.fullscreenElement;
      var active = !document.hidden && (!fullscreen || fullscreen.contains(stage));
      cards.forEach(function (button) {
        var video = button.querySelector('video');
        if (!video) return;
        if (!active || !button.offsetWidth) video.pause();
        else if (video.paused) video.play().catch(function () {});
      });
    }
    document.addEventListener('visibilitychange', manageSidePlayback);
    document.addEventListener('fullscreenchange', manageSidePlayback);
    var railResizer = new ResizeObserver(manageSidePlayback);
    railResizer.observe(left);
    railResizer.observe(right);

    function sideButton(item, streaming) {
      var button = createElement('button', 'carousel-side');
      button.type = 'button';
      button.title = item.filename;
      button.setAttribute('aria-label', 'Open ' + item.filename);
      button.style.setProperty('--cue-color', item.color || '#415775');
      function sideImage() {
        var image = thumb(item);
        if (item.urls.thumbSrcset) {
          image.sizes = 'auto, 50vw';
          image.srcset = item.urls.thumbSrcset;
        }
        return image;
      }
      var poster = thumbnail(item);
      if (streaming && item.type === 'video' && item.urls.preview && item.availability === 'available') {
        var video = createElement('video');
        video.muted = true;
        video.defaultMuted = true;
        video.playsInline = true;
        video.loop = true;
        video.preload = 'none';
        video.poster = poster;
        video.addEventListener('error', function () {
          if (!video.isConnected) return;
          video.replaceWith(sideImage());
          releaseVideo(video);
        }, { once: true });
        video.src = previewSource(item.urls.preview);
        button.appendChild(video);
      } else button.appendChild(sideImage());
      button.onclick = function (event) {
        if (event.detail > 0) window.StreamActivity.record(item, 'click');
        activate(item, false);
      };
      return button;
    }

    function releaseVideo(video) {
      if (!video) return;
      video.pause();
      video.removeAttribute('src');
      video.load();
    }

    function release(button) {
      releaseVideo(button.querySelector('video'));
    }

    function thumb(item) {
      var image = createElement('img');
      image.alt = '';
      image.decoding = 'async';
      image.loading = 'lazy';
      image.addEventListener('error', function () { image.remove(); }, { once: true });
      image.src = thumbnail(item);
      return image;
    }

    function filmstripButton(item) {
      var button = createElement('button', 'carousel-frame');
      button.type = 'button';
      button.title = item.filename;
      button.setAttribute('aria-label', item.filename);
      button.style.setProperty('--cue-color', item.color || '#415775');
      button.appendChild(thumb(item));
      if (item.type === 'video') {
        var mark = createElement('span', 'carousel-video-mark');
        mark.setAttribute('aria-hidden', 'true');
        button.appendChild(mark);
      }
      button.onclick = function (event) {
        if (item.id === centerId) return;
        if (event.detail > 0) window.StreamActivity.record(item, 'click');
        activate(item, true);
      };
      return button;
    }

    function centerFrame() {
      var frame = frames.get(centerId);
      if (!frame || bar.hidden) return;
      var bounds = frame.getBoundingClientRect();
      var track = strip.getBoundingClientRect();
      strip.scrollLeft += bounds.left + bounds.width / 2 - (track.left + track.width / 2);
    }

    function renderStrip(focusStrip) {
      var ids = new Set(entries.map(function (entry) { return entry.item.id; }));
      frames.forEach(function (button, id) {
        if (ids.has(id)) return;
        button.remove();
        frames.delete(id);
      });
      entries.forEach(function (entry, index) {
        var item = entry.item;
        var button = frames.get(item.id);
        if (!button) {
          button = filmstripButton(item);
          frames.set(item.id, button);
        }
        if (strip.children[index] !== button) strip.insertBefore(button, strip.children[index] || null);
        var selected = item.id === centerId;
        button.tabIndex = selected ? 0 : -1;
        if (selected) button.setAttribute('aria-current', 'true');
        else button.removeAttribute('aria-current');
      });
      centerFrame();
      if (focusStrip) frames.get(centerId)?.focus({ preventScroll: true });
    }

    function railItems(rail, wanted, streaming) {
      wanted.forEach(function (entry, index) {
        var item = entry.item;
        var button = cards.get(item.id);
        if (!button) {
          button = sideButton(item, streaming);
          cards.set(item.id, button);
        }
        if (rail.children[index] !== button) rail.insertBefore(button, rail.children[index] || null);
      });
    }

    strip.addEventListener('keydown', function (event) {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      var index = entries.findIndex(function (entry) { return entry.item.id === centerId; });
      var entry = entries[index + (event.key === 'ArrowLeft' ? -1 : 1)];
      event.preventDefault();
      event.stopPropagation();
      if (entry) activate(entry.item, true);
    });

    var resizer = new ResizeObserver(centerFrame);
    resizer.observe(strip);

    function render(item, index, slots, nearby, streaming, focusStrip) {
      var oldCenter = centerId;
      var stripWasFocused = strip.contains(document.activeElement);
      centerId = item.id;
      card.classList.add('lightbox-carousel');
      card.dataset.carouselCount = String(slots);
      bar.hidden = false;
      count.value = String(slots);

      if (nearby) entries = nearby.concat({ index: index, item: item });
      else {
        var cached = entries.find(function (entry) { return entry.item.id === centerId; });
        if (!cached) entries = [{ index: index, item: item }];
        else cached.item = item;
      }
      entries.sort(function (a, b) { return a.index - b.index; });
      var center = entries.findIndex(function (entry) { return entry.item.id === centerId; });
      var perSide = (slots - 1) / 2;
      var before = entries.slice(Math.max(0, center - perSide), center);
      var after = entries.slice(center + 1, center + perSide + 1);
      var onStage = new Set(before.concat(after).map(function (entry) { return entry.item.id; }));
      cards.forEach(function (button, id) {
        if (onStage.has(id)) return;
        release(button);
        button.remove();
        cards.delete(id);
      });
      railItems(left, before, streaming);
      railItems(right, after, streaming);
      left.hidden = right.hidden = perSide === 0;
      manageSidePlayback();
      renderStrip(focusStrip || (stripWasFocused && oldCenter === centerId && document.activeElement === document.body));
    }

    function hide() {
      left.hidden = right.hidden = bar.hidden = true;
      if (!centerId) return;
      centerId = null;
      entries = [];
      card.classList.remove('lightbox-carousel');
      delete card.dataset.carouselCount;
      cards.forEach(release);
      cards.clear();
      frames.clear();
      left.replaceChildren();
      right.replaceChildren();
      strip.replaceChildren();
    }
    hide();
    function adjacent(direction) {
      var center = entries.findIndex(function (entry) { return entry.item.id === centerId; });
      if (center < 0) return null;
      return entries[center + direction]?.item || null;
    }
    return { render: render, hide: hide, adjacent: adjacent };
  }

  window.StreamCarousel = { mount: mount };
})();
