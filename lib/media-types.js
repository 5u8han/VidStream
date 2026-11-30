'use strict';
const { PORTABLE_STORAGE_DIRECTORY } = require('./catalog');

const PHOTO_EXTS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.heic', '.heif', '.tiff', '.tif', '.bmp']);
const VIDEO_EXTS = new Set(['.mp4', '.mov', '.webm', '.mkv', '.m4v', '.avi']);
const IGNORED_FILES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini', '.nomedia']);

function classify(ext) {
  const e = ext.toLowerCase();
  if (PHOTO_EXTS.has(e)) return 'photo';
  if (VIDEO_EXTS.has(e)) return 'video';
  return null;
}

function ignoreEntry(name) { return name.startsWith('.') || name === PORTABLE_STORAGE_DIRECTORY; }

module.exports = { PHOTO_EXTS, VIDEO_EXTS, IGNORED_FILES, classify, ignoreEntry };
