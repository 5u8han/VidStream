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
    this.pending = sql.prepare("SELECT * FROM media_trash WHERE state<>'trashed' LIMIT 25");
    this.insert = sql.prepare('INSERT INTO media_trash VALUES(?,?,?,?,?,?,?,?)');
    this.state = sql.prepare('UPDATE media_trash SET state=? WHERE id=?');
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
        if (item?.availability === 'trashed' && item.relPath === row.relative_path) this.db.remove(item.id);
      }
      this.forget.run(row.id);
      return;
    }
    const saved = await info(files.saved);
    if (row.state === 'deleting') {
      if (saved && !matches(saved, row)) return;
      if (saved) this.state.run('trashed', row.id);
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
      this.state.run('trashed', row.id);
      return;
    } else if (saved || !matches(original, row)) return;
    this.catalog(row, true, await fs.lstat(files.original));
    this.forget.run(row.id);
    await fs.rmdir(files.slot).catch(() => {});
  }

  async deleteOriginal(id, version) {
    if (typeof id !== 'string' || id.length > 512) throw fail('Choose a media item.', 400);
    const item = this.db.get(id);
    if (!item || (item.availability && item.availability !== 'available'))
      throw fail('This media is unavailable.', 404);
    if ((item.sourceVersion ?? null) !== version) throw fail('Reopen this media before deleting it.');
    let source;
    try { source = await resolveMediaSource(this.cfg.mediaDir, item.relPath); }
    catch (error) { if (error.code && error.code !== 'ENOENT') throw error; throw fail('The indexed source is unavailable.'); }
    const [before, exact] = await Promise.all([fs.lstat(source), info(source)]);
    if (!exact?.isFile() || !before.isFile() || before.size !== item.size ||
        before.mtime.toISOString() !== item.mtime ||
        (item.scanFileIdentity && item.scanFileIdentity !== fileIdentity(before)))
      throw fail('The source changed since indexing. Scan its folder before deleting it.');
    const row = { id: randomUUID(), item_id: item.id, media_dir: this.cfg.mediaDir,
      relative_path: item.relPath, identity: identity(exact), state: 'deleting-original' };
    const parent = path.dirname(source);
    const parentStat = await info(parent);
    row.parent_identity = [parentStat.ino, parentStat.birthtimeNs].join(':');
    const files = await this.paths(row);
    if (source !== files.original || !matches(await info(files.original), row))
      throw fail('The source changed while preparing deletion.');
    this.insert.run(row.id, item.id, row.media_dir, row.relative_path, new Date().toISOString(),
      row.identity, row.parent_identity, row.state);
    try {
      this.catalog(row, false);
      if (!matches(await info(files.original), row)) throw fail('The source changed while preparing deletion.');
      await fs.unlink(files.original);
    } catch (error) {
      await this.reconcile(row, files).catch(() => {});
      throw error;
    }
    try {
      await flush(files.parent);
      await this.reconcile(row, files);
    } catch (error) {
      this.scanner.warn('MEDIA_DELETE_RECONCILE', 'File deleted. Refresh Dashboard → Trash to reconcile its catalog entry.', row.relative_path);
    }
  }

  async resolve(id, operation) {
    const row = typeof id === 'string' && UUID.test(id) ? this.get.get(id) : null;
    if (!row || row.state !== 'trashed') throw fail('This item is unavailable in Trash. Refresh the list.', 404);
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

  async exclusive(action) {
    if (this.locked()) throw fail('Indexing or media editing is in progress. Try again when it finishes.');
    this.scanner.editing = true;
    try { return await action(); }
    finally { this.scanner.editing = false; }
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
        if (operation === 'list') {
          if (enabled && !this.locked()) await this.exclusive(async () => {
            for (const row of this.pending.all()) await this.reconcile(row).catch(() => {});
          });
          const items = this.rows.all().map(row => ({ id: row.id, relPath: row.relative_path, at: row.at, state: row.state }));
          return send(res, 200, { enabled, items });
        }
        if (!enabled) throw fail('Enable deletion in Manage folders and apply the Docker changes. Manual deployments need MEDIA_TRASH_ENABLED=1 and writable media binds.', 403);
        if (req.headers['content-type']?.split(';', 1)[0].trim().toLowerCase() !== 'application/json')
          throw fail('An application/json request is required.', 415);
        const body = await readJsonBody(req, 4096);
        if (['delete', 'delete-original'].includes(operation) && body?.confirm !== true)
          throw fail('Confirm permanent deletion of this one file.', 400);
        await this.exclusive(() => operation === 'delete-original'
          ? this.deleteOriginal(body?.itemId, body?.sourceVersion)
          : this.resolve(body?.id, operation));
        send(res, 200, { ok: true });
      } catch (error) {
        let message = error.status ? error.message : 'Could not change Trash. Check the source mount and try again.';
        if (['EROFS', 'EACCES', 'EPERM'].includes(error.code))
          message = operation === 'restore'
            ? 'Restore needs write access and filesystem support for hard links. You can also move the file back on the host.'
            : 'This media mount does not allow writing. Check its mount mode and file permissions.';
        else if (['ENOTSUP', 'EOPNOTSUPP', 'EXDEV', 'ENOSYS'].includes(error.code) && operation === 'restore')
          message = 'This filesystem cannot restore safely from VidStream. Move the file back from the hidden Trash folder on the host, then click Restore again.';
        send(res, error.status || 409, { error: message });
      }
    };
    return { list: route('list'), deleteOriginal: route('delete-original'), restore: route('restore'), delete: route('delete') };
  }
}

module.exports = { MediaTrash };
