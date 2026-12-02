'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { run } = require('../lib/exec');
const { makePreview } = require('../lib/media-video');
const { DerivativeCache } = require('../lib/derivative-cache');
const { planPreview, previewFileName, previewEncodeTimeout } = require('../lib/preview-recipe');

async function inspect(file) {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', file]);
  return JSON.parse(stdout);
}

async function main() {
  assert.deepEqual(planPreview(12.25), [{ start: 0, duration: 12.25 }]);
  assert.deepEqual(planPreview(30), [{ start: 0, duration: 30 }]);
  assert.deepEqual(planPreview(31), [{ start: 0, duration: 30 }]);
  assert.deepEqual(planPreview(60), [{ start: 0, duration: 30 }]);
  assert.deepEqual(planPreview(61), [{ start: 6.1, duration: 5 }, { start: 52.95, duration: 5 }]);
  assert.equal(planPreview(89).length, 2);
  assert.equal(planPreview(90).length, 3);
  const long = planPreview(7200);
  assert.equal(long.length, 36);
  assert.equal(long[0].start, 10);
  assert.equal(long.at(-1).start + 5, 7195);
  assert.equal(planPreview(240, 3).length, 3);
  assert(previewEncodeTimeout(7200, { previewMaxSegments: 36 }) > previewEncodeTimeout(30, {}));
  assert.notEqual(previewFileName({ id: 'x', sourceVersion: 'one' }, { videoPreviewMaxWidth: 480 }),
    previewFileName({ id: 'x', sourceVersion: 'one' }, { videoPreviewMaxWidth: 1280 }));
  assert.notEqual(previewFileName({ id: 'x', sourceVersion: 'one' }, { previewMaxSegments: 12 }),
    previewFileName({ id: 'x', sourceVersion: 'two' }, { previewMaxSegments: 12 }));
  const cache = new DerivativeCache({ cacheDir: os.tmpdir() });
  const now = Date.now(), evicted = [];
  cache.remove = async files => { evicted.push(files[0]); return 50; };
  const entries = [
    { kind: 'playback', key: 'compat', at: now - 120_000, bytes: 50, files: ['compat'] },
    { kind: 'preview', key: 'newer-preview', at: now - 40_000, bytes: 50, files: ['newer-preview'] },
    { kind: 'preview', key: 'older-preview', at: now - 60_000, bytes: 50, files: ['older-preview'] }
  ];
  await cache.pruneEntries(entries, 115);
  assert.deepEqual(evicted, ['older-preview']);

  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'vidstream-highlights-'));
  try {
    const source = path.join(folder, 'source.mp4');
    await run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=320x180:r=24:d=6',
      '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24:duration=55',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=61',
      '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0[out]', '-map', '[out]', '-map', '2:a',
      '-c:v', 'libx264', '-threads', '2', '-preset', 'ultrafast', '-c:a', 'aac', source], { timeout: 30_000 });
    const cfg = { videoPreviewMaxWidth: 1280, previewMaxSegments: 36, videoEncoder: 'software' };
    for (const duration of [12.25, 30, 45, 60, 61]) {
      const output = path.join(folder, 'preview-' + duration + '.mp4');
      await makePreview(source, output, duration, 24, cfg);
      const meta = await inspect(output);
      const expected = duration <= 60 ? Math.min(duration, 30) : 10;
      assert(Math.abs(Number(meta.format.duration) - expected) < .12, JSON.stringify(meta.format));
      assert.equal(meta.streams.length, 1);
      assert.equal(meta.streams[0].codec_name, 'h264');
      assert.equal(meta.streams[0].width, 320);
      assert.equal(meta.streams[0].pix_fmt, 'yuv420p');
      assert.equal(meta.streams[0].r_frame_rate, '24/1');
      const { stdout } = await run('ffmpeg', ['-v', 'error', '-i', output,
        '-vf', 'scale=1:1,format=gray', '-frames:v', '1', '-f', 'rawvideo', 'pipe:1'], { encoding: 'buffer' });
      assert.equal(stdout.length, 1);
      assert(duration <= 60 ? stdout[0] < 4 : stdout[0] > 12, 'opening image did not match the requested source offset');
    }
    const feature = path.join(folder, 'feature.mp4');
    const reel = path.join(folder, 'capped-preview.mp4');
    await run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=160x90:r=12:d=1110',
      '-vf', "drawbox=color=white:t=fill:enable='lt(mod(t,30),15)'", '-c:v', 'libx264',
      '-threads', '2', '-preset', 'ultrafast', feature], { timeout: 60_000 });
    const began = performance.now();
    await makePreview(feature, reel, 1110, 12, { ...cfg, videoEncoder: 'qsv', qsvDevice: path.join(folder, 'no-device') });
    const encoded = await inspect(reel);
    assert.equal(Number(encoded.format.duration), 180);
    assert.equal(encoded.streams[0].r_frame_rate, '12/1');
    const { stdout: samples } = await run('ffmpeg', ['-v', 'error', '-i', reel, '-vf',
      "select='eq(mod(n,60),6)',scale=1:1,format=gray", '-fps_mode', 'passthrough', '-f', 'rawvideo', 'pipe:1'],
    { encoding: 'buffer', timeout: 30_000 });
    const timestamps = planPreview(1110);
    assert.equal(samples.length, timestamps.length);
    timestamps.forEach(({ start }, index) => {
      const frameTime = (Math.ceil(start * 12) + 6) / 12;
      assert.equal(samples[index] > 128, frameTime % 30 < 15, 'Wrong source content in segment ' + (index + 1));
    });
    console.log('36-sample encode and missing-device QSV fallback: ' +
      Math.round(performance.now() - began) + ' ms including probe and frame validation.');

    const hdSource = path.join(folder, 'full-hd.mp4');
    await run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=12:d=1',
      '-c:v', 'libx264', '-threads', '2', '-preset', 'ultrafast', hdSource], { timeout: 30_000 });
    for (const width of [1280, 1920]) {
      const output = path.join(folder, width + '.mp4');
      await makePreview(hdSource, output, 1, 12, { ...cfg, videoPreviewMaxWidth: width });
      const { streams: [video] } = await inspect(output);
      assert.equal(video.width, width);
      assert.equal(video.height, width * 9 / 16);
    }
  } finally {
    await fs.rm(folder, { recursive: true, force: true });
  }
  console.log('Preview sampling, recipe invalidation, muted encoding, width cap, source FPS and logo skipping passed.');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
