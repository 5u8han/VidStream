'use strict';

const { isVisible, VISIBLE_MEDIA_FILTER } = require('./catalog');

const MAX_SNAPSHOTS = 4;

const rank = `
  WITH interests AS MATERIALIZED (
    SELECT c.rowid AS media_row, c.album, a.last_opened,
      min(18.0, a.watch_seconds / 6.0) + min(16, 4 * a.views) +
      min(4, a.opens) + min(2.0, a.clicks * 0.5) + min(2.0, a.hover_seconds / 5.0) AS strength
    FROM activity_totals a CROSS JOIN catalog c ON c.rel_path = a.path
    WHERE ${VISIBLE_MEDIA_FILTER}
  ), folders AS MATERIALIZED (
    SELECT album, min(8.0, sum(strength) / 4.0) AS affinity
    FROM interests WHERE album <> '' GROUP BY album
  )
  INSERT INTO recommendation_rank(slot, position, media_row)
  SELECT ?, row_number() OVER (ORDER BY
    (CASE WHEN c.favorite OR c.bookmarked OR c.pinned THEN 16 ELSE 0 END +
     coalesce(i.strength, 0) + coalesce(f.affinity, 0)) DESC,
     i.last_opened DESC, c.date_key DESC, c.id ASC),
    c.rowid
  FROM catalog c
  LEFT JOIN interests i ON i.media_row = c.rowid
  LEFT JOIN folders f ON f.album = c.album`;

class Recommendations {
  constructor(sql) {
    this.sql = sql;
    this.snapshots = new Map();
    this.sql.exec(`
      CREATE TEMP TABLE recommendation_rank (
        slot INTEGER NOT NULL, position INTEGER NOT NULL, media_row INTEGER NOT NULL,
        PRIMARY KEY(slot, position), UNIQUE(slot, media_row)
      ) WITHOUT ROWID`);
    this.locate = sql.prepare(`
      SELECT position FROM recommendation_rank
      WHERE slot=? AND media_row=(SELECT rowid FROM catalog WHERE id=?)`);
    this.window = sql.prepare(`
      SELECT c.id, r.position FROM recommendation_rank r
      CROSS JOIN catalog c ON c.rowid=r.media_row
      WHERE r.slot=? AND r.position>=? ORDER BY r.position LIMIT ?`);
  }

  changed(previous, item) {
    if (!this.snapshots.size) return;
    if (!previous) {
      for (const snapshot of this.snapshots.values()) snapshot.additions = true;
      return;
    }
    const removed = !item || previous.id !== item.id || previous.relPath !== item.relPath ||
      isVisible(previous) !== isVisible(item);
    const differs = key => previous[key] !== item[key];
    for (const snapshot of this.snapshots.values()) {
      const filter = snapshot.filters;
      if (removed || (filter.type && differs('type')) || (filter.album && differs('album')) ||
          (filter.creator && differs('creator')) || (filter.resolution && (differs('width') || differs('height'))) ||
          ((filter.dateFrom || filter.dateTo) && ['dateTaken', 'mtime', 'addedAt'].some(differs)) ||
          (filter.has && ['favorite', 'bookmarked', 'pinned', 'hasFace', 'hasCat', 'hasText', 'objects'].some(differs)) ||
          (filter.q && ['filename', 'album', 'creatorAlias', 'ocrText', 'objects'].some(differs))) {
        snapshot.invalid = true;
      }
    }
  }

  snapshot(select, options, firstPage = false) {
    const key = JSON.stringify([options.seed || '', select.where, select.values]);
    const cached = this.snapshots.get(key);
    if (cached && !cached.invalid && !(firstPage && (!options.seed || cached.additions))) {
      this.snapshots.delete(key);
      this.snapshots.set(key, cached);
      return cached;
    }
    const evicted = cached ? key : this.snapshots.size >= MAX_SNAPSHOTS ? this.snapshots.keys().next().value : null;
    const slot = this.snapshots.get(evicted)?.slot ?? this.snapshots.size;
    this.sql.exec('BEGIN');
    let total;
    try {
      if (evicted !== null) this.sql.prepare('DELETE FROM recommendation_rank WHERE slot=?').run(slot);
      total = this.sql.prepare(rank + select.where).run(slot, ...select.values).changes;
      this.sql.exec('COMMIT');
    } catch (error) {
      this.sql.exec('ROLLBACK');
      throw error;
    }
    const snapshot = { slot, total, filters: options };
    this.snapshots.delete(evicted);
    this.snapshots.set(key, snapshot);
    return snapshot;
  }

  page(select, options) {
    const { slot, total } = this.snapshot(select, options, !options.cursor);
    const after = options.cursor ? this.locate.get(slot, options.cursor)?.position || 0 : 0;
    const ids = this.window.all(slot, after + 1, options.limit).map(row => row.id);
    return {
      ids,
      total: options.includeTotal === false ? null : total,
      nextCursor: after + ids.length < total ? ids.at(-1) : null
    };
  }

  neighbors(select, options, id) {
    const { slot, total } = this.snapshot(select, options);
    const position = this.locate.get(slot, id)?.position;
    if (position === undefined) return { index: -1, total, prev: null, next: null };
    const radius = options.carousel ? 12 : 1;
    const first = Math.max(1, position - radius);
    const rows = this.window.all(slot, first, position + radius - first + 1);
    return {
      index: position - 1,
      total,
      prev: rows[position - first - 1]?.id || null,
      next: rows[position - first + 1]?.id || null,
      ...(options.carousel ? {
        nearby: rows.filter(row => row.position !== position).map(row => ({ id: row.id, index: row.position - 1 }))
      } : {})
    };
  }
}

module.exports = { Recommendations };
