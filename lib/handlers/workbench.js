'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { isAdmin } = require('../auth');
const { readJsonBody } = require('../body');
const { serveFile } = require('../serve-file');
const { publicItem } = require('../serialize');
const { verified } = require('../durable-files');
const { MISSING_SOURCE } = require('../media-trash');
function json(res, code, data) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}
function workbenchHandlers(
  cfg,
  db,
  { maintenance, coordinator, playback, scanner, mediaTrash }
) {
  function guard(req, res, mutation = false) {
    if (!isAdmin(req, cfg)) {
      json(res, 403, { error: 'Admin access required' });
      return false;
    }
    if (
      mutation &&
      (!(req.headers['content-type'] || '').startsWith('application/json') ||
        req.headers['sec-fetch-site'] === 'cross-site')
    ) {
      json(res, 415, { error: 'Same-origin JSON required' });
      return false;
    }
    return true;
  }
  function route(fn, mutation = false) {
    return async (req, res, params = {}) => {
      if (!guard(req, res, mutation)) return;
      try {
        await fn(req, res, params);
      } catch (e) {
        json(res, 400, { error: e.message });
      }
    };
  }
  function item(id) {
    const value = db.get(id);
    if (!value) throw Error('Media not found');
    return value;
  }
  function refreshDerivatives() {
    if (typeof scanner.scan === 'function')
      setImmediate(() =>
        scanner
          .scan()
          .catch((error) => console.error('[stream] Reconcile after relink:', error.message))
      );
  }
  return {
    status: route(async (req, res) =>
      json(res, 200, {
        work: coordinator.status(),
        scan: { running: scanner.scanning, stats: scanner.stats, last: scanner.lastScan }
      })
    ),
    preset: route(async (req, res) => {
      const body = await readJsonBody(req);
      json(res, 200, coordinator.setPreset(body.preset));
    }, true),
    relink: route(async (req, res, p) => {
      const body = await readJsonBody(req);
      const i = item(p.id);
      if (scanner.scanning || scanner.editing || scanner.repairs?.size)
        throw Error('Wait for scanning/editing to finish before relinking');
      scanner.editing = true;
      try {
        if (typeof body.path !== 'string' || path.isAbsolute(body.path) || body.path.includes('\\'))
          throw Error('Choose a relative library path using forward slashes');
        let relative = path.normalize(body.path).split(path.sep).join('/');
        if (!db.includesMediaPath(relative)) throw Error('Choose a path inside a selected mounted folder');
        const root = fs.realpathSync(cfg.mediaDir);
        const resolved = fs.realpathSync(path.resolve(root, relative));
        if (!resolved.startsWith(root + path.sep))
          throw Error('Path must remain inside the library');
        if (db.mediaFolders !== null) {
          relative = path.relative(root, resolved).split(path.sep).join('/');
          if (!db.includesMediaPath(relative)) throw Error('Choose a path inside a selected mounted folder');
        }
        if (!fs.statSync(resolved).isFile()) throw Error('Media file not found');
        if (db.findByRelPath(relative) && db.findByRelPath(relative).id !== i.id)
          throw Error(
            'That path belongs to another media item; existing history will not be overwritten'
          );
        if (!i.sourceHash)
          throw Error(
            'This item needs a content hash before it can be safely relinked. Reconcile the library first.'
          );
        if (!(await verified(resolved, i.sourceHash)))
          throw Error(
            'The selected file differs from this item. Relinking requires identical source bytes.'
          );
        const current = path.resolve(root, i.relPath);
        if (current !== resolved && fs.existsSync(current))
          throw Error('The old file is still present; this is a separate copy, not a move');
        db.relocate(i, relative);
        i.availability = 'available';
        db.upsert(i);
        refreshDerivatives();
        json(res, 200, { item: publicItem(i, cfg, true) });
      } finally {
        scanner.editing = false;
      }
    }, true),
    storage: route(async (req, res) => json(res, 200, await maintenance.storage())),
    backup: route(async (req, res) => {
      const result = await maintenance.backup();
      json(res, 200, {
        name: result.name,
        url: '/api/maintenance/backup/' + result.name,
        note: result.note
      });
    }, true),
    backupFile: route(async (req, res, p) => {
      if (!/^library-\d+-[a-f0-9]{8}\.sqlite$/.test(p.name)) throw Error('Invalid snapshot name');
      return serveFile(req, res, path.join(cfg.dataDir, 'backups', p.name), { downloadName: p.name });
    }),
    retention: route(async (req, res) => {
      const body = await readJsonBody(req);
      if (body.confirm !== true) throw Error('Confirm removing old raw activity');
      json(res, 200, maintenance.pruneActivity(body.days));
    }, true),
    playback: async (req, res, p) => {
      if (!guard(req, res, true)) return;
      const i = db.get(p.id);
      if (!i) return json(res, 404, { error: 'Media unavailable' });
      if (req.method !== 'POST') return json(res, 405, { error: 'POST required' });
      try {
        const body = await readJsonBody(req, 4096);
        if (await mediaTrash?.sourceMissing(i)) return json(res, 410, MISSING_SOURCE);
        json(res, 202, await playback.prepare(i, { retry: body?.retry === true }));
      } catch (e) {
        json(res, 400, { error: e.message });
      }
    },
    playbackFile: (req, res, p) => {
      if (!guard(req, res)) return;
      const i = db.get(p.id);
      if (!i) return json(res, 404, { error: 'Media unavailable' });
      const file = playback.file(i);
      const send = () => serveFile(req, res, file, {
        noStore: true, reader: cfg.sourceReadCache?.derivativeReader?.(file),
      });
      return cfg.derivativeCache?.withLease(file, send) || send();
    }
  };
}
module.exports = { workbenchHandlers };
