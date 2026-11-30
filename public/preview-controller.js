(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.StreamPreviewController = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  var RETAINED_LIMIT = 8;
  var NEAR_PLAYING_LIMIT = 2;
  var NEAR_PRELOAD_LIMIT = 4;

  function create(options) {
    var running = new Set(),
      inView = new Set(),
      tracked = new Set(),
      warm = new Set(),
      nearby = new Set(),
      preloading = new Set(),
      refillFrame = null;
    var raf = options.raf || requestAnimationFrame,
      caf = options.caf || cancelAnimationFrame;
    function notify() {
      if (options.onChange) options.onChange(running.size);
    }
    function release(tile) {
      warm.delete(tile);
      preloading.delete(tile);
      var wasRunning = running.delete(tile);
      tracked.delete(tile);
      var video = tile._video;
      if (video) {
        video._previewAttempt = null;
        if (Number.isFinite(video.currentTime)) tile._resumeAt = video.currentTime;
        video.pause();
        video.removeAttribute('src');
        video.load();
        video.remove();
        video._previewMemoryLease?.release();
        tile._video = null;
      }
      if (wasRunning) notify();
    }
    function trimWarm() {
      while (warm.size > RETAINED_LIMIT) release(warm.values().next().value);
    }
    function trimTracked() {
      var limit = options.limit() + RETAINED_LIMIT;
      while (tracked.size > limit && warm.size) release(warm.values().next().value);
    }
    function schedule() {
      if (refillFrame === null && !options.blocked() && options.enabled())
        refillFrame = raf(function () {
          refillFrame = null;
          refill();
        });
    }
    function pause(tile) {
      var wasRunning = running.delete(tile);
      preloading.delete(tile);
      var video = tile._video;
      if (video) {
        video._previewAttempt = null;
        video.pause();
        if (tile.isConnected && !video.error && (video.readyState >= 2 || inView.has(tile) || nearby.has(tile))) {
          warm.delete(tile);
          warm.add(tile);
          trimWarm();
        } else release(tile);
      }
      if (wasRunning) notify();
    }
    function ensurePlaying(tile) {
      var video = tile._video;
      if (!video || video._previewAttempt || !video.paused && !video.ended) return;
      if (video.ended && video._advancePreview?.()) return;
      var attempt = Symbol();
      video._previewAttempt = attempt;
      function start() {
        if (tile._video !== video || video._previewAttempt !== attempt) return;
        if (options.blocked() || !options.enabled() || !running.has(tile)) {
          video._previewAttempt = null;
          return;
        }
        Promise.resolve(video.play()).then(function () {
          if (video._previewAttempt === attempt) video._previewAttempt = null;
        }, function () {
          if (tile._video !== video || video._previewAttempt !== attempt) return;
          video._previewAttempt = null;
          running.delete(tile);
          warm.add(tile);
          trimWarm();
          notify();
        });
      }
      if (video._previewDownload) void video._previewDownload.then(start);
      else start();
    }
    function play(tile, ahead) {
      var limit = options.limit();
      if (
        !options.enabled() ||
        options.blocked() ||
        limit < 1 ||
        !tile.isConnected ||
        tile._item.type !== 'video' ||
        running.has(tile)
      )
        return;
      var source = options.source(tile._item);
      if (!source) return;
      if (running.size >= limit) {
        if (ahead) return;
        var victim = Array.from(running).find(function (entry) {
          return !inView.has(entry) && !entry.matches(':hover');
        });
        if (!victim && tile.matches(':hover')) victim = Array.from(running).find(function (entry) {
          return !entry.matches(':hover');
        });
        if (!victim) return;
        pause(victim);
      }
      warm.delete(tile);
      preloading.delete(tile);
      tracked.add(tile);
      var video = options.attach(tile, tile._item, source, Boolean(ahead));
      if (tile._resumeAt > 0 && !video._resumeBound) {
        video._resumeBound = true;
        var resume = function () {
          try {
            video.currentTime = Math.min(
              tile._resumeAt,
              Number.isFinite(video.duration) ? Math.max(0, video.duration - 0.05) : tile._resumeAt
            );
          } catch (_) {}
        };
        if (video.readyState >= 1) resume();
        else video.addEventListener('loadedmetadata', resume, { once: true });
      }
      running.add(tile);
      trimTracked();
      notify();
      ensurePlaying(tile);
    }
    function refill() {
      if (options.blocked() || !options.enabled()) return;
      var ready = [];
      for (var tile of nearby) {
        if (!tile.isConnected) {
          nearby.delete(tile);
          release(tile);
        } else if (!inView.has(tile) && !tile._video?.error && options.preload?.(tile._item)) ready.push(tile);
      }
      if (options.nearDistance) {
        ready = ready.map(tile => [tile, options.nearDistance(tile)])
          .sort((a, b) => a[1] - b[1]).map(entry => entry[0]);
      }
      var ahead = new Set(ready.slice(0, NEAR_PLAYING_LIMIT));
      for (var tile of running) {
        if (!inView.has(tile) && !ahead.has(tile) && !tile.matches(':hover')) pause(tile);
      }
      for (var tile of inView) {
        if (!tile.isConnected) {
          inView.delete(tile);
          release(tile);
          continue;
        }
        if (running.has(tile)) ensurePlaying(tile);
        else if (!tile._video?.error) play(tile);
      }
      for (var tile of ahead) play(tile, true);
      var wanted = new Set(ready.filter(tile => !running.has(tile)).slice(0, NEAR_PRELOAD_LIMIT));
      for (var tile of preloading) if (!wanted.has(tile)) pause(tile);
      for (var tile of wanted) {
        if (preloading.has(tile)) continue;
        var source = options.source(tile._item);
        if (!source) continue;
        warm.delete(tile);
        tracked.add(tile);
        preloading.add(tile);
        options.attach(tile, tile._item, source, true);
      }
      trimTracked();
    }
    function setVisible(tile, visible) {
      if (visible) inView.add(tile);
      else {
        inView.delete(tile);
        if (!nearby.has(tile)) pause(tile);
      }
      schedule();
    }
    function setNear(tile, near) {
      if (near) nearby.add(tile);
      else {
        nearby.delete(tile);
        if (!inView.has(tile)) pause(tile);
      }
      schedule();
    }
    function resume() {
      if (options.blocked() || !options.enabled()) return;
      refill();
      for (var tile of running) if (!inView.has(tile)) ensurePlaying(tile);
    }
    function clear() {
      inView.clear();
      nearby.clear();
      Array.from(tracked).forEach(release);
      running.clear();
      if (refillFrame !== null) caf(refillFrame);
      refillFrame = null;
      notify();
    }
    return {
      running: running,
      inView: inView,
      play: play,
      pause: pause,
      refill: refill,
      schedule: schedule,
      setVisible: setVisible,
      setNear: setNear,
      resume: resume,
      suspend: function () {
        if (refillFrame !== null) caf(refillFrame);
        refillFrame = null;
        Array.from(running).forEach(pause);
      },
      trim: trimTracked,
      clear: clear,
      stats: function () {
        var ready = 0;
        for (var tile of inView) if (options.source(tile._item)) ready++;
        return {
          enabled: options.enabled(),
          blocked: options.blocked(),
          running: running.size,
          visible: inView.size,
          nearby: nearby.size,
          preloading: preloading.size,
          sourcesReady: ready,
          waitingForSource: inView.size - ready,
          retained: tracked.size,
          warm: warm.size
        };
      }
    };
  }
  return { create: create };
});
