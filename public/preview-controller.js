(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.StreamPreviewController = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  function create(options) {
    var running = new Set(), inView = new Set(), focused = new Set();
    var hovered = null, frame = null, retryTimer = null;
    var raf = options.raf || requestAnimationFrame;
    var caf = options.caf || cancelAnimationFrame;

    function notify() { options.onChange?.(running.size); }

    function release(tile) {
      if (!running.delete(tile)) return;
      var video = tile._video;
      if (video) {
        tile._video = null;
        video.pause();
        video.removeAttribute('src');
        video.load();
        video.remove();
        video._previewMemoryLease?.release();
      }
      tile._previewProgress?.remove();
      tile._previewProgress = null;
      tile.querySelector('.tile-live')?.classList.remove('on');
      notify();
    }

    function usable(tile) {
      return tile?.isConnected && (tile._previewRetryAfter || 0) <= Date.now() &&
        (tile._previewFailures || 0) < 3 &&
        tile._item?.type === 'video' && options.source(tile._item);
    }

    function start(tile) {
      var video = options.attach(tile, tile._item, options.source(tile._item));
      running.add(tile);
      notify();
      video.play().catch(function () {
        if (!video._previewRestarting) fail(tile, video);
      });
    }

    function fail(tile, video) {
      if (tile._video !== video) return;
      tile._previewFailures = (tile._previewFailures || 0) + 1;
      tile._previewRetryAfter = Date.now() + 2500 * tile._previewFailures;
      release(tile);
      schedule();
    }

    function armRetry() {
      clearTimeout(retryTimer);
      retryTimer = null;
      if (options.blocked() || !options.enabled()) return;
      var now = Date.now(), next = Infinity;
      for (var tile of inView) {
        if (tile._previewRetryAfter > now && tile._previewFailures < 3) next = Math.min(next, tile._previewRetryAfter);
      }
      if (Number.isFinite(next)) retryTimer = setTimeout(refill, next - now + 1);
    }

    function refill() {
      var wanted = new Set();
      if (!options.blocked() && options.enabled()) {
        var limit = Math.max(1, Math.min(64, Math.trunc(options.limit()) || 1));
        function admit(tile) {
          if (wanted.size < limit && inView.has(tile) && usable(tile)) wanted.add(tile);
        }
        admit(hovered);
        Array.from(focused).reverse().forEach(admit);
        // A small scroll should not restart previews that are still on screen.
        running.forEach(admit);
        if (wanted.size < limit) {
          Array.from(inView).filter(function (tile) { return !wanted.has(tile) && usable(tile); })
            .map(function (tile) { return [tile, options.centerDistance(tile)]; })
            .sort(function (a, b) { return a[1] - b[1]; })
            .forEach(function (entry) { admit(entry[0]); });
        }
      }
      for (var tile of running) if (!wanted.has(tile)) release(tile);
      for (var tile of wanted) if (!running.has(tile)) start(tile);
      armRetry();
    }

    function schedule() {
      if (frame === null) frame = raf(function () {
        frame = null;
        refill();
      });
    }

    function stop() {
      if (frame !== null) caf(frame);
      frame = null;
      clearTimeout(retryTimer);
      retryTimer = null;
      Array.from(running).forEach(release);
    }

    return {
      running: running,
      inView: inView,
      priority: function (tile) { return tile === hovered || focused.has(tile); },
      setHovered: function (tile, value) {
        if (value) hovered = tile;
        else if (hovered === tile) hovered = null;
        refill();
      },
      setFocused: function (tile, value) {
        if (value) focused.add(tile);
        else focused.delete(tile);
        refill();
      },
      setVisible: function (tile, value) {
        if (value) inView.add(tile);
        else {
          inView.delete(tile);
          tile._previewFailures = 0;
          tile._previewRetryAfter = 0;
          if (hovered === tile) hovered = null;
          release(tile);
        }
        schedule();
      },
      forget: function (tile) {
        if (hovered === tile) hovered = null;
        focused.delete(tile);
        inView.delete(tile);
        release(tile);
        schedule();
      },
      refill: refill,
      fail: fail,
      schedule: schedule,
      resume: refill,
      suspend: stop,
      clear: function () {
        hovered = null;
        focused.clear();
        inView.clear();
        stop();
      },
      stats: function () {
        var ready = Array.from(inView).filter(usable).length;
        return { enabled: options.enabled(), blocked: options.blocked(), running: running.size,
          visible: inView.size, sourcesReady: ready, waitingForSource: inView.size - ready,
          retained: running.size, warm: 0 };
      }
    };
  }
  return { create: create };
});
