'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { TRASH_DIRECTORY } = require('./catalog');
const { resolveMediaSource } = require('./serve-file');
const { fileIdentity } = require('./scan-source');
const { syncDir } = require('./durable-files');
const { isAdmin } = require('./auth');
const { readJsonBody } = require('./body');

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const UNDO_MS = 10000;

function fail(message, status = 409) {
  return Object.assign(Error(message), { status });
}

async function info(file) {
  try { return await fs.lstat(file, { bigint: true }); }
  catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function identity(stat) {
  return [stat.ino, stat.birthtimeNs, stat.size, stat.mtimeNs].join(':');
}

function matches(stat, row) {
  return stat?.isFile() && identity(stat) === row.identity;
}

async function physicalDirectory(directory) {
  if (!(await info(directory))?.isDirectory() || await fs.realpath(directory) !== directory)
    throw fail('The original media directory is unavailable or changed. Reconnect the original mount.');
}

async function flush(directory) {
  try { await syncDir(directory); }
  catch (error) {
    if (!['EINVAL', 'ENOTSUP', 'EOPNOTSUPP', 'EPERM', 'EBADF'].includes(error.code)) throw error;
  }
}

class MediaTrash {
  constructor(cfg, db, scanner) {
    Object.assign(this, { cfg, db, scanner });
    const sql = db.store.sql;
    sql.exec(`CREATE TABLE IF NOT EXISTS media_trash (
      id TEXT PRIMARY KEY, item_id TEXT NOT NULL UNIQUE, media_dir TEXT NOT NULL,
      relative_path TEXT NOT NULL, at TEXT NOT NULL, identity TEXT NOT NULL,
      parent_identity TEXT NOT NULL, state TEXT NOT NULL
    );`);
    this.get = sql.prepare('SELECT * FROM media_trash WHERE id=?');
    this.rows = sql.prepare('SELECT * FROM media_trash ORDER BY at DESC, id');
    if (!sql.prepare('PRAGMA table_info(media_trash)').all().some(column => column.name === 'undo_until'))
      sql.exec('ALTER TABLE media_trash ADD COLUMN undo_until INTEGER');
    sql.exec('CREATE INDEX IF NOT EXISTS media_trash_undo_deadline ON media_trash(undo_until) WHERE undo_until IS NOT NULL');
    this.pending = sql.prepare("SELECT * FROM media_trash WHERE undo_until IS NULL AND state<>'trashed' ORDER BY at LIMIT 25");
    this.expiring = sql.prepare("SELECT * FROM media_trash WHERE undo_until IS NOT NULL AND (state<>'undoable' OR undo_until<=?) ORDER BY undo_until LIMIT 25");
    this.activeUndo = sql.prepare("SELECT id,item_id,relative_path,undo_until FROM media_trash WHERE state='undoable' AND undo_until>? AND media_dir=? ORDER BY undo_until, id");
    this.insert = sql.prepare('INSERT INTO media_trash(id,item_id,media_dir,relative_path,at,identity,parent_identity,state,undo_until) VALUES(?,?,?,?,?,?,?,?,?)');
    this.state = sql.prepare('UPDATE media_trash SET state=? WHERE id=?');
    this.undoable = sql.prepare("UPDATE media_trash SET state='undoable', undo_until=? WHERE id=?");
    this.forget = sql.prepare('DELETE FROM media_trash WHERE id=?');
  }

  async paths(row) {
    if (!UUID.test(row.id) || row.media_dir !== this.cfg.mediaDir ||
        !this.db.includesMediaPath(row.relative_path) || path.isAbsolute(row.relative_path) ||
        row.relative_path.split('/').some(part => !part || part === '.' || part === '..'))
      throw fail('Reconnect the original library to manage this Trash entry.');
    const root = await fs.realpath(this.cfg.mediaDir);
    const original = path.join(root, row.relative_path);
    const parent = path.dirname(original);
    const trash = path.join(parent, TRASH_DIRECTORY);
    const slot = path.join(trash, row.id);
    await physicalDirectory(parent);
    const parentStat = await info(parent);
    const parentIdentity = [parentStat.ino, parentStat.birthtimeNs].join(':');
    if (parentIdentity !== row.parent_identity)
      throw fail('Reconnect the original library to manage this Trash entry.');
    if (row.state === 'deleting-original') return { original, parent };
    if (await info(trash)) await physicalDirectory(trash);
    if (await info(slot)) await physicalDirectory(slot);
    return { original, parent, slot, saved: path.join(slot, path.basename(original)) };
  }

  catalog(row, available, stat = null) {
    const item = this.db.get(row.item_id, { includeArchived: true });
    if (!item || item.relPath !== row.relative_path) return;
    const wasVisible = item.availability !== 'trashed';
    if (wasVisible === available) return;
    this.db.upsert({ ...item, availability: available ? 'available' : 'trashed',
      ...(stat ? { scanFileIdentity: fileIdentity(stat) } : {}) });
    const stats = this.scanner.stats;
    const delta = available ? 1 : -1;
    stats[item.type === 'photo' ? 'photoCount' : 'videoCount'] += delta;
    stats.total += delta;
  }

  async reconcile(row, files = null) {
    files ??= await this.paths(row);
    if (row.state === 'deleting-original') {
      const original = await info(files.original);
      if (original && !matches(original, row)) return;
      if (original) this.catalog(row, true, await fs.lstat(files.original));
      else {
        const item = this.db.get(row.item_id, { includeArchived: true });
        if (item && item.relPath === row.relative_path) {
          this.catalog(row, false);
          this.db.remove(item.id);
        }
      }
      this.forget.run(row.id);
      return;
    }
    const saved = await info(files.saved);
    if (row.state === 'staging-delete') {
      const original = await info(files.original);
      if (matches(original, row) && (!saved || matches(saved, row) && saved.dev === original.dev)) {
        if (saved) {
          await fs.unlink(files.saved);
          await flush(files.slot);
        }
        this.catalog(row, true, await fs.lstat(files.original));
        this.forget.run(row.id);
        await fs.rmdir(files.slot).catch(() => {});
      } else if (matches(saved, row)) {
        this.catalog(row, false);
        this.undoable.run(row.undo_until, row.id);
      }
      return;
    }
    if (row.state === 'deleting') {
      if (saved && !matches(saved, row)) return;
      if (saved) this.state.run(row.undo_until === null ? 'trashed' : 'undoable', row.id);
      else {
        const item = this.db.get(row.item_id, { includeArchived: true });
        if (item?.availability === 'trashed' && item.relPath === row.relative_path) this.db.remove(item.id);
        this.forget.run(row.id);
      }
      return;
    }
    const original = await info(files.original);
    if (row.state === 'restoring' && matches(saved, row) && matches(original, row) &&
        saved.dev === original.dev && saved.ino === original.ino) {
      await fs.unlink(files.saved);
      await flush(files.slot);
    } else if (matches(saved, row)) {
      this.catalog(row, false);
      this.state.run(row.undo_until === null ? 'trashed' : 'undoable', row.id);
      return;
    } else if (saved || !matches(original, row)) return;
    this.catalog(row, true, await fs.lstat(files.original));
    this.forget.run(row.id);
    await fs.rmdir(files.slot).catch(() => {});
  }

  async deleteOriginal(id, version) {
    if (typeof id !== 'string' || id.length > 512) throw fail('Choose a media item.', 400);
    const item = this.db.get(id);
    if (!item) return { alreadyMissing: true };
    if (item.availability && !['available', 'missing'].includes(item.availability))
      throw fail('This media is unavailable.', 404);
    if ((item.sourceVersion ?? null) !== version) throw fail('Reopen this media before deleting it.');
    let source;
    try { source = await resolveMediaSource(this.cfg.mediaDir, item.relPath); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      const root = await fs.realpath(this.cfg.mediaDir);
      const original = path.resolve(root, item.relPath);
      await physicalDirectory(path.dirname(original));
      // An intact parent with an absent leaf is a stale catalog entry. Never remove a
      // row merely because its parent mount is unavailable or its leaf is a symlink.
      if (await info(original)) throw fail('The indexed source is unavailable.');
      this.catalog({ item_id: item.id, relative_path: item.relPath }, false);
      this.db.remove(item.id);
      return { alreadyMissing: true };
    }
    const [before, exact] = await Promise.all([fs.lstat(source), info(source)]);
    if (!exact?.isFile() || !before.isFile() || before.size !== item.size ||
        before.mtime.toISOString() !== item.mtime ||
        (item.scanFileIdentity && item.scanFileIdentity !== fileIdentity(before)))
      throw fail('The source changed since indexing. Scan its folder before deleting it.');
    const row = { id: randomUUID(), item_id: item.id, media_dir: this.cfg.mediaDir,
      relative_path: item.relPath, identity: identity(exact), state: 'staging-delete', undo_until: Date.now() + UNDO_MS };
    const parent = path.dirname(source);
    const parentStat = await info(parent);
    row.parent_identity = [parentStat.ino, parentStat.birthtimeNs].join(':');
    const files = await this.paths(row);
    if (source !== files.original || !matches(await info(files.original), row))
      throw fail('The source changed while preparing deletion.');
    const trash = path.dirname(files.slot);
    await fs.mkdir(trash, { mode: 0o700 }).catch(error => { if (error.code !== 'EEXIST') throw error; });
    await physicalDirectory(trash);
    await fs.mkdir(files.slot, { mode: 0o700 });
    try {
      this.insert.run(row.id, item.id, row.media_dir, row.relative_path, new Date().toISOString(),
        row.identity, row.parent_identity, row.state, row.undo_until);
    } catch (error) {
      await fs.rmdir(files.slot).catch(() => {});
      throw error;
    }
    try {
      await fs.link(files.original, files.saved);
      if (!matches(await info(files.saved), row) || !matches(await info(files.original), row))
        throw fail('The source changed while preparing deletion.');
      await flush(files.slot);
      await flush(trash);
      await flush(files.parent);
      this.catalog(row, false);
      if (!matches(await info(files.original), row)) throw fail('The source changed while preparing deletion.');
      await fs.unlink(files.original);
    } catch (error) {
      await this.reconcile(row, files).catch(() => {});
      throw error;
    }
    await flush(files.parent).catch(() => {});
    const expires = Date.now() + UNDO_MS;
    this.undoable.run(expires, row.id);
    return { undoId: row.id, undoMs: UNDO_MS, undoUntil: expires, serverNow: Date.now() };
  }

  async resolve(id, operation) {
    const row = typeof id === 'string' && UUID.test(id) ? this.get.get(id) : null;
    if (operation === 'undo') {
      if (!row || row.state !== 'undoable' || row.undo_until <= Date.now()) throw fail('The undo window has ended.', 410);
      operation = 'restore';
    } else if (!row || row.state !== 'trashed' || row.undo_until !== null) {
      throw fail('This item is unavailable in Trash. Refresh the list.', 404);
    }
    const files = await this.paths(row);
    const saved = await info(files.saved);
    if (!saved && operation === 'restore' && matches(await info(files.original), row)) {
      this.catalog(row, true, await fs.lstat(files.original));
      this.forget.run(id);
      await fs.rmdir(files.slot).catch(() => {});
      return;
    }
    if (!matches(saved, row)) throw fail('The trashed file changed or is missing. Check the original mount.');
    if (operation === 'restore' && await info(files.original))
      throw fail('Another file is already at the original location. Move it before restoring.');
    row.state = operation === 'restore' ? 'restoring' : 'deleting';
    this.state.run(row.state, row.id);
    try {
      if (operation === 'restore') {
        await fs.link(files.saved, files.original);
        await flush(files.parent);
      } else {
        await fs.unlink(files.saved);
        await flush(files.slot);
      }
      await this.reconcile(row, files);
      if (this.get.get(id)) throw fail('The file changed while this operation was running.');
    } catch (error) {
      await this.reconcile(row, files).catch(() => {});
      if (this.get.get(id)) throw error;
    }
    await fs.rmdir(files.slot).catch(() => {});
  }

  locked() {
    return this.scanner.stopping || this.scanner.editing || this.scanner.scanning || this.scanner.repairs.size;
  }

  async exclusive(action, isUndo = false) {
    if (this.busy || this.scanner.stopping || !isUndo && this.locked())
      throw fail('Indexing or media editing is in progress. Try again when it finishes.');
    this.busy = true;
    if (!isUndo) this.scanner.editing = true;
    try { return await action(); }
    finally {
      if (!isUndo) this.scanner.editing = false;
      this.busy = false;
    }
  }

  async sweep() {
    if (this.busy || this.locked()) return;
    const pending = this.pending.all();
    const expiring = this.expiring.all(Date.now());
    if (!pending.length && !expiring.length) return;
    await this.exclusive(async () => {
      for (const row of pending) await this.reconcile(row).catch(() => {});
      for (const row of expiring) {
        try {
          if (row.state !== 'undoable') {
            await this.reconcile(row);
            continue;
          }
          const files = await this.paths(row);
          const saved = await info(files.saved);
          if (!matches(saved, row)) throw fail('Could not verify the staged file for deletion.');
          row.state = 'deleting';
          this.state.run(row.state, row.id);
          await fs.unlink(files.saved);
          await flush(files.slot);
          await this.reconcile(row, files);
          await fs.rmdir(files.slot).catch(() => {});
        } catch {
          this.scanner.warn('MEDIA_DELETE_RECONCILE', 'Could not finish a pending deletion. Check that the original media mount is available.', row.relative_path);
        }
      }
    });
  }

  start() {
    if (!this.cfg.mediaTrashEnabled) return;
    const run = () => {
      if (this.sweeping) return;
      this.sweeping = this.sweep().catch(() => {}).finally(() => { this.sweeping = null; });
    };
    this.timer = setInterval(run, 1000);
    this.timer.unref();
    return this.sweep();
  }

  async stop() {
    clearInterval(this.timer);
    await this.sweeping;
  }

  handlers() {
    const send = (res, status, value) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(value));
    };
    const route = operation => async (req, res) => {
      if (!isAdmin(req, this.cfg)) return send(res, 403, { error: 'Owner access required.' });
      const enabled = Boolean(this.cfg.mediaTrashEnabled);
      try {
        if (operation === 'undo-window') {
          const serverNow = Date.now();
          const pending = enabled ? this.activeUndo.all(serverNow, this.cfg.mediaDir).filter(row => this.db.includesMediaPath(row.relative_path)).map(row => ({
            undoId: row.id, itemId: row.item_id, filename: path.basename(row.relative_path), undoUntil: row.undo_until
          })) : [];
          return send(res, 200, { ok: true, undoMs: UNDO_MS, serverNow, pending });
        }
        if (operation === 'list') {
          if (enabled && !this.busy && !this.locked()) await this.exclusive(async () => {
            for (const row of this.pending.all()) await this.reconcile(row).catch(() => {});
          });
          const items = this.rows.all().filter(row => row.undo_until === null)
            .map(row => ({ id: row.id, relPath: row.relative_path, at: row.at, state: row.state }));
          return send(res, 200, { enabled, items });
        }
        if (!enabled) throw fail('Enable deletion in Manage folders and apply the Docker changes. Manual deployments need MEDIA_TRASH_ENABLED=1 and writable media binds.', 403);
        if (req.headers['content-type']?.split(';', 1)[0].trim().toLowerCase() !== 'application/json')
          throw fail('An application/json request is required.', 415);
        const body = await readJsonBody(req, 4096);
        if (operation === 'delete' && body?.confirm !== true)
          throw fail('Confirm permanent deletion of this one file.', 400);
        const result = await this.exclusive(() => operation === 'delete-original'
          ? this.deleteOriginal(body?.itemId, body?.sourceVersion)
          : this.resolve(body?.id, operation), operation === 'undo');
        send(res, 200, { ok: true, ...result });
      } catch (error) {
        let message = error.status ? error.message : 'Could not change Trash. Check the source mount and try again.';
        if (['EROFS', 'EACCES', 'EPERM'].includes(error.code))
          message = operation === 'restore'
            ? 'Restore needs write access and filesystem support for hard links. You can also move the file back on the host.'
            : 'This media mount does not allow writing. Check its mount mode and file permissions.';
        else if (['ENOTSUP', 'EOPNOTSUPP', 'EXDEV', 'ENOSYS'].includes(error.code))
          message = 'This filesystem does not support the safe move needed to offer Undo.';
        send(res, error.status || 409, { error: message });
      }
    };
    return { list: route('list'), activeUndo: route('undo-window'), deleteOriginal: route('delete-original'),
      undo: route('undo'), restore: route('restore'), delete: route('delete') };
  }
}

module.exports = { MediaTrash };
