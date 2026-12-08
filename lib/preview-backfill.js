'use strict';
const path = require('node:path');
const { sourceVersion } = require('./catalog');
const { previewFileName, videoPreviewRecipe } = require('./preview-recipe');
const { STORAGE_UNRESPONSIVE } = require('./scan-guard');

const PAGE_SIZE = 64;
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
    this.progress = null;
    this.runningPass = false;
    const sql = db.store.sql;
    sql.exec(`CREATE TABLE IF NOT EXISTS video_preview_backfill (
      item_id TEXT PRIMARY KEY, source_version TEXT NOT NULL, recipe TEXT NOT NULL,
      retry_at INTEGER, failures INTEGER NOT NULL
    )`);
    const page = `SELECT c.rel_path, c.id, b.item_id AS receipt, b.retry_at
      FROM catalog c LEFT JOIN video_preview_backfill b ON b.item_id=c.id
        AND b.source_version=COALESCE(c.source_version, '') AND b.recipe=?
      WHERE c.type='video' AND c.rel_path>?`;
    this.readPage = sql.prepare(page + ' AND c.rel_path<? ORDER BY c.rel_path LIMIT ?');
    this.readRootPage = sql.prepare(page + " AND instr(c.rel_path,'/')=0 ORDER BY c.rel_path LIMIT ?");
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
    if (prior?.retry_at > Date.now()) return prior.retry_at;
    const failures = (prior?.failures || 0) + 1;
    const retryAt = Date.now() + Math.min(MAX_RETRY, MIN_RETRY * 2 ** (failures - 1));
    this.save.run(item.id, version, this.recipe, retryAt, failures);
    if (failures === 1) {
      const storage = error.status === 507 || ['ENOSPC', STORAGE_UNRESPONSIVE].includes(error.code);
      this.onIssue(storage ? { code: 'PREVIEW_BACKFILL_FAILED', path: item.relPath, stage: 'preview', message: error.message }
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

  status() {
    const concurrency = this.cache.coordinator?.capacity?.[this.cache.coordinator.preset] || 1;
    const progress = this.progress || {};
    return {
      phase: this.stopped ? 'stopped' : this.runningPass ? 'preparing' : this.timer ? 'waiting' : 'idle',
      running: this.runningPass,
      startedAt: progress.startedAt || null,
      totalVideos: progress.totalVideos || 0,
      checked: progress.checked || 0,
      prepared: progress.prepared || 0,
      reused: progress.reused || 0,
      deferred: progress.deferred || 0,
      failed: progress.failed || 0,
      active: progress.active || 0,
      remaining: Math.max(0, (progress.totalVideos || 0) - (progress.checked || 0)),
      concurrency,
      nextRetryAt: this.timer ? new Date(this.nextAt).toISOString() : null,
    };
  }

  async pass() {
    this.runningPass = true;
    try { return await this.preparePass(); }
    finally { this.runningPass = false; }
  }

  async preparePass() {
    let nextRetry = Infinity;
    const progress = this.progress = {
      startedAt: new Date().toISOString(), totalVideos: 0, checked: 0, prepared: 0,
      reused: 0, deferred: 0, failed: 0, active: 0,
    };
    const names = new Set(this.db.mediaFolders || []);
    let visited = 0;
    for (const item of this.db.items.values()) {
      if (item.type === 'video' && (item.availability || 'available') === 'available') {
        progress.totalVideos++;
        const separator = item.relPath.indexOf('/');
        names.add(separator < 0 ? '' : item.relPath.slice(0, separator));
      }
      if (++visited % 4096 === 0) await new Promise(resolve => setImmediate(resolve));
      if (this.stopped) return nextRetry;
    }
    const groups = [...names].map(name => ({ name, cursor: name ? name + '/' : '', rows: [], index: 0 }));
    let nextGroup = 0;
    let storageFull = false;
    const take = () => {
      while (groups.length) {
        nextGroup %= groups.length;
        const group = groups[nextGroup];
        if (group.index === group.rows.length) {
          group.rows = group.name
            ? this.readPage.all(this.recipe, group.cursor, group.name + '0', PAGE_SIZE)
            : this.readRootPage.all(this.recipe, group.cursor, PAGE_SIZE);
          group.index = 0;
          if (!group.rows.length) {
            groups.splice(nextGroup, 1);
            continue;
          }
          group.cursor = group.rows.at(-1).rel_path;
        }
        nextGroup++;
        return group.rows[group.index++];
      }
      return null;
    };
    const worker = async () => {
      while (!this.stopped && !storageFull) {
        const row = take();
        if (!row) break;
        const item = this.db.get(row.id);
        if (!item || (item.availability || 'available') !== 'available') continue;
        progress.checked++;
        if (row.retry_at > Date.now()) {
          progress.deferred++;
          nextRetry = Math.min(nextRetry, row.retry_at);
          continue;
        }
        const file = path.join(this.cache.root, 'preview', previewFileName(item, this.cfg));
        // Managed caches refill evicted previews on demand instead of cycling through the whole library.
        if (row.receipt && row.retry_at === null) {
          if (await this.cache.ready(file)) { progress.reused++; continue; }
          if (this.cache.limit) { progress.deferred++; continue; }
        }
        progress.active++;
        try {
          await this.cache.withLease(file, () => this.cache.ensurePreview(file, item, { background: true }));
          if (!this.stopped) {
            this.complete(item);
            progress.prepared++;
          }
        } catch (error) {
          progress.failed++;
          nextRetry = Math.min(nextRetry, this.defer(item, error));
          if (error.status === 507 || error.code === 'ENOSPC') {
            storageFull = true;
            nextRetry = Math.min(nextRetry, Date.now() + MIN_RETRY);
          }
        } finally { progress.active--; }
        await new Promise(resolve => setImmediate(resolve));
      }
    };
    const coordinator = this.cache.coordinator;
    const concurrency = Math.max(1, Math.min(128, coordinator?.capacity?.[coordinator.preset] || 1));
    await Promise.all(Array.from({ length: concurrency }, worker));
    return nextRetry;
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    return this.work;
  }
}

module.exports = { PreviewBackfill };
