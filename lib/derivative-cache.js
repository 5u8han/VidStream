'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { commitFile } = require('./durable-files');
const { processVideo } = require('./media-video');
const { resolveMediaSource } = require('./serve-file');
const { sourceVersion } = require('./catalog');
const { physicalPath, overlaps } = require('./cache-runtime');
const { filesystemCapacity } = require('./filesystem-capacity');
const { scanCommands } = require('./scan-command');
const { ScanGuard } = require('./scan-guard');
const { fileIdentity } = require('./scan-source');
const { previewStageTimeout } = require('./preview-recipe');
const { previewWorkOptions } = require('./work-coordinator');

const MIN_AGE = 30_000;
const MAX_RECENT = 65_536;
const MAX_REFILLS = 128;
const MAX_VISIBLE_PREPARATIONS = 4;
const MiB = 1024 ** 2;

function matchingSource(stat, item) {
  return stat.isFile() && stat.size === item.size && stat.mtime.toISOString() === item.mtime;
}

class DerivativeCache {
  constructor(cfg, db, coordinator, { log = () => {} } = {}) {
    this.root = path.resolve(cfg.cacheDir);
    this.limit = cfg.cacheSnapshotDir ? 0 : (cfg.cacheMaxBytes || 0);
    this.cfg = cfg;
    this.db = db;
    this.coordinator = coordinator;
    this.log = log;
    this.leases = new Map();
    this.recent = new Map();
    this.refills = new Map();
    this.preparing = new Set();
    this.builds = new Map();
    this.retryAfter = new Map();
    this.removing = new Map();
    this.stats = null;
    this.stopping = false;
    this.previewAbort = new AbortController();
    this.previewGuard = new ScanGuard(this.previewAbort.signal);
  }

  async validate() {
    const protectedPaths = await Promise.all([this.cfg.mediaDir, this.cfg.dataDir, this.cfg.originalsDir]
      .filter(Boolean).map(physicalPath));
    for (const kind of ['preview-timeline', 'preview', 'playback']) {
      const target = await physicalPath(path.join(this.root, kind));
      if (!protectedPaths.some(directory => overlaps(target, directory) || overlaps(directory, target))) continue;
      this.log('Preview cache generation and eviction disabled because the cache overlaps protected library storage.');
      this.unsafe = true;
      this.cfg.cacheMaxBytes = this.limit = 0;
      break;
    }
  }

  touch(file) {
    this.recent.delete(file);
    this.recent.set(file, Date.now());
    if (this.recent.size > MAX_RECENT) this.recent.delete(this.recent.keys().next().value);
  }

  async withLease(file, work, managed = this.limit) {
    if (!managed) return work();
    file = path.resolve(file);
    this.leases.set(file, (this.leases.get(file) || 0) + 1);
    this.touch(file);
    try {
      await this.removing.get(file);
      return await work();
    } finally {
      const count = this.leases.get(file);
      if (count === 1) this.leases.delete(file);
      else this.leases.set(file, count - 1);
      this.touch(file);
    }
  }

  start() {
    if (!this.limit || this.interval) return;
    this.interval = setInterval(() => this.sweep(), 60_000);
    this.interval.unref();
    this.sweep();
  }

  async stop() {
    this.stopping = true;
    this.previewAbort.abort();
    clearInterval(this.interval);
    await this.sweeping;
  }

  sweep() {
    if (!this.limit || this.stopping) return;
    if (this.sweeping) return this.sweeping;
    this.sweeping = this.prune()
      .catch(error => this.log('Preview cache cleanup failed: ' + error.message))
      .finally(() => { this.sweeping = null; });
    return this.sweeping;
  }

  async inventory(kind) {
    const directory = path.join(this.root, kind);
    let names;
    try {
      if (!(await fs.lstat(directory)).isDirectory() || await fs.realpath(directory) !== path.join(await fs.realpath(this.root), kind))
        return [];
      names = (await fs.readdir(directory, { withFileTypes: true })).filter(entry => entry.isFile())
        .map(entry => entry.name);
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
    const ready = new Set(names);
    const candidates = new Map();
    const pattern = kind === 'preview' ? /^[\w.-]+\.mp4$/u
      : kind === 'playback' ? /^[a-f0-9]{64}\.(?:mp4|json)$/ : /^[a-f0-9]{64}\.mp4$/;
    for (const name of names) {
      if (!pattern.test(name)) continue;
      if (kind === 'playback' && name.endsWith('.json') && ready.has(name.slice(0, -5) + '.mp4')) continue;
      candidates.set(name, kind === 'playback' ? name.replace(/\.\w+$/, '') : null);
    }
    const results = [];
    const entries = [...candidates];
    const statFile = file => fs.lstat(file).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    for (let at = 0; at < entries.length && !this.stopping; at += 32) {
      const batch = await Promise.all(entries.slice(at, at + 32).map(async ([name, compatibilityId]) => {
        const file = path.join(directory, name);
        const key = compatibilityId ? path.join(directory, compatibilityId + '.mp4') : file;
        const receipt = compatibilityId && file === key ? path.join(directory, compatibilityId + '.json') : null;
        const [stat, companion] = await Promise.all([statFile(file), receipt && statFile(receipt)]);
        if (!stat?.isFile()) return null;
        const files = [{ file, stat }];
        if (companion?.isFile()) files.push({ file: receipt, stat: companion });
        return { key, files, kind, at: Math.max(stat.atimeMs, stat.mtimeMs),
          bytes: files.reduce((total, entry) => total + entry.stat.size, 0) };
      }));
      results.push(...batch.filter(Boolean));
    }
    return results;
  }

  async prune() {
    if (!this.limit) return;
    const entries = (await Promise.all(['preview-timeline', 'preview', 'playback'].map(kind => this.inventory(kind)))).flat();
    const retained = await this.pruneEntries(entries, this.limit);
    this.stats = { bytes: retained.bytes, limitBytes: this.limit, checkedAt: new Date().toISOString() };
  }

  async pruneEntries(entries, limit) {
    const total = entries.reduce((sum, entry) => sum + entry.bytes, 0);
    let bytes = total;
    const removed = new Set();
    if (bytes > limit) {
      const cutoff = Date.now() - MIN_AGE;
      const lastUsed = entry => Math.max(entry.at, this.recent.get(entry.key) || 0);
      entries.sort((a, b) => Number(a.kind === 'playback') - Number(b.kind === 'playback') || lastUsed(a) - lastUsed(b));
      for (const entry of entries) {
        if (this.stopping || bytes <= limit * 0.9) break;
        if (lastUsed(entry) >= cutoff || this.leases.has(entry.key)) continue;
        const operation = this.remove(entry.files);
        this.removing.set(entry.key, operation);
        try {
          const freed = await operation;
          bytes -= freed;
          if (freed === entry.bytes) removed.add(entry);
          else if (freed) entry.bytes -= freed;
        } finally {
          this.removing.delete(entry.key);
        }
      }
    }
    if (removed.size) this.log('Preview cache removed ' + removed.size.toLocaleString() + ' old derivatives (' + (total - bytes).toLocaleString() + ' bytes).');
    return { bytes, entries: entries.filter(entry => !removed.has(entry)) };
  }

  async remove(files) {
    let removed = 0;
    for (const { file, stat } of files) {
      try {
        const current = await fs.lstat(file);
        if (!current.isFile() || current.dev !== stat.dev || current.ino !== stat.ino ||
            current.mtimeMs !== stat.mtimeMs || current.size !== stat.size) continue;
        await fs.unlink(file);
        removed += stat.size;
      } catch (error) {
        if (error.code !== 'ENOENT') this.log('Preview cache could not remove a derivative: ' + error.code);
      }
    }
    return removed;
  }

  preparePreview(file, item) {
    const backfill = this.cfg.previewBackfill;
    if (this.preparing.has(file)) return true;
    if (this.unsafe || this.stopping || this.preparing.size >= MAX_VISIBLE_PREPARATIONS ||
        backfill?.retryAt(item) > Date.now() || this.retryAfter.get(file) > Date.now()) return false;
    this.preparing.add(file);
    this.withLease(file, () => this.ensurePreview(file, item, { persistent: false }))
      .catch(error => { if (!this.stopping) backfill?.defer(item, error); })
      .finally(() => this.preparing.delete(file));
    return true;
  }

  async ensurePreview(file, item, { background = false, persistent = !background } = {}) {
    if (await this.ready(file)) return;
    if (this.unsafe || this.stopping ||
        ['offline', 'missing', 'archived', 'trashed'].includes(item.availability))
      throw Object.assign(Error('Preview source unavailable'), { status: 404 });
    const identity = 'cache-preview:' + file;
    const options = previewWorkOptions(item.duration, !background);
    const existing = this.refills.get(file);
    if (existing) {
      if (!background) this.coordinator.promote(identity, options.priority);
      return existing;
    }
    if (this.refills.size >= MAX_REFILLS || (this.retryAfter.get(file) || 0) > Date.now())
      throw Object.assign(Error('Preview temporarily unavailable'), { status: 503 });
    const restock = this.coordinator.run('preview', item.relPath, () => this.previewGuard.run(
      previewStageTimeout(item.duration, this.cfg), null, null, (signal, progress) =>
        scanCommands.run({ signal, progress }, () => this.buildPreview(file, item))), {
      ...options, ...(background ? { priority: 50 } : {}), persistent, path: item.relPath, identity
    });
    this.refills.set(file, restock);
    try { await restock; }
    catch (error) {
      this.retryAfter.delete(file);
      this.retryAfter.set(file, Date.now() + 5000);
      if (this.retryAfter.size > MAX_REFILLS) this.retryAfter.delete(this.retryAfter.keys().next().value);
      throw error;
    }
    finally { this.refills.delete(file); }
  }

  ready(file) {
    return fs.lstat(file).then(stat => stat.isFile() && stat.size > 0, () => false);
  }

  async buildPreview(file, item, { force = false } = {}) {
    if (this.unsafe) throw Error('Preview cache overlaps protected library storage');
    const existing = this.builds.get(file);
    if (existing) return existing;
    const work = this.writePreview(file, item, force);
    this.builds.set(file, work);
    try { await work; }
    finally { this.builds.delete(file); }
  }

  async writePreview(file, item, force) {
    if (!force && await this.ready(file)) return;
    const signal = scanCommands.getStore()?.signal;
    const directory = path.join(this.root, '.staging');
    await fs.mkdir(directory, { recursive: true });
    const { freeBytes } = await filesystemCapacity(directory);
    const reserve = BigInt(this.cfg.cacheSnapshotDir ? 128 * MiB : 1024 * MiB);
    if (freeBytes < reserve) throw Object.assign(Error('Preview cache needs free space'), { status: 507 });
    signal?.throwIfAborted();
    const source = await resolveMediaSource(this.cfg.mediaDir, item.relPath);
    const before = await fs.stat(source);
    if (!matchingSource(before, item) || (item.scanFileIdentity && item.scanFileIdentity !== fileIdentity(before)))
      throw Error('Preview source changed; scan its folder first');
    const temporary = path.join(directory, crypto.randomUUID() + '.mp4');
    try {
      await processVideo(source, { preview: () => temporary }, this.cfg, { stage: 'preview', previous: item });
      signal?.throwIfAborted();
      const after = await fs.stat(source);
      const current = this.db.get(item.id);
      if (!current || sourceVersion(current) !== sourceVersion(item) || !matchingSource(after, item) ||
          before.dev !== after.dev || before.ino !== after.ino || before.ctimeMs !== after.ctimeMs || !(await fs.stat(temporary)).size)
        throw Error('Preview source changed during encoding');
      await fs.mkdir(path.dirname(file), { recursive: true });
      signal?.throwIfAborted();
      await commitFile(temporary, file);
      if (!this.stopping) this.cfg.previewBackfill?.complete(item);
    } finally {
      await fs.rm(temporary, { force: true }).catch(() => {});
    }
  }
}

module.exports = { DerivativeCache };
