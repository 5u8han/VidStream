'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { resolveMediaSource } = require('./serve-file');
const { fileIdentity } = require('./scan-source');
const { run } = require('./exec');

const tagScript = path.join(__dirname, '..', 'scripts', 'favorite_tags.py');
const tagKinds = new Set(['finder', 'xattr', 'marker']);

function matchesItem(stat, item) {
  return stat.isFile() && stat.size === item.size && stat.mtime.toISOString() === item.mtime;
}

class FavoriteTags {
  constructor(cfg, db, host) {
    Object.assign(this, { cfg, db, host });
    this.last = Promise.resolve();
  }

  set(item, favorite) {
    if (!this.cfg.mediaTrashEnabled) return { state: 'read-only' };
    const media = { id: item.id, relPath: item.relPath, sourceVersion: item.sourceVersion };
    const result = this.last.then(() => this.write(media, favorite)).catch(() => ({ state: 'unavailable' }));
    this.last = result;
    return result;
  }

  async write(media, favorite) {
    const item = this.db.get(media.id);
    if (!item || item.sourceVersion !== media.sourceVersion || item.relPath !== media.relPath ||
        (item.availability || 'available') !== 'available' || item.favorite !== favorite) return { state: 'skipped' };
    const file = await resolveMediaSource(this.cfg.mediaDir, item.relPath);
    const before = await fs.lstat(file);
    if (!matchesItem(before, item) || (item.scanFileIdentity && item.scanFileIdentity !== fileIdentity(before)))
      return { state: 'changed' };

    let kind;
    if (this.cfg.mediaFolders && (await this.host.status()).macHost) {
      kind = await this.writeOnMacHost(item, before, favorite);
    } else {
      const { stdout } = await run('python3', [tagScript, this.cfg.mediaDir, item.relPath, String(before.size),
        String(before.mtimeMs), favorite ? '1' : '0'], { timeout: 5000, maxBuffer: 16384 });
      kind = stdout.trim();
    }
    if (!tagKinds.has(kind)) return { state: 'unavailable' };

    const after = await fs.lstat(file);
    const current = this.db.get(item.id);
    const identity = fileIdentity(after);
    if (current?.sourceVersion === media.sourceVersion && current?.relPath === media.relPath &&
        (current.availability || 'available') === 'available' && before.dev === after.dev && before.ino === after.ino &&
        before.birthtimeMs === after.birthtimeMs && before.mtimeMs === after.mtimeMs && matchesItem(after, current) &&
        current.scanFileIdentity !== identity && (!current.scanFileIdentity || current.scanFileIdentity === fileIdentity(before))) {
      this.db.upsert({ ...current, scanFileIdentity: identity });
    }
    return { state: 'synced', kind };
  }

  async writeOnMacHost(item, stat, favorite) {
    const started = Date.now();
    while (Date.now() - started < 4500) {
      const { job } = await this.host.status();
      if (job?.state !== 'queued' && job?.state !== 'running') break;
      await delay(180);
    }
    const { id } = await this.host.send({ action: 'favorite-tag', relative: item.relPath, size: stat.size,
      modified: stat.mtimeMs, favorite });
    while (Date.now() - started < 10_000) {
      const { job } = await this.host.status();
      if (job?.id === id && ['done', 'failed'].includes(job.state)) return job.result?.kind;
      await delay(120);
    }
  }
}

module.exports = { FavoriteTags };
