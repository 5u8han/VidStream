'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { loadConfig } = require('../lib/config');
const { Db } = require('../lib/db');
const { Scanner } = require('../lib/scanner');
const { WorkCoordinator, previewWorkOptions } = require('../lib/work-coordinator');
const { DerivativeCache } = require('../lib/derivative-cache');
const { PreviewBackfill } = require('../lib/preview-backfill');
const { previewFileName, planPreview } = require('../lib/preview-recipe');
const { run } = require('../lib/exec');
const { scanCommands } = require('../lib/scan-command');
const { mediaHandler } = require('../lib/handlers/media');
const { setSessionCookie } = require('../lib/auth');

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'vidstream-preview-folders-'));
  let db, scanner, cache, backfill, coordinator;
  try {
    const cfg = Object.assign(loadConfig(root), {
      mediaDir: path.join(root, 'media'), cacheDir: path.join(root, 'cache'),
      dataDir: path.join(root, 'data'), originalsDir: path.join(root, 'originals'),
      mediaFolders: ['first', 'second', 'third'], processingConcurrency: 3,
      posterSizes: [128], videoPreviewMaxWidth: 160, videoPreviewFps: 12,
      videoEncoder: 'software', cacheMaxBytes: 0, cacheSnapshotDir: '',
      enableFaceDetection: false, enablePetDetection: false, enableOcr: false,
      enableObjectDetection: false, enableDuplicateDetection: false,
    });
    const fixtures = [
      ['first', 'a.mp4', 12], ['first', 'b.mp4', 45], ['first', 'c.mp4', 75],
      ['first', 'd.mp4', 270], ['second', 'a.mp4', 31],
      ['second', 'b.mp4', 14], ['third', 'a.mp4', 125],
    ];
    for (const [folder, name, duration] of fixtures) {
      const directory = path.join(cfg.mediaDir, folder);
      await fs.mkdir(directory, { recursive: true });
      await run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `testsrc2=s=160x96:r=12:d=${duration}`,
        '-c:v', 'libx264', '-threads', '1', '-preset', 'ultrafast', path.join(directory, name)], { timeout: 30_000 });
    }
    db = new Db(path.join(cfg.cacheDir, 'index.json'), cfg.dataDir, { mediaFolders: cfg.mediaFolders });
    coordinator = new WorkCoordinator(db.store, { scanWorkers: 3 });
    coordinator.setPreset('process');
    cache = cfg.derivativeCache = new DerivativeCache(cfg, db, coordinator);
    await cache.validate();
    const issues = [];
    backfill = cfg.previewBackfill = new PreviewBackfill(cfg, db, cache, { onIssue: issue => issues.push(issue) });
    scanner = new Scanner(cfg, db, { coordinator });
    await scanner.scan();
    assert.equal(db.count(), fixtures.length);
    assert.equal(scanner.status().lastScan.status, 'success');
    assert.deepEqual(previewWorkOptions(7200), { priority: 20, heavy: false });
    const actualEnsure = cache.ensurePreview.bind(cache);
    const calls = [];
    let active = 0, peak = 0;
    cache.ensurePreview = async (file, item, options) => {
      calls.push(item.relPath);
      peak = Math.max(peak, ++active);
      try { return await actualEnsure(file, item, options); }
      finally { active--; }
    };
    await backfill.pass();
    assert.deepEqual(new Set(calls.slice(0, 3).map(name => name.split('/')[0])), new Set(cfg.mediaFolders));
    assert.equal(peak, 3, 'configured background concurrency was not used');
    assert.equal(backfill.status().prepared, fixtures.length);
    assert.equal(backfill.status().remaining, 0);
    const byPath = new Map([...db.items.values()].map(item => [item.relPath, item]));
    const artifact = item => path.join(cfg.cacheDir, 'preview', previewFileName(item, cfg));
    for (const [folder, name, duration] of fixtures) {
      const item = byPath.get(folder + '/' + name);
      assert.equal(item.duration, duration);
      const { stdout } = await run('ffprobe', ['-v', 'error', '-of', 'json', '-show_format', '-show_streams', artifact(item)]);
      const result = JSON.parse(stdout);
      const seconds = planPreview(duration, cfg.previewMaxSegments).reduce((sum, segment) => sum + segment.duration, 0);
      assert(Math.abs(Number(result.format.duration) - seconds) < .15);
      assert.equal(result.streams.length, 1);
      assert.equal(result.streams[0].codec_name, 'h264');
      assert.equal(result.streams[0].r_frame_rate, '12/1');
    }
    calls.length = 0;
    await backfill.pass();
    assert.equal(calls.length, 0, 'warm catalog should not reopen original media');
    assert.equal(backfill.status().reused, fixtures.length);
    const missing = byPath.get('first/b.mp4');
    await fs.rm(artifact(missing));
    await backfill.pass();
    assert.deepEqual(calls, ['first/b.mp4']);
    assert(await cache.ready(artifact(missing)), 'missing completed output was not repaired');
    const bad = byPath.get('first/a.mp4'), later = byPath.get('third/a.mp4');
    await Promise.all([fs.rm(artifact(bad)), fs.rm(artifact(later))]);
    cache.ensurePreview = (file, item, options) => item.id === bad.id
      ? Promise.reject(Object.assign(Error('Synthetic disconnected source'), { code: 'SCAN_STORAGE_UNRESPONSIVE' }))
      : actualEnsure(file, item, options);
    const retryAt = await backfill.pass();
    assert(retryAt > Date.now());
    assert(await cache.ready(artifact(later)), 'one source failure blocked a later mounted folder');
    assert.equal(issues.length, 1);
    assert.equal(issues[0].path, bad.relPath);
    assert.equal(backfill.status().failed, 1);
    assert.equal(backfill.status().prepared, 1);
    cache.ensurePreview = actualEnsure;
    backfill.save.run(bad.id, bad.sourceVersion, backfill.recipe, 0, 1);
    await backfill.pass();
    assert(await cache.ready(artifact(bad)));
    const interrupted = byPath.get('first/d.mp4');
    await fs.rm(artifact(interrupted));
    const abort = new AbortController();
    await assert.rejects(scanCommands.run({ signal: abort.signal, progress: command => {
      if (command === 'ffmpeg') setImmediate(() => abort.abort(Error('Synthetic interrupted encoder')));
    } }, () => cache.buildPreview(artifact(interrupted), interrupted)), /Synthetic interrupted encoder/);
    assert(!await cache.ready(artifact(interrupted)), 'partial preview was published');
    const prepare = cache.preparePreview.bind(cache);
    let requested = false;
    cache.preparePreview = () => { requested = true; return true; };
    cache.ensurePreview = () => { assert.fail('ready-only request waited for an encode'); };
    cfg.adminPassword = 'synthetic-fixture-only';
    let cookie;
    setSessionCookie({ setHeader(name, value) { cookie = value.split(';')[0]; } }, cfg, { headers: {} });
    const req = { method: 'GET', url: '/media/' + interrupted.id + '/preview?requireReady=1', headers: { cookie } };
    const response = { destroyed: false, writeHead(status, headers) { this.status = status; this.headers = headers; }, end() {} };
    await mediaHandler(cfg, db)(req, response, { id: interrupted.id, variant: 'preview' });
    assert.equal(response.status, 503);
    assert.equal(response.headers['Retry-After'], '2');
    assert(requested);
    cache.preparePreview = prepare;
    cache.ensurePreview = actualEnsure;
    await backfill.pass();
    assert(await cache.ready(artifact(interrupted)), 'interrupted preview required a new scan to recover');
    assert.deepEqual(await fs.readdir(path.join(cfg.cacheDir, '.staging')), []);
    console.log('Three mounted folders, short and stitched previews, concurrent workers, warm reuse, missing/interrupted-cache recovery, ready-only requests and failure isolation passed.');
  } finally {
    scanner?.stopWatching();
    await backfill?.stop();
    await cache?.stop();
    await coordinator?.stop();
    db?.store.close();
    await fs.rm(root, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
