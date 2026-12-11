// Database layer.
// - DATABASE_URL set  → external PostgreSQL via `pg` (original behaviour).
// - DATABASE_URL unset → embedded PostgreSQL (PGlite) stored on local disk, so the whole
//   app runs on a single host (e.g. Hostinger Node.js web app) with no separate DB server.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { AsyncLocalStorage } = require('async_hooks');

const conn = process.env.DATABASE_URL || '';
const EMBEDDED = !conn;

let pool = null;      // pg Pool (external mode)
let lite = null;      // PGlite instance (embedded mode)
let liteReady = null;

// Where embedded data lives. Default is OUTSIDE the deploy folder (~/itparadise-data) because
// Hostinger replaces the build folder on every redeploy.
const DATA_DIR = process.env.DATA_DIR || path.join(os.homedir(), 'itparadise-data');
const PG_DIR = path.join(DATA_DIR, 'pgdata');

if (!EMBEDDED) {
  const { Pool } = require('pg');
  pool = new Pool({
    connectionString: conn,
    ssl: /sslmode=require/.test(conn) ? { rejectUnauthorized: false } : undefined,
    max: 10,
  });
} else {
  fs.mkdirSync(PG_DIR, { recursive: true });
  // Make PGlite return the same JS types as node-postgres does, so the rest of the app is unchanged.
  const parsers = {
    20: (x) => x,                                   // int8 → string (pg default)
    1082: (x) => { const [y, m, d] = x.split('-').map(Number); return new Date(y, m - 1, d); }, // date → local midnight
    17: (x) => Buffer.from(x.startsWith('\\x') ? x.slice(2) : x, 'hex'), // bytea → Buffer
  };
  liteReady = (async () => {
    await null; // let the rest of this module (lock helpers) initialise first
    await takeLock();
    const { PGlite } = await import('@electric-sql/pglite');
    lite = new PGlite(PG_DIR, { parsers });
    await lite.waitReady;
    return lite;
  })();
}

// Only one process may open the embedded data directory. On a redeploy the old process can
// still be shutting down, so wait for it (up to ~90s) instead of opening the files twice.
const LOCK = path.join(DATA_DIR, 'db.lock');
function alive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }
// The newest process wins: an older app process still holding the database (e.g. after a
// redeploy) is asked to shut down cleanly (SIGTERM → it closes the DB and exits), and is
// force-stopped only if it does not exit within ~20s.
async function takeLock() {
  let asked = 0;
  for (let i = 0; i < 60; i++) {
    try { fs.writeFileSync(LOCK, String(process.pid), { flag: 'wx' }); return; } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const pid = parseInt(fs.readFileSync(LOCK, 'utf8'), 10);
      if (!pid || pid === process.pid || !alive(pid)) { fs.rmSync(LOCK, { force: true }); continue; }
      if (!asked) { console.log(`[db] previous process ${pid} holds the database — asking it to stop`); try { process.kill(pid, 'SIGTERM'); } catch (e2) {} asked = Date.now(); }
      else if (Date.now() - asked > 20000) { console.log(`[db] previous process ${pid} did not stop — killing it`); try { process.kill(pid, 'SIGKILL'); } catch (e2) {} await new Promise(r => setTimeout(r, 1000)); fs.rmSync(LOCK, { force: true }); continue; }
      await new Promise(r => setTimeout(r, 500));
    }
  }
  throw new Error('Database is locked by another running process (' + LOCK + ')');
}
let closing = false;
async function closeDb() {
  if (!EMBEDDED || closing) return; closing = true;
  try { if (lite) await exclusive(() => lite.close()); } catch (e) {}
  try { if (parseInt(fs.readFileSync(LOCK, 'utf8'), 10) === process.pid) fs.rmSync(LOCK, { force: true }); } catch (e) {}
}
if (EMBEDDED) {
  for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.once(sig, () => { closeDb().finally(() => process.exit(0)); });
  process.once('exit', () => { try { if (parseInt(fs.readFileSync(LOCK, 'utf8'), 10) === process.pid) fs.rmSync(LOCK, { force: true }); } catch (e) {} });
}

// Embedded mode has ONE connection. A transaction holds it exclusively: queries made inside
// the transaction (even through the global q()/one() helpers) run in it; queries from other
// requests wait until it finishes.
const txStore = new AsyncLocalStorage();
let chain = Promise.resolve();
function exclusive(fn) {
  const run = chain.then(fn, fn);
  chain = run.then(() => {}, () => {});
  return run;
}

async function liteQuery(text, params) {
  const db = lite || await liteReady;
  if (txStore.getStore()) return db.query(text, params || []);
  return exclusive(() => db.query(text, params || []));
}

async function raw(text, params) {
  if (EMBEDDED) return liteQuery(text, params);
  return pool.query(text, params);
}

async function q(text, params) { return (await raw(text, params)).rows; }
async function one(text, params) { return (await raw(text, params)).rows[0] || null; }

async function tx(fn) {
  if (EMBEDDED) {
    if (txStore.getStore()) return fn({ q, one }); // nested: reuse the open transaction
    const db = lite || await liteReady;
    return exclusive(() => txStore.run(true, async () => {
      await db.query('BEGIN');
      try {
        const r = await fn({ q, one });
        await db.query('COMMIT');
        return r;
      } catch (e) { await db.query('ROLLBACK').catch(() => {}); throw e; }
    }));
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const c = {
      q: async (t, p) => (await client.query(t, p)).rows,
      one: async (t, p) => (await client.query(t, p)).rows[0] || null,
    };
    const r = await fn(c);
    await client.query('COMMIT');
    return r;
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}

// Sequential document numbers: QT-2611-0412 style
async function nextNumber(prefix, opts = {}) {
  const r = await one(`INSERT INTO counters(name,value) VALUES($1,1) ON CONFLICT(name) DO UPDATE SET value=counters.value+1 RETURNING value`, [prefix]);
  const n = String(r.value + (opts.offset || 0)).padStart(4, '0');
  if (opts.dated) {
    const d = new Date(); const dd = String(d.getDate()).padStart(2, '0') + String(d.getMonth() + 1).padStart(2, '0');
    return `${prefix}-${dd}-${n}`;
  }
  return `${prefix}-${n}`;
}

async function migrate() {
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  if (EMBEDDED) {
    const db = lite || await liteReady;
    await exclusive(() => db.exec(sql));
    await importFromPostgres();
    return;
  }
  await pool.query(sql);
}

// One-time copy of all data from an existing PostgreSQL database into the embedded one.
// Runs only when IMPORT_DATABASE_URL is set and the embedded DB has not been imported yet.
// After a successful import the env var can (and should) be removed.
async function importFromPostgres() {
  const src = process.env.IMPORT_DATABASE_URL;
  if (!src) return;
  const db = lite || await liteReady;
  const done = await exclusive(() => db.query(`SELECT value FROM settings WHERE key='_imported_at'`));
  if (done.rows[0]) { console.log('[import] already imported at', done.rows[0].value, '— skipping'); return; }

  const { Client, types } = require('pg');
  const passthrough = { getTypeParser: () => (v) => v }; // keep every value as Postgres text
  const client = new Client({ connectionString: src, ssl: /localhost|127\.0\.0\.1/.test(src) ? undefined : { rejectUnauthorized: false }, types: passthrough });
  await client.connect();
  console.log('[import] copying data from external PostgreSQL…');
  try {
    const tables = (await client.query(`SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name`)).rows.map(r => r.table_name);
    const localCols = async (t) => (await db.query(
      `SELECT a.attname, format_type(a.atttypid, a.atttypmod) typ FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE n.nspname='public' AND c.relname=$1 AND a.attnum>0 AND NOT a.attisdropped AND a.attgenerated=''`, [t])).rows;

    await exclusive(async () => {
      await db.query('BEGIN');
      try {
        await db.query(`SET session_replication_role = replica`); // skip FK checks while bulk loading
        const summary = [];
        for (const t of tables) {
          const lc = await localCols(t);
          if (!lc.length) { summary.push(`${t}: not in local schema, skipped`); continue; }
          const srcCols = (await client.query(`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1`, [t])).rows.map(r => r.column_name);
          const cols = lc.filter(c => srcCols.includes(c.attname));
          const qi = (s) => '"' + s.replace(/"/g, '""') + '"';
          await db.query(`DELETE FROM ${qi(t)}`); // drop any seed rows created before import
          const res = await client.query({ text: `SELECT ${cols.map(c => qi(c.attname)).join(',')} FROM ${qi(t)}`, rowMode: 'array' });
          // Values arrive as Postgres text; send them as text and let Postgres convert (bytea goes as raw bytes).
          const isBytea = cols.map(c => c.typ === 'bytea');
          const ins = `INSERT INTO ${qi(t)} (${cols.map(c => qi(c.attname)).join(',')}) VALUES (${cols.map((c, i) => isBytea[i] ? `$${i + 1}::bytea` : `$${i + 1}::text::${c.typ}`).join(',')})`;
          for (const row of res.rows) {
            const vals = row.map((v, i) => (isBytea[i] && v != null) ? Buffer.from(String(v).replace(/^\\x/, ''), 'hex') : v);
            await db.query(ins, vals);
          }
          summary.push(`${t}: ${res.rows.length}`);
        }
        // Move every serial/identity sequence past the imported ids.
        const seqs = (await db.query(`SELECT c.relname tbl, a.attname col, pg_get_serial_sequence(quote_ident(c.relname), a.attname) seq
          FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid
          WHERE n.nspname='public' AND c.relkind='r' AND a.attnum>0 AND pg_get_serial_sequence(quote_ident(c.relname), a.attname) IS NOT NULL`)).rows;
        for (const s of seqs) {
          await db.query(`SELECT setval('${s.seq}', GREATEST(coalesce((SELECT max("${s.col}") FROM "${s.tbl}"),0),1), (SELECT max("${s.col}") FROM "${s.tbl}") IS NOT NULL)`);
        }
        await db.query(`SET session_replication_role = origin`);
        await db.query(`INSERT INTO settings(key,value) VALUES('_imported_at',$1) ON CONFLICT(key) DO UPDATE SET value=$1`, [new Date().toISOString()]);
        await db.query('COMMIT');
        console.log('[import] done →', summary.join(', '));
      } catch (e) { await db.query('ROLLBACK').catch(() => {}); throw e; }
    });
  } finally { await client.end().catch(() => {}); }
}

// Embedded mode: automatic daily copy of the whole database (incl. images) in DATA_DIR/backups,
// keeping the last BACKUP_KEEP (default 7). Restore = stop app, replace DATA_DIR/pgdata with the
// unpacked archive, start app.
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
async function backupNow() {
  if (!EMBEDDED) return null;
  const db = lite || await liteReady;
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const blob = await exclusive(() => db.dumpDataDir('gzip'));
  const day = new Date().toISOString().slice(0, 10);
  const file = path.join(BACKUP_DIR, `pgdata-${day}.tar.gz`);
  fs.writeFileSync(file + '.tmp', Buffer.from(await blob.arrayBuffer()));
  fs.renameSync(file + '.tmp', file);
  const keep = parseInt(process.env.BACKUP_KEEP || '7', 10);
  const all = fs.readdirSync(BACKUP_DIR).filter(f => /^pgdata-.*\.tar\.gz$/.test(f)).sort();
  for (const f of all.slice(0, Math.max(0, all.length - keep))) fs.rmSync(path.join(BACKUP_DIR, f), { force: true });
  console.log('[backup] saved', file);
  return file;
}
function startBackups() {
  if (!EMBEDDED) return;
  const tick = async () => {
    try {
      const day = new Date().toISOString().slice(0, 10);
      if (!fs.existsSync(path.join(BACKUP_DIR, `pgdata-${day}.tar.gz`))) await backupNow();
    } catch (e) { console.error('[backup] failed', e.message); }
  };
  setTimeout(tick, 5 * 60 * 1000).unref();          // first one shortly after start
  setInterval(tick, 60 * 60 * 1000).unref();        // then check hourly, one copy per day
}

const settingsCache = { at: 0, data: {} };
async function getSettings(force) {
  if (!force && Date.now() - settingsCache.at < 15000) return settingsCache.data;
  const rows = await q('SELECT key,value FROM settings');
  settingsCache.data = Object.fromEntries(rows.map(r => [r.key, r.value]));
  settingsCache.at = Date.now();
  return settingsCache.data;
}
async function setSetting(key, value) {
  await q('INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=$2', [key, value == null ? '' : String(value)]);
  settingsCache.at = 0;
}

// `pool` is only exported for compatibility; in embedded mode it is a tiny shim.
const poolExport = EMBEDDED ? { query: (t, p) => raw(t, p) } : pool;

module.exports = { pool: poolExport, q, one, tx, nextNumber, migrate, getSettings, setSetting, EMBEDDED, DATA_DIR, backupNow, startBackups };
