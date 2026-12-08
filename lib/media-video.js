'use strict';
const { run, runImageMagick } = require('./exec');
const fs = require('node:fs/promises');
const path = require('node:path');
const { encodeH264 } = require('./video-encoder');
const { planPreview, previewEncodeTimeout, previewFrameRate } = require('./preview-recipe');
const { toCssColor } = require('./color');
const { detectFacesAndCats } = require('./vision-faces');
const { extractText } = require('./vision-ocr');
const { computeHash } = require('./vision-hash');
const { detectObjects } = require('./vision-objects');

async function probe(srcPath) {
  const { stdout } = await run('ffprobe', [
    '-v', 'error',
    '-print_format', 'json',
    '-show_format',
    '-show_streams',
    srcPath,
  ]);
  return JSON.parse(stdout);
}

function readRotation(videoStream) {
  if (!videoStream) return 0;
  const sideData = (videoStream.side_data_list || []).find(
    (d) => typeof d.rotation === 'number'
  );
  if (sideData) return ((sideData.rotation % 360) + 360) % 360;
  const tag = videoStream.tags && videoStream.tags.rotate;
  if (tag) return ((parseInt(tag, 10) % 360) + 360) % 360;
  return 0;
}

function parseFrameRate(raw) {
  if (!raw) return null;
  const m = String(raw).match(/^(\d+)\/(\d+)$/);
  if (!m) return null;
  const den = parseInt(m[2], 10);
  if (!den) return null;
  return Math.round((parseInt(m[1], 10) / den) * 100) / 100;
}

function readCreationTime(meta, videoStream) {
  const raw =
    (meta.format && meta.format.tags && meta.format.tags.creation_time) ||
    (videoStream && videoStream.tags && videoStream.tags.creation_time);
  if (!raw) return null;
  const t = Date.parse(raw);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

async function dominantColor(imagePath) {
  try {
    const { stdout } = await runImageMagick([
      imagePath,
      '-resize', '1x1!',
      '-format', '%[pixel:p{0,0}]',
      'info:',
    ]);
    return toCssColor(stdout.trim());
  } catch {
    return '#888888';
  }
}

async function makePosterSizes(srcPath, posterTime, pathFn, widths) {
  const sorted = [...widths].sort((a, b) => b - a);
  const made = sorted.map(width => ({ width, path: pathFn(width, '.jpg') }));
  const outputs = ['-y', '-ss', String(posterTime), '-threads', '2', '-i', srcPath];
  if (made.length > 1) {
    const splitLabels = made.map((_, i) => `[frame${i}]`).join('');
    const scales = made.map(({ width }, i) => `[frame${i}]scale='min(${width},iw)':-2[poster${i}]`);
    outputs.push('-filter_complex_threads', '1', '-filter_complex',
      `[0:V:0]split=${made.length}${splitLabels};${scales.join(';')}`);
  }
  for (const [index, { width, path }] of made.entries()) {
    if (made.length === 1) outputs.push('-map', '0:V:0', '-filter_threads', '1', '-vf', `scale='min(${width},iw)':-2`);
    else outputs.push('-map', `[poster${index}]`);
    outputs.push('-an', '-frames:v', '1', '-threads', '1', '-q:v', '3', path);
  }
  await run('ffmpeg', [...outputs, '-loglevel', 'error'], { timeout: 45_000 });
  return made;
}

const PREVIEW_INPUT_BATCH = 4;

function encodePreviewSegments(srcPath, output, segments, fps, cfg) {
  const args = ['-y', '-nostdin', '-loglevel', 'error'];
  for (const segment of segments) {
    args.push('-ss', String(segment.start), '-t', String(segment.duration),
      '-threads', '1', '-an', '-sn', '-dn', '-i', srcPath);
  }
  const maxWidth = cfg.videoPreviewMaxWidth || 640;
  const filters = `scale='max(2,trunc(min(${maxWidth},iw)/2)*2)':-2:flags=lanczos,fps=${fps}`;
  if (segments.length === 1) {
    args.push('-filter_threads', '1', '-map', '0:V:0', '-vf', filters);
  } else {
    const streams = segments.map((_, i) => `[leaf${i}]`);
    const chains = streams.map((label, i) =>
      `[${i}:V:0]settb=AVTB,setpts=PTS-STARTPTS,${filters}${label}`);
    chains.push(streams.join('') + `concat=n=${segments.length}:v=1:a=0[outv]`);
    args.push('-filter_complex_threads', '1', '-filter_complex', chains.join(';'), '-map', '[outv]');
  }
  return encodeH264(cfg, args, ['-an', '-movflags', '+faststart', output], {
    quality: 20, preset: 'fast', threads: 2, gop: 30, timeout: previewEncodeTimeout(segments.length * 30, cfg)
  });
}

async function makePreview(srcPath, output, duration, fps, cfg) {
  const segments = planPreview(duration, cfg.previewMaxSegments);
  if (segments.length <= PREVIEW_INPUT_BATCH)
    return encodePreviewSegments(srcPath, output, segments, fps, cfg);
  const directory = await fs.mkdtemp(path.join(path.dirname(output), '.preview-parts-'));
  try {
    const parts = [];
    for (let offset = 0; offset < segments.length; offset += PREVIEW_INPUT_BATCH) {
      const name = 'part-' + parts.length + '.mp4';
      await encodePreviewSegments(srcPath, path.join(directory, name),
        segments.slice(offset, offset + PREVIEW_INPUT_BATCH), fps, cfg);
      parts.push(name);
    }
    const manifest = path.join(directory, 'parts.txt');
    await fs.writeFile(manifest, parts.map(name => "file '" + name + "'").join('\n') + '\n');
    await run('ffmpeg', ['-y', '-nostdin', '-v', 'error', '-f', 'concat', '-safe', '1', '-i', manifest,
      '-map', '0:v:0', '-c', 'copy', '-an', '-movflags', '+faststart', output], { timeout: 60_000 });
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}

async function processVideo(srcPath, paths, cfg, { stage = 'all', previous = null } = {}) {
  if (stage === 'analysis') {
    const widths = [...cfg.posterSizes].sort((a, b) => b - a);
    const largest = paths.poster(widths[0], '.jpg');
    const smallest = paths.poster(widths[widths.length - 1], '.jpg');
    const [vision, ocrText, pHash, objects] = await Promise.all([
      detectFacesAndCats(largest, cfg), extractText(largest, cfg),
      computeHash(smallest, cfg), detectObjects(largest, cfg),
    ]);
    return { faceCount: vision.faceCount, hasFace: vision.hasFace === true,
      hasCat: vision.hasCat === true, ocrText, hasText: ocrText.length > 0, pHash, objects };
  }
  if (stage === 'preview') {
    const tech = { ...(previous?.tech || {}) };
    const previewFps = previewFrameRate(tech, cfg);
    if (!paths.previewExists) await makePreview(srcPath, paths.preview('.mp4'), previous?.duration, previewFps, cfg);
    tech.previewFrameRate = previewFps;
    return { tech };
  }
  const meta = await probe(srcPath);
  const videoStream = (meta.streams || []).find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const audioStream = (meta.streams || []).find((s) => s.codec_type === 'audio');
  const hasAudio = Boolean(audioStream);
  const duration = parseFloat(meta.format?.duration) || parseFloat(videoStream?.duration) || 0;
  const dateTaken = readCreationTime(meta, videoStream);

  let width = (videoStream && videoStream.width) || null;
  let height = (videoStream && videoStream.height) || null;
  const rotation = readRotation(videoStream);
  if ((rotation === 90 || rotation === 270) && width && height) {
    [width, height] = [height, width];
  }

  const tech = {
    videoCodec: (videoStream && videoStream.codec_name) || null,
    audioCodec: (audioStream && audioStream.codec_name) || null,
    frameRate: parseFrameRate(videoStream && videoStream.avg_frame_rate) || parseFrameRate(videoStream && videoStream.r_frame_rate),
    bitRate: parseInt(meta.format && meta.format.bit_rate, 10) || null,
    pixelFormat: videoStream?.pix_fmt || null,
    bitDepth: Number(videoStream?.bits_per_raw_sample) || (/10|12/.test(videoStream?.pix_fmt || '') ? Number((videoStream.pix_fmt.match(/(10|12)/) || [])[1]) : 8),
    colorSpace: videoStream?.color_space || null, colorTransfer: videoStream?.color_transfer || null,
    colorPrimaries: videoStream?.color_primaries || null, rotation,
    audioTracks: (meta.streams || []).filter(s => s.codec_type === 'audio').length,
    subtitleTracks: (meta.streams || []).filter(s => s.codec_type === 'subtitle').length,
    sampleAspectRatio: videoStream?.sample_aspect_ratio || null,
    frameRateMode: videoStream?.avg_frame_rate && videoStream?.r_frame_rate && videoStream.avg_frame_rate !== videoStream.r_frame_rate ? 'variable-or-uncertain' : 'nominal-constant',
  };

  const previewPath = paths.preview('.mp4');
  const posterTime = duration > 0.5 ? Math.min(1, duration * 0.1) : 0;
  const posterMade = await makePosterSizes(srcPath, posterTime, paths.poster, cfg.posterSizes);
  if (stage === 'basic') {
    return { type: 'video', width, height, dateTaken, tech,
      color: await dominantColor(posterMade[posterMade.length - 1].path),
      isAnimated: false, duration, hasAudio };
  }

  const previewFps = previewFrameRate(tech, cfg);
  tech.previewFrameRate = previewFps;
  await makePreview(srcPath, previewPath, duration, previewFps, cfg);

  const smallestPoster = posterMade[posterMade.length - 1];
  const largestPoster = posterMade[0];
  const color = await dominantColor(smallestPoster.path);

  const [vision, ocrText, pHash, objects] = await Promise.all([
    detectFacesAndCats(largestPoster.path, cfg),
    extractText(largestPoster.path, cfg),
    computeHash(smallestPoster.path, cfg),
    detectObjects(largestPoster.path, cfg),
  ]);

  return {
    type: 'video',
    width,
    height,
    dateTaken,
    tech,
    color,
    isAnimated: false,
    duration,
    hasAudio,
    faceCount: vision.faceCount,
    hasFace: vision.hasFace,
    hasCat: vision.hasCat,
    ocrText,
    hasText: ocrText.length > 0,
    pHash,
    objects,
  };
}

module.exports = { processVideo, makePreview };
