'use strict';
const { createHash } = require('node:crypto');
const { sourceVersion } = require('./catalog');

const CLIP_SECONDS = 5;
const SAMPLE_INTERVAL_SECONDS = 30;
const SHORT_SOURCE_SECONDS = 60;
const SHORT_PREVIEW_SECONDS = 30;
const RECIPE = 'video-highlight-v2';

function planPreview(rawDuration, maxSegments = 36) {
  const duration = Number(rawDuration);
  if (!Number.isFinite(duration) || duration <= 0) return [{ start: 0, duration: CLIP_SECONDS }];
  if (duration <= SHORT_SOURCE_SECONDS) return [{ start: 0, duration: Math.min(duration, SHORT_PREVIEW_SECONDS) }];
  const count = Math.max(2, Math.min(maxSegments, Math.floor(duration / SAMPLE_INTERVAL_SECONDS)));
  const offset = Math.min(10, duration * 0.10);
  const margin = Math.min(5, duration * 0.05);
  const step = Math.max(0, duration - offset - margin - CLIP_SECONDS) / (count - 1);
  return Array.from({ length: count }, (_, index) => ({
    start: Number((offset + index * step).toFixed(3)), duration: CLIP_SECONDS
  }));
}

function videoPreviewRecipe(cfg) {
  return JSON.stringify([RECIPE, cfg.videoPreviewMaxWidth, cfg.videoPreviewFps, cfg.previewMaxSegments, cfg.videoEncoder]);
}

function previewFrameRate(tech, cfg) {
  return Math.max(1, Math.min(cfg.videoPreviewFps || 60, tech?.frameRate || 30));
}

function previewFileName(item, cfg) {
  const revision = createHash('sha256').update(JSON.stringify([sourceVersion(item), videoPreviewRecipe(cfg)])).digest('hex').slice(0, 20);
  return item.id + '.' + revision + '.mp4';
}

function previewEncodeTimeout(duration, cfg) {
  const count = planPreview(duration, cfg.previewMaxSegments).length;
  return Math.max(180_000, 20_000 + count * 12_000);
}

function previewStageTimeout(duration, cfg) {
  const encode = previewEncodeTimeout(duration, cfg);
  return cfg.videoEncoder === 'qsv' ? 2 * encode + 15_000 : encode + 5_000;
}

module.exports = { planPreview, videoPreviewRecipe, previewFrameRate, previewFileName, previewEncodeTimeout, previewStageTimeout };
