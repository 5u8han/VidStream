'use strict';

const TYPES = ['scan', 'playback'];

class MediaRepairQueue {
  constructor(cfg, db, diagnostics, scanner, playback) {
    Object.assign(this, { cfg, db, diagnostics, scanner, playback });
    this.active = new Map();
    this.paused = db.store.setting('mediaRepairsPaused', false) === true;
    this.started = false;
    this.stopping = false;
    const sql = db.store.sql;
    this.add = sql.prepare('INSERT OR IGNORE INTO owner_repair_queue(issue_id,path,kind) VALUES (?,?,?)');
    this.lookup = sql.prepare('SELECT issue_id AS id FROM owner_repair_queue WHERE path=? AND kind=?');
    this.next = sql.prepare('SELECT issue_id AS id,path,kind FROM owner_repair_queue WHERE kind=? ORDER BY rowid LIMIT 1');
    this.count = sql.prepare('SELECT COUNT(*) AS count FROM owner_repair_queue');
  }

  status() {
    const running = this.active.size;
    return { paused: this.paused, running, queued: Math.max(0, this.count.get().count - running) };
  }

  setPaused(value) {
    this.db.store.setSetting('mediaRepairsPaused', value);
    this.paused = value;
    this.pump();
    return this.status();
  }

  progress(path, kind) {
    const row = this.lookup.get(path, kind);
    if (!row) return null;
    if (this.active.get(kind)?.id === row.id)
      return { id: row.id, state: 'running', message: 'Processing this repair. The worker is checking the file or preparing its output.' };
    return { id: row.id, state: 'queued', paused: this.paused, message: this.paused ? 'Queued until media repairs resume.' : 'Waiting for a repair worker.' };
  }

  enqueue(issue, kind) {
    this.add.run(issue.id, issue.path, kind);
    this.pump();
    return this.progress(issue.path, kind);
  }

  start() {
    this.started = true;
    this.pump();
  }

  pump() {
    if (!this.started || this.stopping || this.paused || this.retryTimer) return;
    for (const kind of TYPES) {
      if (this.active.has(kind)) continue;
      const job = this.next.get(kind);
      if (!job) continue;
      if (this.scanner.editing) {
        this.retryLater(1000);
        return;
      }
      this.active.set(kind, job);
      job.finished = Promise.resolve().then(() => this.run(job)).catch(error => {
        console.error('[stream] Could not save media repair result:', error.message);
        this.retryLater(5000);
      }).finally(() => {
        this.active.delete(kind);
        this.pump();
      });
    }
  }

  retryLater(ms) {
    if (this.retryTimer || this.stopping) return;
    this.retryTimer = setTimeout(() => { this.retryTimer = null; this.pump(); }, ms).unref();
  }

  async run(job) {
    let state, message;
    try {
      if (!this.scanner.canRepair(job.path)) throw Error('This source is outside the current media library or is archived.');
      if (job.kind === 'scan') {
        await this.scanner.repair(job.path);
        message = 'Preview and catalog entry rebuilt.';
      } else {
        const item = this.db.findByRelPath(job.path);
        if (item?.type !== 'video' || item.availability !== 'available') throw Error('The indexed video is unavailable.');
        await this.playback.retry(item);
        message = 'Compatible playback copy is ready.';
      }
      state = 'completed';
    } catch (error) {
      if (this.stopping || this.scanner.stopping) return;
      state = 'failed';
      message = String(error.message).split(this.cfg.mediaDir + '/').join('').slice(0, 400);
    }
    this.diagnostics.finishQueuedRepair(job, state, message);
  }

  stop() {
    this.stopping = true;
    clearTimeout(this.retryTimer);
    return Promise.allSettled(Array.from(this.active.values(), job => job.finished));
  }
}

module.exports = { MediaRepairQueue };
