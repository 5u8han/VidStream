'use strict';
const path = require('path');
const { resolveMediaSource, serveFile } = require('../serve-file');
const { isAdmin } = require('../auth');

function nearestSize(requested, allowed) {
  if (!allowed || allowed.length === 0) return null;
  if (!requested) return allowed[allowed.length - 1];
  let best = allowed[0];
  let bestDiff = Infinity;
  for (const w of allowed) {
    const diff = Math.abs(w - requested);
    if (diff < bestDiff) { best = w; bestDiff = diff; }
  }
  return best;
}

function mediaHandler(cfg, db) {
  return async function handle(req, res, params) {
    const item = db.get(params.id);
    if (!item || !isAdmin(req, cfg)) {
      res.writeHead(404, { 'Content-Type': 'text/plain', 'Cache-Control': 'private, no-store' });
      res.end('Not found');
      return;
    }

    const variant = params.variant;
    const query = new URL(req.url, 'http://x').searchParams;
    const requestedW = Number(query.get('w')) || null;
    const derivative = file => serveFile(req, res, file, {
      noStore: true, reader: cfg.sourceReadCache?.derivativeReader?.(file),
    });

    if (variant === 'original' || (variant === 'large' && item.type === 'photo' && item.isAnimated)) {
      const full = await resolveMediaSource(cfg.mediaDir, item.relPath).catch(() => null);
      if (!full) {
        res.writeHead(404, { 'Content-Type': 'text/plain', 'Cache-Control': 'private, no-store' });
        res.end('Not found');
        return;
      }
      return serveFile(req, res, full, {
        noStore: true,
        reader: cfg.sourceReadCache?.reader(item),
      });
    }

    if (variant === 'thumb' && item.type === 'photo') {
      const w = nearestSize(requestedW, cfg.thumbnailSizes);
      return derivative(path.join(cfg.cacheDir, 'thumb', String(w), item.id + item.thumbExt));
    }

    if (variant === 'large' && item.type === 'photo') {
      const w = nearestSize(requestedW, cfg.largeSizes);
      return derivative(path.join(cfg.cacheDir, 'large', String(w), item.id + item.largeExt));
    }

    if (variant === 'poster' && item.type === 'video') {
      const w = nearestSize(requestedW, cfg.posterSizes);
      return derivative(path.join(cfg.cacheDir, 'poster', String(w), item.id + '.jpg'));
    }

    if (variant === 'preview' && item.type === 'video') {
      if (query.has('minute')) {
        const requestedMinute = query.get('minute');
        const minute = /^[1-9]\d{0,8}$/.test(requestedMinute) ? Number(requestedMinute) : null;
        const cache = cfg.derivativeCache;
        const file = cache?.timelineFile(item, minute);
        if (!file) {
          res.writeHead(404, { 'Cache-Control': 'private, no-store' });
          return res.end();
        }
        return cache.withLease(file, async () => {
          try {
            if (req.method === 'GET') await cache.ensureTimeline(file, item, minute);
          } catch (error) {
            if (res.destroyed) return;
            res.writeHead(error.status || 404, { 'Cache-Control': 'private, no-store' });
            return res.end();
          }
          return derivative(file);
        }, true);
      }
      const file = path.resolve(cfg.cacheDir, 'preview', item.id + '.mp4');
      const served = () => derivative(file);
      if (!cfg.derivativeCache?.limit) return served();
      return cfg.derivativeCache.withLease(file, async () => {
        if (req.method !== 'HEAD') await cfg.derivativeCache.ensurePreview(file, item).catch(() => {});
        return served();
      });
    }

    res.writeHead(404, { 'Content-Type': 'text/plain', 'Cache-Control': 'private, no-store' });
    res.end('Not found');
  };
}

module.exports = { mediaHandler };
