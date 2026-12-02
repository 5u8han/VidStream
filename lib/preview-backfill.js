'use strict';
const path = require('node:path');
const { sourceVersion } = require('./catalog');
const { previewFileName, videoPreviewRecipe } = require('./preview-recipe');
const { STORAGE_UNRESPONSIVE } = require('./scan-guard');

const PAGE_SIZE = 256;
const MIN_RETRY = 15 * 60_000;
const MAX_RETRY = 24 * 60 * 60_000;

class PreviewBackfill {
  constructor(cfg, db, cache, { onIssue = () => {} } = {}) {
    this.cfg = cfg;
    this.db = db;
    this.cache = cache;
    this.onIssue = onIssue;
    this.recipe = videoPreviewRecipe(cfg);
    this.stopped = false;
    this.restart = false;
    const sql = db.store.sql;
    sql.exec(`CREATE TABLE IF NOT EXISTS video_preview_backfill (
      item_id TEXT PRIMARY KEY, source_version TEXT NOT NULL, recipe TEXT NOT NULL,
      retry_at INTEGER, failures INTEGER NOT NULL
    )`);
    this.readPage = sql.prepare(`SELECT c.rowid, c.id, b.item_id AS receipt, b.retry_at
      FROM catalog c LEFT JOIN video_preview_backfill b ON b.item_id=c.id
        AND b.source_version=COALESCE(c.source_version, '') AND b.recipe=?
      WHERE c.rowid>? AND c.type='video'
      ORDER BY c.rowid LIMIT ?`);
    this.save = sql.prepare(`INSERT INTO video_preview_backfill VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(item_id) DO UPDATE SET source_version=excluded.source_version,
        recipe=excluded.recipe, retry_at=excluded.retry_at, failures=excluded.failures
      WHERE source_version<>excluded.source_version OR recipe<>excluded.recipe OR retry_at IS NOT excluded.retry_at`);
    this.receipt = sql.prepare(`SELECT retry_at, failures FROM video_preview_backfill
      WHERE item_id=? AND source_version=? AND recipe=?`);
  }

  current(item) {
    const record = this.db.get(item.id);
    return record?.id === item.id && sourceVersion(record) === sourceVersion(item);
  }

  complete(item) {
    if (this.current(item)) this.save.run(item.id, sourceVersion(item) || '', this.recipe, null, 0);
  }

  retryAt(item) {
    return this.receipt.get(item.id, sourceVersion(item) || '', this.recipe)?.retry_at || 0;
  }

  defer(item, error) {
    if (this.stopped || !this.current(item)) return Infinity;
    const version = sourceVersion(item) || '';
    const prior = this.receipt.get(item.id, version, this.recipe);
    if (prior?.retry_at === null) return Infinity;
    if (prior?.retry_at > Date.now()) return prior.retry_at;
    const failures = (prior?.failures || 0) + 1;
    const retryAt = Date.now() + Math.min(MAX_RETRY, MIN_RETRY * 2 ** (failures - 1));
    this.save.run(item.id, version, this.recipe, retryAt, failures);
    if (failures === 1) {
      const storage = error.status === 507 || ['ENOSPC', STORAGE_UNRESPONSIVE].includes(error.code);
      this.onIssue(storage ? { code: 'PREVIEW_BACKFILL_FAILED', stage: 'preview', message: error.message }
        : { code: 'SCAN_FILE_FAILED', path: item.relPath, stage: 'preview', message: error.message });
    }
    return retryAt;
  }

  wake(delay = 0) {
    if (this.stopped || this.cache.unsafe) return;
    if (this.work) this.restart = true;
    else if (!this.timer || Date.now() + delay < this.nextAt) this.schedule(delay);
  }

  schedule(delay) {
    clearTimeout(this.timer);
    this.nextAt = Date.now() + delay;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.run();
    }, delay);
    this.timer.unref();
  }

  run() {
    if (this.stopped || this.work) return;
    this.restart = false;
    this.work = this.pass().catch(error => {
      if (!this.stopped) this.onIssue({ code: 'PREVIEW_BACKFILL_FAILED', stage: 'preview', message: error.message });
      return Date.now() + MIN_RETRY;
    }).then(nextRetry => {
      this.work = null;
      if (this.stopped) return;
      if (this.restart) this.schedule(0);
      else if (Number.isFinite(nextRetry)) this.schedule(Math.max(0, nextRetry - Date.now()));
    });
  }

  async pass() {
    let cursor = 0;
    let nextRetry = Infinity;
    while (!this.stopped) {
      const rows = this.readPage.all(this.recipe, cursor, PAGE_SIZE);
      if (!rows.length) break;
      for (const row of rows) {
        if (this.stopped) break;
        if (row.receipt && row.retry_at === null) continue;
        const item = this.db.get(row.id);
        if (!item || (item.availability || 'available') !== 'available') continue;
        if (row.retry_at > Date.now()) {
          nextRetry = Math.min(nextRetry, row.retry_at);
          continue;
        }
        const file = path.join(this.cache.root, 'preview', previewFileName(item, this.cfg));
        try {
          await this.cache.withLease(file, () => this.cache.ensurePreview(file, item, { background: true }));
          if (!this.stopped) this.complete(item);
        } catch (error) {
          nextRetry = Math.min(nextRetry, this.defer(item, error));
          if (error.status === 507 || ['ENOSPC', STORAGE_UNRESPONSIVE].includes(error.code))
            return Math.min(nextRetry, Date.now() + MIN_RETRY);
        }
      }
      cursor = rows.at(-1).rowid;
      await new Promise(resolve => setImmediate(resolve));
    }
    return nextRetry;
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    return this.work;
  }
}

module.exports = { PreviewBackfill };
