'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { fork } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const { folders, resolveFolder } = require('./folder-collections');
const { isAdmin, hasSameOrigin } = require('./auth');
const { readJsonBody } = require('./body');
const { ignoreEntry } = require('./media-types');
const { sendJson } = require('./handlers/api');

const results = new Set(['unindexed', 'failed', 'catalogIssue', 'catalogOnly', 'unverified', 'unsupported', 'unreadable']);
const problem = (text, status = 400) => Object.assign(Error(text), { status });

function csvCell(value) {
  const raw = String(value);
  return '"' + (/^[\s]*[=+@-]|^[\t\r\n]/.test(raw) ? "'" : '') + raw.replace(/"/g, '""') + '"';
}

class QuickInventory {
  constructor(cfg, db, onIssue) {
    this.cfg = cfg;
    this.db = db;
    this.file = path.join(cfg.dataDir, 'quick-inventory.sqlite');
    this.onIssue = onIssue;
    this.snapshot = null;
    this.job = null;
    this.error = '';
    this.followup = null;
    this.stopping = false;
    this.loadSnapshot();
  }

  loadSnapshot() {
    if (fs.existsSync(this.file)) {
      let sql;
      try {
        sql = new DatabaseSync(this.file, { readOnly: true });
        const row = sql.prepare('SELECT data FROM snapshot WHERE id=1').get();
        this.snapshot = row ? JSON.parse(row.data) : null;
      } catch (error) { this.error = 'Could not read the previous inventory: ' + (error.code || error.message); }
      finally { sql?.close(); }
    }
  }

  scope(id) {
    const chosen = resolveFolder(this.db, id);
    if (chosen?.path.split('/').some(ignoreEntry)) throw problem('Choose a visible media folder.');
    return { id: chosen?.id || '', name: chosen?.name || 'All configured media', roots: chosen ? [chosen.path] : [...(this.db.mediaFolders ?? [''])].sort() };
  }

  matches() {
    if (!this.snapshot) return false;
    const saved = this.snapshot.scope;
    try { return JSON.stringify(this.scope(saved.id).roots) === JSON.stringify(saved.roots); }
    catch { return false; }
  }

  state() {
    const compatible = this.matches();
    return { job: this.job, error: this.error, snapshot: this.snapshot, compatible,
      folders: folders(this.db).filter(folder => !folder.path.split('/').some(ignoreEntry)).map(({ id, name }) => ({ id, name })) };
  }

  afterScan(scan) {
    if (this.stopping || !['success', 'partial'].includes(scan.status)) return;
    const scope = this.job?.scope || this.snapshot?.scope;
    if (!scope || !scope.roots.some(root => !scan.folder || !root || root === scan.folder ||
      root.startsWith(scan.folder + '/') || scan.folder.startsWith(root + '/'))) return;
    const last = { at: scan.at, status: scan.status, folder: scan.folder };
    if (this.worker) { this.followup = last; return; }
    if (this.matches()) {
      try { this.start('compare', scope.id, last); }
      catch (error) { this.error = error.message; }
    }
  }

  start(action, id = '', afterScan = null) {
    if (this.stopping || this.worker) throw problem('An inventory operation is already active or the server is stopping.', 409);
    if (action === 'compare' && (!this.matches() || id !== this.snapshot.scope.id))
      throw problem('Capture the selected folders before comparing.', 409);
    const scope = action === 'compare' ? this.snapshot.scope : this.scope(id);
    if (!scope.roots.length) throw problem('Mount a media folder before taking an inventory.');
    const child = fork(path.join(__dirname, 'inventory-worker.js'), [], { stdio: ['ignore','ignore','ignore','ipc'], execArgv: [] });
    this.worker = child;
    this.error = '';
    this.job = { action, scope, startedAt: new Date().toISOString(), phase: 'Starting', files: 0, path: '' };
    let outcome, stopped = '', lastActivity = Date.now();
    const timer = setInterval(() => {
      if (!stopped && this.job.phase === 'Reading directory names' && Date.now() - lastActivity > 120000) {
        stopped = 'No inventory progress for two minutes. Check the media connection and available local disk space.';
        child.kill('SIGKILL');
      }
    }, 10000);
    timer.unref();
    this.cancel = () => {
      stopped = this.snapshot ? 'Canceled. The last saved inventory is available.' : 'Canceled. Choose Count files to capture an inventory.';
      this.followup = null;
      this.job.phase = 'Canceling';
      child.kill('SIGKILL');
    };
    child.on('message', message => {
      lastActivity = Date.now();
      if (message.progress && !stopped) Object.assign(this.job, message.progress);
      if (message.snapshot || message.error) outcome = message;
    });
    child.on('error', error => { outcome = { error: error.message }; });
    child.once('close', () => {
      clearInterval(timer);
      this.worker = this.cancel = this.job = null;
      if (outcome?.snapshot) this.snapshot = outcome.snapshot;
      else this.loadSnapshot();
      this.error = stopped || outcome?.error || (!outcome?.snapshot ? 'Inventory worker exited before completion.' : '');
      if (this.error && !this.stopping && !this.error.startsWith('Canceled.'))
        this.onIssue({ code: 'INVENTORY_FAILED', level: 'warn', message: this.error });
      else if (!this.error && action === 'capture' && this.snapshot.total.unreadable)
        this.onIssue({ code: 'INVENTORY_UNREADABLE', level: 'warn', message: this.snapshot.total.unreadable + ' directories could not be inventoried. View Quick inventory for their paths.' });
      const pending = this.followup;
      this.followup = null;
      if (pending) this.afterScan(pending);
    });
    child.send({ action, scope, mediaDir: this.cfg.mediaDir, file: this.file, catalog: this.db.store.file, afterScan });
  }

  stop() {
    this.stopping = true;
    if (!this.worker) return Promise.resolve();
    const child = this.worker;
    return new Promise(resolve => {
      const timer = setTimeout(resolve, 3000);
      child.once('close', () => { clearTimeout(timer); resolve(); });
      this.cancel();
    });
  }

  handlers() {
    const owner = (req, res) => {
      if (!isAdmin(req, this.cfg)) { sendJson(res, 403, { error: 'Owner sign-in required.' }); return false; }
      if (req.method === 'POST' && (!hasSameOrigin(req, this.cfg) || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || ''))) {
        sendJson(res, 403, { error: 'Use the inventory controls on this server.' }); return false;
      }
      return true;
    };
    return {
      status: (req, res) => { if (owner(req, res)) sendJson(res, 200, this.state()); },
      control: async (req, res) => {
        if (!owner(req, res)) return;
        try {
          const body = await readJsonBody(req, 16384);
          if (!body || typeof body !== 'object') throw problem('Choose an inventory operation.');
          if (body.action === 'cancel') this.cancel?.();
          else if (['capture','compare'].includes(body.action)) this.start(body.action, body.folder || '');
          else throw problem('Unknown inventory operation.');
          sendJson(res, 202, this.state());
        } catch (error) { sendJson(res, error.status || 500, { error: error.message }); }
      },
      files: async (req, res) => {
        if (!owner(req, res)) return;
        const params = new URL(req.url, 'http://localhost').searchParams;
        const result = params.get('result') || 'unindexed';
        if (!results.has(result)) return sendJson(res, 400, { error: 'Choose an inventory result.' });
        if (!this.snapshot || !this.matches()) return sendJson(res, 409, { error: 'Capture the currently mounted folders first.' });
        let sql;
        try {
          sql = new DatabaseSync(this.file, { readOnly: true });
          sql.exec('BEGIN');
          const meta = JSON.parse(sql.prepare('SELECT data FROM snapshot WHERE id=1').get().data);
          if (params.get('revision') !== meta.comparedAt || JSON.stringify(this.scope(meta.scope.id).roots) !== JSON.stringify(meta.scope.roots))
            return sendJson(res, 409, { error: 'Inventory changed. Open its latest results.' });
          const root = params.get('root');
          if (root !== null && !meta.scope.roots.includes(root)) return sendJson(res, 400, { error: 'Unknown inventory folder.' });
          const condition = root === null ? '' : ' AND root=?';
          const extra = root === null ? [] : [root];
          const csv = params.get('format') === 'csv';
          let after = csv ? null : params.get('after');
          if (after && after.length > 16384) return sendJson(res, 400, { error: 'Invalid inventory cursor.' });
          const query = sql.prepare('SELECT path,root,kind,result,detail FROM entries WHERE result=?' + condition + ' AND path>=? ORDER BY path LIMIT ?');
          if (csv) {
            res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control':'no-store',
              'Content-Disposition': 'attachment; filename="vidstream-inventory-' + result + '.csv"' });
            res.write('\uFEFF"Relative path","Library root","Type","Result","Detail"\r\n');
          }
          while (!res.destroyed) {
            const limit = csv ? 256 : 60;
            const list = query.all(result, ...extra, after || '', limit + 1);
            const next = list.length > limit ? list.pop().path : null;
            if (!csv) return sendJson(res, 200, { rows: list, next });
            const lines = list.map(row => [row.path, row.root, row.kind, row.result, row.detail].map(csvCell).join(',') + '\r\n').join('');
            if (lines && !res.write(lines)) await new Promise(resolve => {
              const resume = () => { res.off('drain', resume); res.off('close', resume); resolve(); };
              res.once('drain', resume); res.once('close', resume);
            });
            if (next === null) break;
            after = next;
            await new Promise(resolve => setImmediate(resolve));
          }
          if (!res.destroyed) res.end();
        } catch (error) {
          if (!res.headersSent) throw error;
          res.destroy();
        } finally { sql?.close(); }
      },
    };
  }
}

module.exports = { QuickInventory };
