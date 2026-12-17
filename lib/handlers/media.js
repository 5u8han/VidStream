'use strict';
const path = require('path');
const { resolveMediaSource, serveFile } = require('../serve-file');
const { isAdmin } = require('../auth');
const { previewFileName } = require('../preview-recipe');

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

function mediaHandler(cfg, db, mediaTrash) {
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

    if (item.availability === 'missing') {
      res.writeHead(410, { 'Cache-Control': 'private, no-store' });
      res.end();
      return;
    }
    if (variant === 'original' || (variant === 'large' && item.type === 'photo' && item.isAnimated)) {
      let full;
      try { full = await resolveMediaSource(cfg.mediaDir, item.relPath); }
      catch (error) {
        const missing = await mediaTrash?.sourceMissing(item, error);
        res.writeHead(missing ? 410 : 404, { 'Content-Type': 'text/plain', 'Cache-Control': 'private, no-store' });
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
      const filename = previewFileName(item, cfg);
      if (query.has('recipe') && query.get('recipe') !== filename.split('.').at(-2)) {
        res.writeHead(409, { 'Cache-Control': 'private, no-store' });
        return res.end();
      }
      const file = path.resolve(cfg.cacheDir, 'preview', filename);
      const cache = cfg.derivativeCache;
      if (!cache) return derivative(file);
      return cache.withLease(file, async () => {
        try {
          if (query.get('requireReady') === '1') {
            if (await cache.ready(file)) return derivative(file);
            if (req.method !== 'HEAD') cache.preparePreview(file, item);
            res.writeHead(503, { 'Cache-Control': 'private, no-store', 'Retry-After': '2' });
            return res.end();
          }
          if (req.method !== 'HEAD') await cache.ensurePreview(file, item);
        } catch (error) {
          if (res.destroyed) return;
          res.writeHead(error.status || 503, { 'Cache-Control': 'private, no-store' });
          return res.end();
        }
        if (!res.destroyed) return derivative(file);
      });
    }

    res.writeHead(404, { 'Content-Type': 'text/plain', 'Cache-Control': 'private, no-store' });
    res.end('Not found');
  };
}

module.exports = { mediaHandler };
