'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { classify, ignoreEntry, IGNORED_FILES } = require('./media-types');
const { SOURCE_PATH_FILTER } = require('./catalog');

const now = () => new Date().toISOString();
const blank = () => ({ directories: 0, files: 0, photos: 0, videos: 0, unsupported: 0, excluded: 0, unreadable: 0,
  indexed: 0, unindexed: 0, failed: 0, catalogIssue: 0, catalogOnly: 0, unverified: 0 });

function walk(sql, config, rows, pulse) {
  sql.exec('DELETE FROM entries; CREATE TEMP TABLE todo (id INTEGER PRIMARY KEY, root TEXT, directory TEXT)');
  const enqueue = sql.prepare('INSERT INTO todo(root,directory) VALUES(?,?)');
  const next = sql.prepare('SELECT * FROM todo WHERE id>? ORDER BY id LIMIT 1');
  const insert = sql.prepare('INSERT INTO entries(path,root,kind,result,detail) VALUES(?,?,?,?,?)');
  const failed = (base, rel, reason) => {
    rows.get(base).unreadable++;
    insert.run(rel, base, 'directory', 'unreadable', reason);
  };
  for (const base of config.scope.roots) enqueue.run(base, base);
  let cursor = 0, current;
  while ((current = next.get(cursor))) {
    cursor = current.id;
    const { root, directory } = current;
    const counts = rows.get(root);
    pulse('Reading directory names', directory);
    let handle;
    try {
      const full = path.join(config.mediaDir, directory);
      // Also check ancestors of a shortcut that may have become a symlink since setup.
      if (directory === root && root) {
        let ancestor = config.mediaDir;
        for (const segment of root.split('/')) {
          ancestor = path.join(ancestor, segment);
          if (!fs.lstatSync(ancestor).isDirectory()) throw Object.assign(Error(), { code: 'NOT_DIRECTORY' });
        }
      }
      if (fs.realpathSync(full) !== path.join(config.realMediaDir, directory)) throw Object.assign(Error(), { code: 'LINK_CHANGED' });
      handle = fs.opendirSync(full, { bufferSize: 256 });
    } catch (error) { failed(root, directory, error.code || 'OPEN_FAILED'); continue; }
    counts.directories++;
    try {
      while (true) {
        let entry;
        try { entry = handle.readSync(); }
        catch (error) { failed(root, directory, error.code || 'READ_FAILED'); break; }
        if (!entry) break;
        pulse('Reading directory names', directory);
        const name = entry.name;
        if (ignoreEntry(name) || (!entry.isDirectory() && (!entry.isFile() || IGNORED_FILES.has(name.toLowerCase())))) {
          counts.excluded++;
          continue;
        }
        const relative = directory ? directory + '/' + name : name;
        if (entry.isDirectory()) enqueue.run(root, relative);
        else {
          const kind = classify(path.extname(name)) || 'unsupported';
          counts.files++;
          counts[kind === 'photo' ? 'photos' : kind === 'video' ? 'videos' : 'unsupported']++;
          insert.run(relative, root, kind, kind === 'unsupported' ? kind : 'unindexed', '');
        }
      }
    } finally { handle.closeSync(); }
  }
}

function compare(sql, config, rows, pulse) {
  const catalog = new DatabaseSync(config.catalog, { readOnly: true });
  pulse('Comparing the catalog', '');
  sql.exec(`CREATE TEMP TABLE catalog_match(path TEXT PRIMARY KEY, result TEXT NOT NULL, detail TEXT NOT NULL, available INTEGER NOT NULL) WITHOUT ROWID;
    CREATE TEMP TABLE import_failure(path TEXT PRIMARY KEY) WITHOUT ROWID`);
  const saveMatch = sql.prepare('INSERT INTO catalog_match VALUES(?,?,?,?)');
  const saveFailure = sql.prepare('INSERT OR IGNORE INTO import_failure VALUES(?)');
  const comparedAt = now();
  try {
    catalog.exec('PRAGMA busy_timeout=3000; BEGIN');
    for (const root of config.scope.roots) {
      const where = root ? ' AND c.rel_path>=? AND c.rel_path<?' : '';
      const range = root ? [root + '/', root + '0'] : [];
      const records = catalog.prepare(`SELECT c.rel_path, json_extract(c.data,'$.availability') AS availability,
        json_extract(c.data,'$.processing.error') AS error FROM catalog c WHERE ${SOURCE_PATH_FILTER} ${where}`);
      for (const record of records.iterate(...range)) {
        pulse('Comparing the catalog', root);
        const available = !record.availability || record.availability === 'available';
        const issue = available ? record.error ? 'Processing error' : '' : record.availability;
        saveMatch.run(record.rel_path, issue ? 'catalogIssue' : 'indexed', issue, Number(available));
      }
      const diagnosticRange = root ? ' AND d.path>=? AND d.path<?' : '';
      const failures = catalog.prepare(`SELECT d.path FROM diagnostic_issues d WHERE d.code='SCAN_FILE_FAILED' AND d.path IS NOT NULL ${diagnosticRange}`);
      for (const entry of failures.iterate(...range)) {
        pulse('Matching import failures', root);
        saveFailure.run(entry.path);
      }
    }
  } finally { catalog.close(); }

  pulse('Updating saved results', '', true);
  sql.exec(`UPDATE entries AS e SET result=m.result,detail=m.detail FROM catalog_match AS m
      WHERE e.path=m.path AND e.kind IN ('photo','video') AND (e.result<>m.result OR e.detail<>m.detail);
    UPDATE entries AS e SET result='failed',detail='Recorded import failure'
      WHERE kind IN ('photo','video') AND result<>'failed'
      AND EXISTS(SELECT 1 FROM import_failure WHERE path=e.path) AND NOT EXISTS(SELECT 1 FROM catalog_match WHERE path=e.path);
    UPDATE entries AS e SET result='unindexed',detail='' WHERE kind IN ('photo','video') AND result<>'unindexed'
      AND NOT EXISTS(SELECT 1 FROM catalog_match WHERE path=e.path) AND NOT EXISTS(SELECT 1 FROM import_failure WHERE path=e.path);
    DELETE FROM entries AS e WHERE kind='extra' AND NOT EXISTS(SELECT 1 FROM catalog_match WHERE path=e.path AND available=1)`);
  for (const root of config.scope.roots) {
    const extraRange = root ? ' AND m.path>=? AND m.path<?' : '';
    const range = root ? [root + '/', root + '0'] : [];
    sql.prepare(`INSERT INTO entries(path,root,kind,result,detail)
      SELECT m.path,?,'extra','catalogOnly','' FROM catalog_match m WHERE m.available=1 ${extraRange}
      AND NOT EXISTS(SELECT 1 FROM entries e WHERE e.path=m.path)`).run(root, ...range);
    for (const key of ['indexed','unindexed','failed','catalogIssue','catalogOnly','unverified']) rows.get(root)[key] = 0;
  }
  const markChildren = sql.prepare(`UPDATE entries SET result='unverified',detail='Parent directory could not be fully inventoried'
    WHERE result='catalogOnly' AND root=? AND path>=? AND path<?`);
  const markRoot = sql.prepare(`UPDATE entries SET result='unverified',detail='Media root could not be fully inventoried'
    WHERE result='catalogOnly' AND root=?`);
  // The prefix range stops at the '/' boundary, so a failure in A never masks a sibling named AB.
  for (const directory of sql.prepare("SELECT root,path FROM entries WHERE result='unreadable'").iterate()) {
    if (directory.path) markChildren.run(directory.root, directory.path + '/', directory.path + '0');
    else markRoot.run(directory.root);
  }
  for (const entry of sql.prepare("SELECT root,result,count(*) AS n FROM entries WHERE kind NOT IN ('unsupported','directory') GROUP BY root,result").iterate())
    rows.get(entry.root)[entry.result] = entry.n;
  return comparedAt;
}

function run(config) {
  const sql = new DatabaseSync(config.file);
  let lastProgress = 0, lastPhase, rows = new Map();
  function pulse(phase, location, force = false) {
    if (!force && lastPhase === phase && Date.now() - lastProgress < 800) return;
    lastPhase = phase;
    lastProgress = Date.now();
    const seen = [...rows.values()].reduce((sum, row) => sum + row.files, 0);
    process.send({ progress: { phase, path: location, files: seen } });
  }
  try {
    sql.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=3000; PRAGMA temp_store=FILE;
      CREATE TABLE IF NOT EXISTS snapshot(id INTEGER PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS entries(path TEXT PRIMARY KEY,root TEXT NOT NULL, kind TEXT NOT NULL,result TEXT NOT NULL,detail TEXT NOT NULL) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS inventory_results ON entries(result,path);
      CREATE INDEX IF NOT EXISTS inventory_root_results ON entries(root,result,path);
      BEGIN IMMEDIATE`);
    let snapshot;
    if (config.action === 'capture') {
      rows = new Map(config.scope.roots.map(root => [root, blank()]));
      snapshot = { capturedAt: now(), scope: config.scope };
      // A missing mount root is reported as unreadable by the walk itself.
      pulse('Reading directory names', config.scope.roots[0]);
      try { config.realMediaDir = fs.realpathSync(config.mediaDir); } catch { config.realMediaDir = config.mediaDir; }
      pulse('Preparing the baseline', '');
      walk(sql, config, rows, pulse);
      snapshot.finishedAt = now();
    } else {
      snapshot = JSON.parse(sql.prepare('SELECT data FROM snapshot WHERE id=1').get().data);
      rows = new Map(snapshot.groups.map(group => [group.path, group.counts]));
    }
    snapshot.comparedAt = compare(sql, config, rows, pulse);
    snapshot.afterScan = config.afterScan || null;
    snapshot.groups = Array.from(rows, ([key, counts]) => ({ path: key, counts }));
    snapshot.total = blank();
    for (const counts of rows.values())
      for (const key of Object.keys(snapshot.total)) snapshot.total[key] += counts[key];
    sql.prepare('INSERT OR REPLACE INTO snapshot VALUES(1,?)').run(JSON.stringify(snapshot));
    sql.exec('COMMIT');
    return snapshot;
  } finally { sql.close(); }
}

process.once('message', config => {
  let message;
  try { message = { snapshot: run(config) }; }
  catch (error) { message = { error: String(error.code || error.message || 'The inventory could not finish.').slice(0, 250) }; }
  process.send(message, () => process.disconnect());
});
