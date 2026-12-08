(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.StreamPreviewController = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  function create(options) {
    var running = new Set(), inView = new Set(), focused = new Set();
    var warm = new Map(), hovered = null, frame = null, retryTimer = null, warmTimer = null;
    var raf = options.raf || requestAnimationFrame;
    var caf = options.caf || cancelAnimationFrame;
    var warmMillis = 8000, startupMillis = options.startupMillis || 4500;

    function notify() { options.onChange?.(running.size); }
    function limit() { return Math.max(1, Math.min(64, Math.trunc(options.limit()) || 1)); }
    function warmLimit() { return Math.max(0, Math.min(4, Math.floor(limit() / 2), 64 - limit())); }

    function dispose(video) {
      video.removeAttribute('src');
      video.load();
      video._previewMemoryLease?.release();
    }

    function discardWarm(tile) {
      var entry = warm.get(tile);
      if (entry) {
        warm.delete(tile);
        dispose(entry.video);
      }
    }

    function pruneWarm() {
      clearTimeout(warmTimer);
      warmTimer = null;
      var now = Date.now(), maximum = warmLimit();
      for (var [tile, entry] of warm) {
        if (entry.until <= now || warm.size > maximum) discardWarm(tile);
      }
      var first = warm.values().next().value;
      if (first) warmTimer = setTimeout(pruneWarm, Math.max(1, first.until - now));
    }

    function release(tile, retain) {
      if (!running.delete(tile)) return;
      var video = tile._video;
      if (video) {
        tile._video = null;
        clearTimeout(video._previewStartup);
        video._previewStartup = null;
        video.pause();
        video.remove();
        if (retain && warmLimit() && tile.isConnected && video.readyState >= 2 && !video.error && options.retain?.(video)) {
          warm.set(tile, { video: video, progress: tile._previewProgress, until: Date.now() + warmMillis });
          pruneWarm();
        } else dispose(video);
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
      var source = options.source(tile._item), entry = warm.get(tile), video;
      if (entry && entry.until > Date.now() && entry.video._previewChosenSource === source && !entry.video.error) {
        warm.delete(tile);
        tile._video = video = entry.video;
        tile._previewProgress = entry.progress;
        tile.append(video, entry.progress);
      } else {
        discardWarm(tile);
        video = options.attach(tile, tile._item, source);
        video._previewChosenSource = source;
        video.addEventListener('playing', function () {
          clearTimeout(video._previewStartup);
          video._previewStartup = null;
        });
        video.addEventListener('waiting', function () { watch(tile, video); });
      }
      running.add(tile);
      notify();
      watch(tile, video);
      video.play().catch(function () {
        if (!video._previewRestarting) fail(tile, video);
      });
    }

    function watch(tile, video) {
      if (tile._video !== video || video._previewStartup) return;
      video._previewStartup = setTimeout(function () { fail(tile, video); }, startupMillis);
    }

    function fail(tile, video) {
      if (tile._video !== video) return;
      tile._previewFailures = (tile._previewFailures || 0) + 1;
      tile._previewRetryAfter = Date.now() + 2500 * tile._previewFailures;
      release(tile);
      options.onFailure?.(tile, video);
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
      var enabled = !options.blocked() && options.enabled();
      if (enabled) {
        var maximum = limit();
        function admit(tile) {
          if (wanted.size < maximum && inView.has(tile) && usable(tile)) wanted.add(tile);
        }
        admit(hovered);
        Array.from(focused).reverse().forEach(admit);
        // A small scroll should not restart previews that are still on screen.
        running.forEach(admit);
        if (wanted.size < maximum) {
          Array.from(inView).filter(function (tile) { return !wanted.has(tile) && usable(tile); })
            .map(function (tile) { return [tile, options.centerDistance(tile)]; })
            .sort(function (a, b) { return a[1] - b[1]; })
            .forEach(function (entry) { admit(entry[0]); });
        }
      }
      for (var tile of running) if (!wanted.has(tile)) release(tile, enabled);
      if (!enabled) for (var tile of warm.keys()) discardWarm(tile);
      pruneWarm();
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
      for (var tile of running) release(tile);
      for (var tile of warm.keys()) discardWarm(tile);
      pruneWarm();
    }

    return {
      running: running,
      inView: inView,
      available: usable,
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
          release(tile, !options.blocked() && options.enabled());
        }
        schedule();
      },
      forget: function (tile) {
        if (hovered === tile) hovered = null;
        focused.delete(tile);
        inView.delete(tile);
        release(tile);
        discardWarm(tile);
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
        var playing = Array.from(running).filter(function (tile) {
          return tile._video?.readyState >= 2 && !tile._video.paused;
        }).length;
        return { enabled: options.enabled(), blocked: options.blocked(), running: running.size, playing: playing,
          visible: inView.size, sourcesReady: ready, waitingForSource: inView.size - ready,
          retained: running.size + warm.size, warm: warm.size };
      }
    };
  }
  return { create: create };
});
