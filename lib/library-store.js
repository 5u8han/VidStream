'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const catalog = require('./catalog');
const { Recommendations } = require('./recommendations');

class LibraryStore {
  constructor(dir) {
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, 'library.sqlite');
    const existed = fs.existsSync(this.file) && fs.statSync(this.file).size > 0;
    this.sql = new DatabaseSync(this.file);
    const version = this.sql.prepare('PRAGMA user_version').get().user_version;
    if (version > 3) {
      this.sql.close();
      throw Error(
        'Library database is newer than this version of Stream. Upgrade Stream; do not reset the database.'
      );
    }
    this.sql.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;');
    if (existed && version < 3) {
      const backups = path.join(dir, 'migration-backups');
      fs.mkdirSync(backups, { recursive: true });
      this.migrationBackup = path.join(
        backups,
        'library-v' + version + '-' + Date.now() + '-' + catalog.identity() + '.sqlite'
      );
      this.sql.prepare('VACUUM INTO ?').run(this.migrationBackup);
    }
    this.sql.exec(`BEGIN;
      CREATE TABLE IF NOT EXISTS media_state (path TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, path TEXT NOT NULL, at TEXT NOT NULL, action TEXT NOT NULL, data TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS events_path ON events(path, id);
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS activity (
        event_key TEXT PRIMARY KEY, path TEXT NOT NULL, item_id TEXT NOT NULL,
        visitor TEXT NOT NULL, action TEXT NOT NULL, occurred_at TEXT NOT NULL,
        received_at TEXT NOT NULL, details TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS activity_path_time ON activity(path, received_at);
      CREATE INDEX IF NOT EXISTS activity_time ON activity(received_at);
      CREATE TABLE IF NOT EXISTS activity_totals (
        path TEXT PRIMARY KEY, opens INTEGER NOT NULL DEFAULT 0, clicks INTEGER NOT NULL DEFAULT 0,
        views INTEGER NOT NULL DEFAULT 0, hovers INTEGER NOT NULL DEFAULT 0, plays INTEGER NOT NULL DEFAULT 0,
        hover_seconds REAL NOT NULL DEFAULT 0, watch_seconds REAL NOT NULL DEFAULT 0,
        last_opened TEXT, last_position REAL NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS playback_positions (
        media_id TEXT PRIMARY KEY, source_version TEXT NOT NULL, position REAL NOT NULL, saved_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS enhancement_jobs (id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS enhancement_job_state ON enhancement_jobs(json_extract(data,'$.state'));
      CREATE INDEX IF NOT EXISTS enhancement_job_item ON enhancement_jobs(json_extract(data,'$.itemId'),json_extract(data,'$.sourceFingerprint'));
      `);
    const activityColumns = new Set(this.sql.prepare('PRAGMA table_info(activity_totals)').all().map(row => row.name));
    for (const [name, type] of Object.entries({ last_position: 'REAL', clicks: 'INTEGER', views: 'INTEGER', hover_seconds: 'REAL' })) {
      if (!activityColumns.has(name))
        this.sql.exec('ALTER TABLE activity_totals ADD COLUMN ' + name + ' ' + type + ' NOT NULL DEFAULT 0');
    }
    catalog.schema(this.sql);
    this.sql.exec('PRAGMA user_version=3; COMMIT;');
    this.read = this.sql.prepare('SELECT data FROM media_state WHERE path=?');
    this.write = this.sql.prepare(
      'INSERT INTO media_state(path,data) VALUES(?,?) ON CONFLICT(path) DO UPDATE SET data=excluded.data'
    );
    this.event = this.sql.prepare('INSERT INTO events(path,at,action,data) VALUES(?,?,?,?)');
    this.readHistory = this.sql.prepare('SELECT id,at,action,data FROM events WHERE path=? ORDER BY id DESC LIMIT 100');
    this.readVariants = this.sql.prepare('SELECT data FROM media_variants WHERE media_id=? ORDER BY rowid');
    this.recommendations = new Recommendations(this.sql);
    this.readActivity = this.sql.prepare(
      'SELECT opens,clicks,views,hovers,plays,hover_seconds,watch_seconds,last_opened,last_position FROM activity_totals WHERE path=?'
    );
    this.insertActivity = this.sql.prepare('INSERT OR IGNORE INTO activity VALUES(?,?,?,?,?,?,?,?)');
    this.incrementActivity = this.sql.prepare(`
      INSERT INTO activity_totals(path,opens,clicks,views,hovers,plays,hover_seconds,watch_seconds,last_opened,last_position)
      VALUES(?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(path) DO UPDATE SET opens=opens+excluded.opens, clicks=clicks+excluded.clicks,
        views=views+excluded.views, hovers=hovers+excluded.hovers, plays=plays+excluded.plays,
        hover_seconds=hover_seconds+excluded.hover_seconds, watch_seconds=watch_seconds+excluded.watch_seconds,
        last_opened=CASE WHEN excluded.last_opened IS NULL THEN last_opened ELSE MAX(COALESCE(last_opened,''),excluded.last_opened) END,
        last_position=CASE WHEN ? THEN excluded.last_position ELSE last_position END
    `);
    this.readPosition = this.sql.prepare('SELECT source_version,position FROM playback_positions WHERE media_id=?');
    this.writePosition = this.sql.prepare(`
      INSERT INTO playback_positions VALUES(?,?,?,?)
      ON CONFLICT(media_id) DO UPDATE SET source_version=excluded.source_version,
        position=excluded.position,saved_at=excluded.saved_at
      WHERE excluded.saved_at>=playback_positions.saved_at OR excluded.source_version<>playback_positions.source_version
    `);
  }
  key(item) {
    return item.relPath || item.id;
  }
  hydrate(item, { details = true } = {}) {
    const key = this.key(item);
    const saved = this.read.get(key);
    let data = saved && JSON.parse(saved.data);
    if (data && Object.hasOwn(data, 'removedSource')) {
      if (data.removedSource && data.removedSource === (item.sourceHash || catalog.sourceVersion(item))) {
        delete data.removedSource;
        this.write.run(key, JSON.stringify(data));
      } else {
        const retired = '//removed/' + (data.mediaId || catalog.identity()) + '/' + key;
        for (const table of ['media_state', 'events', 'activity', 'activity_totals'])
          this.sql.prepare('UPDATE ' + table + ' SET path=? WHERE path=?').run(retired, key);
        data = null;
      }
    }
    if (data) {
      Object.assign(item, data);
      if (!item.mediaId) {
        item.mediaId = catalog.identity();
        this.write.run(key, JSON.stringify({ ...data, mediaId: item.mediaId }));
      }
    } else {
      const initial = {
        favorite: !!item.favorite,
        pinned: !!item.pinned,
        bookmarked: !!item.bookmarked,
        guest: item.guest === true,
        addedAt: item.addedAt || new Date().toISOString(),
        mediaId: item.mediaId || catalog.identity()
      };
      this.write.run(key, JSON.stringify(initial));
      Object.assign(item, initial);
    }
    if (details) {
      item.history = this.history(item);
      item.variants = this.variants(item);
      item.activity = this.activityStats(item);
    }
    return item;
  }
  update(item, changes, action = 'preferences') {
    const key = this.key(item);
    const existing = this.read.get(key);
    const data = { ...(existing ? JSON.parse(existing.data) : {}), ...changes };
    this.sql.exec('BEGIN IMMEDIATE');
    try {
      this.write.run(key, JSON.stringify(data));
      this.event.run(key, new Date().toISOString(), action, JSON.stringify(changes));
      if (
        item.mediaId &&
        this.sql.prepare('SELECT 1 FROM catalog WHERE media_id=?').get(item.mediaId)
      )
        this.saveCatalog({ ...item, ...data }, item);
      this.sql.exec('COMMIT');
    } catch (err) {
      this.sql.exec('ROLLBACK');
      throw err;
    }
    Object.assign(item, data);
    item.history = this.history(item);
    return item;
  }
  record(item, action, data) {
    this.event.run(this.key(item), new Date().toISOString(), action, JSON.stringify(data));
    item.history = this.history(item);
  }
  history(item) {
    return this.readHistory.all(this.key(item))
      .map((e) => ({ ...e, data: JSON.parse(e.data) }));
  }
  setting(key, fallback = null) {
    const row = this.sql.prepare('SELECT value FROM settings WHERE key=?').get(key);
    return row ? JSON.parse(row.value) : fallback;
  }
  setSetting(key, value) {
    this.sql
      .prepare(
        'INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value'
      )
      .run(key, JSON.stringify(value));
  }
  track(item, event) {
    return this.trackBatch([{ item, event }]) > 0;
  }
  trackBatch(batch) {
    const received = new Date().toISOString();
    const changed = new Set();
    let inserted = 0;
    this.sql.exec('BEGIN IMMEDIATE');
    try {
      for (const { item, event } of batch) {
        const key = this.key(item);
        const { action, details = {} } = event;
        const result = this.insertActivity.run(
          event.id, key, item.id, event.visitor, action, event.at, received, JSON.stringify(details)
        );
        if (!result.changes) continue;
        this.incrementActivity.run(
          key, Number(action === 'open'), Number(action === 'click'), Number(action === 'view'),
          Number(action === 'hover'), Number(action === 'play'),
          action === 'hover-time' ? details.seconds : 0,
          action === 'watch' ? details.seconds : 0,
          action === 'open' ? event.at : null, details.position || 0,
          Number(['watch', 'seek', 'pause', 'ended'].includes(action) && details.position !== undefined)
        );
        changed.add(item);
        inserted++;
      }
      this.sql.exec('COMMIT');
    } catch (error) {
      this.sql.exec('ROLLBACK');
      throw error;
    }
    for (const item of changed) item.activity = this.activityStats(item);
    return inserted;
  }
  activityStats(item) {
    const row = this.readActivity.get(this.key(item)) || {
      opens: 0,
      clicks: 0,
      views: 0,
      hovers: 0,
      plays: 0,
      hover_seconds: 0,
      watch_seconds: 0,
      last_opened: null,
      last_position: 0
    };
    return { ...row, position: row.last_position };
  }
  playbackPosition(item) {
    const saved = this.readPosition.get(item.mediaId || item.id);
    if (saved) return saved.source_version === String(catalog.sourceVersion(item) || '') ? saved.position : 0;
    return item.activity?.position || 0;
  }
  savePlaybackPosition(item, position, at) {
    this.writePosition.run(item.mediaId || item.id, String(catalog.sourceVersion(item) || ''), position, at);
    item.resumePosition = this.playbackPosition(item);
  }
  activityPage(before = null, limit = 100, mediaPath = null) {
    const rows = this.sql
      .prepare(
        `SELECT rowid AS cursor,* FROM activity WHERE (? IS NULL OR rowid<?)
      AND (? IS NULL OR path=?) ORDER BY rowid DESC LIMIT ?`
      )
      .all(before, before, mediaPath, mediaPath, limit);
    return {
      events: rows.map((row) => ({ ...row, details: JSON.parse(row.details) })),
      next: rows.length === limit ? rows[rows.length - 1].cursor : null
    };
  }
  saveJob(job) {
    if (job.itemId && !job.sourceVersion) {
      const item = this.sql
        .prepare('SELECT data FROM catalog WHERE id=? OR media_id=? LIMIT 1')
        .get(job.itemId, job.itemId);
      if (item) {
        const current = JSON.parse(item.data);
        if (job.sourceFingerprint === current.fingerprint) {
          job.sourceVersion = current.sourceVersion || catalog.sourceVersion(current);
          job.mediaId = current.mediaId;
        }
      }
    }
    this.sql
      .prepare(
        'INSERT INTO enhancement_jobs VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data'
      )
      .run(job.id, JSON.stringify(job));
  }
  job(id) {
    const row = this.sql.prepare('SELECT data FROM enhancement_jobs WHERE id=?').get(id);
    return row ? JSON.parse(row.data) : null;
  }
  nextJob() {
    const row = this.sql
      .prepare(
        "SELECT data FROM enhancement_jobs WHERE json_extract(data,'$.state') IN ('queued','running') ORDER BY rowid LIMIT 1"
      )
      .get();
    return row ? JSON.parse(row.data) : null;
  }
  matchingJob(item, options) {
    const rows = this.sql
      .prepare(
        "SELECT data FROM enhancement_jobs WHERE (json_extract(data,'$.itemId')=? OR json_extract(data,'$.mediaId')=?) AND json_extract(data,'$.state')!='cancelled' ORDER BY rowid DESC"
      )
      .all(item.id, item.mediaId || '');
    return (
      rows
        .map((row) => JSON.parse(row.data))
        .find(
          (job) =>
            JSON.stringify(job.options) === JSON.stringify(options) && this.jobMatches(item, job)
        ) || null
    );
  }
  jobMatches(item, job) {
    return job.sourceVersion && catalog.sourceVersion(item)
      ? job.sourceVersion === catalog.sourceVersion(item)
      : catalog.sourceVersion({ fingerprint: job.sourceFingerprint }) ===
          catalog.sourceVersion(item);
  }
  jobPage(item = null, offset = 0, limit = 50) {
    const where = item ? " WHERE json_extract(data,'$.itemId')=?" : '',
      params = item ? [item] : [];
    const total = this.sql
      .prepare('SELECT COUNT(*) AS count FROM enhancement_jobs' + where)
      .get(...params).count;
    const jobs = this.sql
      .prepare(
        'SELECT data FROM enhancement_jobs' + where + ' ORDER BY rowid DESC LIMIT ? OFFSET ?'
      )
      .all(...params, limit, offset)
      .map((r) => JSON.parse(r.data));
    return {
      jobs,
      total,
      offset,
      nextOffset: offset + jobs.length < total ? offset + jobs.length : null
    };
  }
  jobs() {
    return this.sql
      .prepare('SELECT data FROM enhancement_jobs ORDER BY rowid DESC')
      .all()
      .map((r) => JSON.parse(r.data));
  }
  saveCatalog(item, previous) {
    catalog.save(this.sql, item);
    this.recommendations.changed(previous, item);
    this.catalogRevision = (this.catalogRevision || 0) + 1;
  }
  removeCatalog(item) {
    this.sql.exec('BEGIN IMMEDIATE');
    try {
      this.sql.prepare("UPDATE media_state SET data=json_set(data,'$.removedSource',?) WHERE path=?")
        .run(item.sourceHash || catalog.sourceVersion(item), this.key(item));
      this.sql.prepare('DELETE FROM catalog WHERE id=?').run(item.id);
      this.sql.exec('COMMIT');
    } catch (error) {
      this.sql.exec('ROLLBACK');
      throw error;
    }
    this.recommendations.changed(item, null);
    this.catalogRevision = (this.catalogRevision || 0) + 1;
  }
  *catalogItems(mediaFolders = null) {
    const scope = catalog.mediaRange(mediaFolders);
    const rows = this.sql.prepare('SELECT c.data FROM catalog c WHERE (' + scope.sql + ') AND ' + catalog.SOURCE_PATH_FILTER);
    for (const row of rows.iterate(...scope.values)) yield JSON.parse(row.data);
  }
  saveVariant(item, variant) {
    if (!item.mediaId) this.hydrate(item);
    if (!variant || typeof variant.id !== 'string' || !variant.id)
      throw Error('Variant needs an identifier');
    this.sql
      .prepare('INSERT OR REPLACE INTO media_variants VALUES(?,?,?)')
      .run(item.mediaId, variant.id, JSON.stringify(variant));
    item.variants = this.variants(item);
    return variant;
  }
  variants(item) {
    return item.mediaId
      ? this.readVariants.all(item.mediaId).map((row) => JSON.parse(row.data))
      : [];
  }
  removeVariant(item, id) {
    this.sql.prepare('DELETE FROM media_variants WHERE media_id=? AND id=?').run(item.mediaId, id);
    item.variants = this.variants(item);
  }
  catalogPage(options) {
    const select = catalog.selection(options);
    if (options.sort === 'recommended')
      return this.recommendations.page(select, options);
    const count = options.includeTotal === false ? null : this.sql.prepare(select.countSql).get(...select.countValues).count;
    const knownCursor = options.cursor && (!select.nextPageSql || this.sql
      .prepare('SELECT 1 FROM catalog WHERE id=?').get(options.cursor));
    const rows = knownCursor && select.nextPageSql
      ? this.sql.prepare(select.nextPageSql).all(...select.nextPageValues, options.cursor, options.limit + 1)
      : knownCursor
      ? this.sql.prepare('WITH selected AS MATERIALIZED (' + select.sql + ') ' +
          'SELECT id FROM selected WHERE position>COALESCE((SELECT position FROM selected WHERE id=?),0) ORDER BY position LIMIT ?')
        .all(...select.values, options.cursor, options.limit + 1)
      : this.sql.prepare(select.firstPageSql).all(...select.firstPageValues, options.limit + 1);
    const more = rows.length > options.limit;
    const ids = rows.slice(0, options.limit).map((row) => row.id);
    return { ids, total: count, nextCursor: more ? ids[ids.length - 1] : null };
  }
  catalogNeighbors(id, options) {
    const select = catalog.selection(options);
    if (options.sort === 'recommended')
      return this.recommendations.neighbors(select, options, id);
    const radius = options.carousel ? 12 : 1;
    const rows = this.sql.prepare(`
      WITH selected AS MATERIALIZED (${select.sql}), anchor AS (
        SELECT max(position) FILTER (WHERE id=?) AS center, count(*) AS total FROM selected
      )
      SELECT near.id, near.position, anchor.center, anchor.total FROM anchor
      LEFT JOIN selected AS near ON near.position BETWEEN anchor.center-? AND anchor.center+?
      ORDER BY near.position
    `).all(...select.values, id, radius, radius);
    const { center, total } = rows[0];
    if (center === null) return { index: -1, total, prev: null, next: null };
    return {
      index: center - 1,
      total,
      prev: rows.find(row => row.position === center - 1)?.id || null,
      next: rows.find(row => row.position === center + 1)?.id || null,
      ...(options.carousel ? {
        nearby: rows.filter(row => row.position !== center).map(row => ({ id: row.id, index: row.position - 1 }))
      } : {})
    };
  }
  close() {
    this.sql.close();
  }
}
module.exports = { LibraryStore };
