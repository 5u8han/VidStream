'use strict';

const { resourceLimits } = require('./hardware-limits');
const MiB = 1024 ** 2;
const GiB = 1024 * MiB;
const MAX_ENTRIES = 65_536;

function mediaMemoryBudget(cfg, { effectiveMemoryBytes } = resourceLimits()) {
  const available = Math.max(0, effectiveMemoryBytes - (cfg.cacheRamBudgetBytes || 0));
  const requested = cfg.mediaCacheRamMiB == null
    ? Math.min(8 * GiB, Math.floor(available / 4))
    : cfg.mediaCacheRamMiB * MiB;
  return Math.floor(Math.max(0, Math.min(requested, available / 2, available - GiB)) / MiB) * MiB;
}

class MediaMemoryCache {
  constructor(limit, availableMemory = process.availableMemory) {
    this.limit = limit;
    this.availableMemory = availableMemory;
    this.reserve = Math.max(128 * MiB, Math.min(GiB, Math.floor(limit / 4)));
    this.blocks = new Map();
    this.bytes = 0;
    this.hits = 0;
    this.pressured = false;
    if (limit) this.timer = setInterval(() => this.checkPressure(), 1000).unref();
  }

  checkPressure() {
    if (!this.limit) return;
    const free = this.availableMemory();
    this.pressured = free < this.reserve;
    if (this.pressured)
      this.trim(Math.max(0, this.bytes - (this.reserve - free) - 64 * MiB));
  }

  trim(limit) {
    for (const key of this.blocks.keys()) {
      if (this.bytes <= limit && this.blocks.size <= MAX_ENTRIES) break;
      const block = this.blocks.get(key);
      this.blocks.delete(key);
      this.bytes -= block.length;
    }
  }

  get(key, length) {
    if (!this.limit) return null;
    const block = this.blocks.get(key);
    if (block?.length !== length) return null;
    this.blocks.delete(key);
    this.blocks.set(key, block);
    this.hits++;
    return block;
  }

  canStore(bytes) {
    return this.limit > 0 && !this.pressured && bytes > 0 && bytes <= this.limit;
  }

  remember(key, block) {
    if (!this.canStore(block.length) || this.blocks.has(key)) return;
    this.blocks.set(key, block);
    this.bytes += block.length;
    this.trim(this.limit);
  }

  status() {
    return { bytes: this.bytes, limitBytes: this.limit, hits: this.hits, memoryPressure: this.pressured };
  }

  stop() {
    clearInterval(this.timer);
    this.blocks.clear();
    this.bytes = 0;
  }
}

module.exports = { MediaMemoryCache, mediaMemoryBudget };
