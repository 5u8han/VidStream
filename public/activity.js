(function () {
  'use strict';
  var config = JSON.parse(document.getElementById('app').dataset.config || '{}');
  var prefix = 'stream-event-', trackingKey = 'stream-tracking-enabled';
  var visitor, queue = new Map(), sending, flushTimer, hovered, opening, active;
  var enabled = config.isAdmin && config.tracking !== false;
  var recentPositions = new Map(), queuedPositions = new Map(), savingPositions = new Map();

  function uuid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    var bytes = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, function (n) { return n.toString(16).padStart(2, '0'); }).join('');
  }

  function restoreQueue() {
    try {
      for (var index = 0; index < localStorage.length; index++) {
        var key = localStorage.key(index);
        if (!key?.startsWith(prefix)) continue;
        try {
          var event = JSON.parse(localStorage.getItem(key));
          if (event?.id === key.slice(prefix.length)) queue.set(event.id, event);
        } catch (_) {}
      }
    } catch (_) {}
  }

  function discard(id) {
    queue.delete(id);
    try { localStorage.removeItem(prefix + id); } catch (_) {}
  }

  async function sendBatch() {
    var batch = Array.from(queue.values()).slice(0, 50);
    try {
      var response = await fetch('/api/activity', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ events: batch }), keepalive: true
      });
      if (!response.ok) return false;
      var data = await response.json();
      if (data.tracking === false) setEnabled(false);
      var ids = (data.accepted || []).concat(data.rejected || []);
      ids.forEach(discard);
      return ids.length > 0;
    } catch (_) { return false; }
  }

  async function drain() {
    clearTimeout(flushTimer);
    flushTimer = null;
    if (sending) return sending;
    if (!enabled || !queue.size) return;
    sending = (async function () {
      while (enabled && queue.size && await sendBatch()) {}
    })();
    try { await sending; } finally { sending = null; }
  }

  function flush() {
    active?.checkpoint();
    if (hovered) sampleHover(false);
    return drain();
  }

  function record(item, action, details) {
    if (!item) return;
    if (action === 'open') {
      leave();
      opening = { id: item.id, seconds: 0, viewed: false };
    } else if (action === 'close') opening = null;
    if (!enabled) return;
    if (!visitor) {
      try {
        visitor = localStorage.getItem('stream-visitor') || uuid();
        localStorage.setItem('stream-visitor', visitor);
      } catch (_) { visitor = uuid(); }
    }
    var event = { id: uuid(), visitor: visitor, itemId: item.id, action: action,
      at: new Date().toISOString(), details: details || {} };
    queue.set(event.id, event);
    try { localStorage.setItem(prefix + event.id, JSON.stringify(event)); } catch (_) {}
    if (!flushTimer) flushTimer = setTimeout(drain, 120);
  }

  function durationEvent(item, action, seconds, position) {
    if (seconds <= 0 || !Number.isFinite(seconds)) return;
    record(item, action, { seconds: Math.min(30, seconds), position: position });
  }

  function sampleHover(final) {
    var session = hovered;
    if (!session) return;
    clearTimeout(session.timer);
    var now = performance.now();
    var elapsed = now - session.last;
    if (!session.counted && elapsed >= 500) {
      session.counted = true;
      record(session.item, 'hover');
    }
    if (session.counted) {
      durationEvent(session.item, 'hover-time', elapsed / 1000);
      session.last = now;
    }
    if (final || !session.tile.isConnected || document.hidden) hovered = null;
    else session.timer = setTimeout(function () { sampleHover(false); }, session.counted ? 10000 : 500 - elapsed);
  }

  function leave(tile) {
    if (hovered && (!tile || tile === hovered.tile)) sampleHover(true);
  }

  function hover(tile, item, event) {
    if (!enabled || document.hidden || event.pointerType === 'touch' || hovered?.tile === tile) return;
    leave();
    hovered = { item: item, tile: tile, last: performance.now(), counted: false };
    hovered.timer = setTimeout(function () { sampleHover(false); }, 500);
  }

  function setEnabled(value, fromStorage) {
    var next = Boolean(config.isAdmin && value);
    if (enabled === next) return;
    enabled = next;
    if (!enabled) {
      clearTimeout(hovered?.timer);
      hovered = null;
      queue.forEach(function (_, id) { discard(id); });
      if (opening) opening.seconds = 0;
    }
    active?.reset();
    if (!fromStorage) {
      try { localStorage.setItem(trackingKey, enabled ? '1' : '0'); } catch (_) {}
    }
  }

  function position(item) {
    var recent = recentPositions.get(item.id) || queuedPositions.get(item.id);
    return recent && recent.version === item.sourceVersion ? recent.position : item.resumePosition || 0;
  }
  var positionPrefix = 'stream-position-';
  function positionKey(id) { return positionPrefix + id; }
  function refreshPositionQueue() {
    try {
      for (var index = 0; index < localStorage.length; index++) {
        var key = localStorage.key(index);
        if (!key?.startsWith(positionPrefix)) continue;
        var id = key.slice(positionPrefix.length);
        var saved = JSON.parse(localStorage.getItem(key));
        if (saved && (!queuedPositions.has(id) || saved.at > queuedPositions.get(id).at))
          queuedPositions.set(id, saved);
      }
    } catch (_) {}
  }
  async function sendPosition(id, finalSend) {
    var saved = queuedPositions.get(id);
    var sending = savingPositions.get(id);
    if (!saved || (sending && (!finalSend || sending === saved))) return;
    var checkpoint = { version: saved.version, position: saved.position, at: saved.at };
    var key = positionKey(id);
    savingPositions.set(id, saved);
    var delivered = false;
    try {
      var response = await fetch('/api/items/' + encodeURIComponent(id) + '/resume', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(checkpoint), keepalive: true
      });
      delivered = response.ok || [400, 404, 409].includes(response.status);
      if (delivered && queuedPositions.get(id) === saved) {
        queuedPositions.delete(id);
        try {
          var persisted = JSON.parse(localStorage.getItem(key));
          if (persisted?.at === saved.at) localStorage.removeItem(key);
        } catch (_) {}
      }
    } catch (_) {
    } finally {
      if (savingPositions.get(id) === saved) savingPositions.delete(id);
      if (delivered && queuedPositions.has(id)) void sendPosition(id);
    }
  }
  function savePosition(item, time, finalSend) {
    var checkpoint = { version: item.sourceVersion || null, position: time, at: Date.now() };
    recentPositions.delete(item.id);
    recentPositions.set(item.id, checkpoint);
    if (recentPositions.size > 128) recentPositions.delete(recentPositions.keys().next().value);
    queuedPositions.delete(item.id);
    queuedPositions.set(item.id, checkpoint);
    try { localStorage.setItem(positionKey(item.id), JSON.stringify(checkpoint)); } catch (_) {}
    while (queuedPositions.size > 128) {
      var id = queuedPositions.keys().next().value;
      queuedPositions.delete(id);
      try { localStorage.removeItem(positionKey(id)); } catch (_) {}
    }
    void sendPosition(item.id, finalSend);
  }
  function bind(media, item) {
    var session = opening?.id === item.id ? opening : { seconds: 0, viewed: false };
    var photo = item.type === 'photo';
    var checkpoint = position(item), started = false;
    var last = null, lastPosition = 0, speed = 1, unsent = 0, photoTimer;
    var blocked = false;
    var events = photo ? ['load', 'error'] : [
      'play', 'playing', 'timeupdate', 'waiting', 'pause', 'ended', 'seeking', 'seeked',
      'emptied', 'error', 'ratechange', 'enterpictureinpicture', 'leavepictureinpicture'
    ];
    function save(force, ended, finalSend) {
      if (photo || !started || media.readyState < 1 || !Number.isFinite(media.currentTime)) return;
      var time = ended ? 0 : Math.round(media.currentTime * 10) / 10;
      if (force ? time === checkpoint : Math.abs(time - checkpoint) < 10) {
        if (finalSend) void sendPosition(item.id, true);
        return;
      }
      checkpoint = time;
      savePosition(item, time, finalSend);
    }

    function send() {
      var time = Number.isFinite(media.currentTime) ? Math.min(86400, Math.max(0, media.currentTime)) : 0;
      durationEvent(item, 'watch', unsent, time);
      unsent = 0;
    }

    function update() {
      clearTimeout(photoTimer);
      var now = performance.now();
      if (last !== null && enabled) {
        var elapsed = Math.min(30, (now - last) / 1000);
        if (!photo) {
          var delta = media.currentTime - lastPosition;
          if (delta < 0 && media.loop && media.currentTime < .1 && Number.isFinite(media.duration))
            delta = media.duration - lastPosition + media.currentTime;
          elapsed = Math.min(elapsed, Math.max(0, delta / speed) || 0);
          unsent += elapsed;
          if (unsent >= 10) send();
        }
        session.seconds += elapsed;
        var duration = media.duration || item.duration;
        var threshold = photo ? 2 : duration > 0 ? Math.min(3, duration / 2) : 3;
        if (!session.viewed && session.seconds >= threshold) {
          session.viewed = true;
          record(item, 'view');
        }
      }
      last = null;
      if (!enabled || blocked || (document.hidden && document.pictureInPictureElement !== media)) return;
      if (photo) {
        if (session.viewed || !media.complete || !media.naturalWidth) return;
        photoTimer = setTimeout(update, Math.ceil((2 - session.seconds) * 1000));
      } else {
        if (media.paused || media.seeking || media.ended || media.readyState < 3 || !media.playbackRate) return;
        lastPosition = media.currentTime;
        speed = media.playbackRate;
      }
      last = now;
    }

    function onMedia(event) {
      var name = event.type;
      if (['waiting', 'seeking', 'emptied', 'error', 'pause', 'ended'].includes(name)) blocked = true;
      if (['playing', 'seeked', 'load'].includes(name)) blocked = false;
      update();
      if (photo) return;
      if (name === 'playing' || name === 'seeked' || (name === 'pause' && media.currentTime > 0)) started = true;
      if (name === 'timeupdate') {
        if (!media.paused && !media.seeking) save(false, false);
      } else if (['play', 'pause', 'ended', 'seeked'].includes(name)) {
        if (name === 'pause' || name === 'ended') send();
        if (name !== 'play') save(true, name === 'ended' || media.ended);
        record(item, name === 'seeked' ? 'seek' : name, { position: Math.min(86400, Math.max(0, media.currentTime || 0)) });
      }
    }

    function listen(attach) {
      events.forEach(function (name) {
        if (attach) media.addEventListener(name, onMedia);
        else media.removeEventListener(name, onMedia);
      });
    }
    function checkpointActivity() { update(); send(); }
    function reset() { unsent = 0; last = null; update(); }
    function visibility() {
      if (!document.hidden) { update(); return; }
      checkpointActivity();
      save(true, media.ended, true);
      void drain();
    }
    function pagehide() {
      checkpointActivity();
      last = null;
      clearTimeout(photoTimer);
      save(true, media.ended, true);
      void drain();
    }
    function stop() {
      checkpointActivity();
      clearTimeout(photoTimer);
      save(true, media.ended);
      listen(false);
      window.removeEventListener('pagehide', pagehide);
      window.removeEventListener('pageshow', update);
      document.removeEventListener('visibilitychange', visibility);
      active = null;
    }
    stop.setMedia = function (next) {
      update();
      listen(false);
      media = next;
      blocked = false;
      last = null;
      listen(true);
      update();
    };
    active = { checkpoint: checkpointActivity, reset: reset };
    listen(true);
    update();
    window.addEventListener('pagehide', pagehide);
    window.addEventListener('pageshow', update);
    document.addEventListener('visibilitychange', visibility);
    return stop;
  }

  function sync() {
    void drain();
    for (var id of queuedPositions.keys()) void sendPosition(id);
  }

  if (config.isAdmin) {
    restoreQueue();
    if (!enabled) queue.forEach(function (_, id) { discard(id); });
    refreshPositionQueue();
    if (queue.size || queuedPositions.size) sync();
    setInterval(sync, 5000);
    window.addEventListener('online', sync);
    window.addEventListener('storage', function (event) {
      if (event.key === trackingKey) setEnabled(event.newValue !== '0', true);
      if (event.key?.startsWith(prefix) && !event.newValue) queue.delete(event.key.slice(prefix.length));
    });
    window.addEventListener('pagehide', function () { leave(); sync(); });
    document.addEventListener('visibilitychange', function () { if (document.hidden) { leave(); sync(); } });
  }
  window.StreamActivity = {
    uuid: uuid, record: record, bind: bind, hover: hover, leave: leave, flush: flush,
    position: position, setEnabled: setEnabled, pending: function () { return queue.size; }
  };
})();
