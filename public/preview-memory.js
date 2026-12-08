(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.StreamPreviewMemory = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  function create({
    budget = 1024 ** 3,
    maximumClip = 64 * 1024 * 1024,
    maximumTransfers = 2,
    maximumWaiting = 10,
    timeout = 12000,
    request = fetch,
    makeUrl = blob => URL.createObjectURL(blob),
    revoke = url => URL.revokeObjectURL(url)
  } = {}) {
    var clips = new Map(), downloads = new Map(), bytes = 0, reserved = 0, active = 0, hits = 0;

    function remove(key, entry) {
      clips.delete(key);
      entry.retained = false;
      if (!entry.uses) {
        bytes -= entry.bytes;
        revoke(entry.url);
      }
    }

    function makeRoom(size) {
      for (var [key, entry] of clips) {
        if (bytes + reserved + size <= budget) break;
        if (!entry.uses) remove(key, entry);
      }
      return bytes + reserved + size <= budget;
    }

    async function download(key, url, controller) {
      var deadline = setTimeout(() => controller.abort(), timeout);
      var claim = 0;
      try {
        var response = await request(url, {
          cache: 'no-store', credentials: 'same-origin', signal: controller.signal, priority: 'low'
        });
        var length = Number(response.headers.get('Content-Length'));
        var type = response.headers.get('Content-Type');
        if (response.status !== 200 || type !== 'video/mp4' ||
            !Number.isSafeInteger(length) || length <= 0 || length > Math.min(maximumClip, budget) ||
            !response.body || !makeRoom(length)) {
          controller.abort();
          return null;
        }
        claim = length;
        reserved += claim;

        var reader = response.body.getReader(), parts = [], size = 0;
        for (;;) {
          var chunk = await reader.read();
          if (chunk.done) break;
          size += chunk.value.byteLength;
          if (size > length) {
            controller.abort();
            return null;
          }
          parts.push(chunk.value);
        }
        if (controller.signal.aborted || size !== length || bytes + reserved > budget) return null;
        var entry = { url: makeUrl(new Blob(parts, { type })), bytes: size, uses: 0, retained: true };
        clips.set(key, entry);
        bytes += size;
        return entry;
      } catch (_) { return null; }
      finally { reserved -= claim; clearTimeout(deadline); }
    }

    function lease(key, entry) {
      clips.delete(key);
      clips.set(key, entry);
      entry.uses++;
      var released = false;
      return {
        url: entry.url,
        release: function () {
          if (released) return;
          released = true;
          if (--entry.uses === 0 && !entry.retained) {
            bytes -= entry.bytes;
            revoke(entry.url);
          }
        }
      };
    }

    function take(key) {
      var entry = budget && clips.get(key);
      if (!entry?.retained) return null;
      hits++;
      return lease(key, entry);
    }

    function startWaiting() {
      for (var [key, transfer] of downloads) {
        if (active >= maximumTransfers) return;
        if (!transfer.started) startDownload(key, transfer);
      }
    }

    function startDownload(key, transfer) {
      transfer.started = true;
      active++;
      download(key, transfer.url, transfer.controller).then(function (entry) {
        if (downloads.get(key) === transfer) downloads.delete(key);
        active--;
        transfer.finish(entry);
        startWaiting();
      });
    }

    async function acquire(key, url = key) {
      if (!budget) return null;
      var retained = take(key);
      if (retained) return retained;
      var transfer = downloads.get(key);
      if (!transfer) {
        if (downloads.size >= maximumTransfers + maximumWaiting) return null;
        transfer = { url, controller: new AbortController(), started: false };
        transfer.promise = new Promise(function (finish) { transfer.finish = finish; });
        downloads.set(key, transfer);
        startWaiting();
      }
      var entry = await transfer.promise;
      return entry?.retained ? lease(key, entry) : null;
    }

    function discard(key) {
      var entry = clips.get(key);
      if (entry) remove(key, entry);
    }

    function clear() {
      cancelDownloads();
      for (var [key, entry] of clips) remove(key, entry);
    }

    function cancelDownloads() {
      for (var [key, transfer] of downloads) {
        transfer.controller.abort();
        downloads.delete(key);
        if (!transfer.started) transfer.finish(null);
      }
    }

    function setBudget(next) {
      if (!Number.isSafeInteger(next) || next < 0) throw new RangeError('Invalid preview memory budget');
      budget = next;
      if (!budget || bytes + reserved > budget) clear();
    }

    return {
      take,
      has: key => Boolean(budget && clips.has(key)),
      acquire,
      discard,
      clear,
      cancelDownloads,
      setBudget,
      stats: () => ({ clips: clips.size, bytes, limitBytes: budget, hits, downloads: active })
    };
  }

  return { create };
});
