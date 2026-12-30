import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID, createHash, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { db, save } from './store.js';
import { DEFAULT_GROUPS, describeGroups } from './groups.js';
import { cleanLedger, nameKey } from './validate.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 5000;
// The web screens have no login, so by default only this computer can open them.
const HOST = process.env.HOST || '127.0.0.1';

// The key must equal apiKey in the connector's config.json. On one machine we read it
// from that file; when hosting the backend elsewhere, set the API_KEY variable instead.
function loadApiKey() {
  if (process.env.API_KEY) return process.env.API_KEY;
  const file = path.join(here, '../../config.json');
  const key = fs.existsSync(file) && JSON.parse(fs.readFileSync(file, 'utf8')).apiKey;
  if (key) return key;
  console.error('No API key. Set API_KEY, or put apiKey in config.json.');
  process.exit(1);
}
const API_KEY = loadApiKey();

let connectorSeenAt = null;
const groups = () => describeGroups(db.tally.groups.length ? db.tally.groups : DEFAULT_GROUPS);
const now = () => new Date().toISOString();

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '50mb' })); // a big company uploads thousands of ledgers

// ---------------------------------------------------------------- connector API
const hash = (s) => createHash('sha256').update(String(s)).digest();
function connectorOnly(req, res, next) {
  if (!timingSafeEqual(hash(req.get('x-api-key') || ''), hash(API_KEY))) {
    return res.status(401).json({ error: 'Invalid x-api-key' });
  }
  connectorSeenAt = now();
  next();
}

app.get('/api/pending-ledgers', connectorOnly, (req, res) => {
  res.json({ ledgers: db.ledgers.filter((l) => l.status === 'pending') });
});

app.post('/api/mark-synced', connectorOnly, (req, res) => {
  const { id, status = 'synced', error = '', revision } = req.body || {};
  if (!['synced', 'failed'].includes(status)) return res.status(400).json({ error: 'status must be synced or failed' });
  const ledger = db.ledgers.find((l) => l.id === id);
  if (!ledger) return res.status(404).json({ error: 'Ledger not found' });

  const editedMeanwhile = revision !== undefined && revision !== ledger.revision;
  if (status === 'failed' && editedMeanwhile) return res.json({ ok: true }); // the newer edit is still pending
  ledger.status = status;
  ledger.error = status === 'failed' ? String(error || 'Tally rejected this ledger').slice(0, 500)
    : editedMeanwhile ? 'Edited while it was being imported, so Tally has the earlier values.' : '';
  ledger.syncedAt = status === 'synced' ? now() : null;
  save();
  res.json({ ok: true });
});

app.post('/api/upload-ledgers', connectorOnly, (req, res) => {
  const { companyName, booksFrom, ledgers, groups: uploaded } = req.body || {};
  if (!Array.isArray(ledgers)) return res.status(400).json({ error: 'ledgers must be an array' });
  db.tally = {
    companyName: String(companyName || ''),
    booksFrom: String(booksFrom || ''),
    uploadedAt: now(),
    ledgers,
    groups: Array.isArray(uploaded) && uploaded.length ? uploaded : db.tally.groups,
  };
  save();
  res.json({ ok: true, count: ledgers.length });
});

// ---------------------------------------------------------------- web app API
app.get('/api/status', (req, res) => {
  const count = (s) => db.ledgers.filter((l) => l.status === s).length;
  res.json({
    companyName: db.tally.companyName,
    booksFrom: db.tally.booksFrom,
    uploadedAt: db.tally.uploadedAt,
    tallyLedgerCount: db.tally.ledgers.length,
    connectorSeenAt,
    connectorOnline: !!connectorSeenAt && Date.now() - Date.parse(connectorSeenAt) < 60_000,
    pending: count('pending'),
    synced: count('synced'),
    failed: count('failed'),
  });
});

app.get('/api/groups', (req, res) => res.json({ groups: groups() }));
app.get('/api/tally-ledgers', (req, res) => res.json({ ledgers: db.tally.ledgers }));
app.get('/api/ledgers', (req, res) => res.json({ ledgers: [...db.ledgers].reverse() }));

function checkedLedger(body, ownId) {
  const { ledger, errors } = cleanLedger(body, groups());
  const taken = new Map(db.tally.ledgers.map((l) => [nameKey(l.name), `"${l.name}" already exists in Tally`]));
  for (const l of db.ledgers) {
    if (l.id === ownId || l.status === 'failed') continue;
    for (const n of [l.name, l.alias]) if (n) taken.set(nameKey(n), `"${n}" has already been created here`);
  }
  for (const f of ['name', 'alias']) {
    const clash = ledger[f] && taken.get(nameKey(ledger[f]));
    if (clash && !errors[f]) errors[f] = clash;
  }
  return { ledger, errors };
}
const invalid = (res, errors) => res.status(400).json({ error: 'Please correct the highlighted fields', errors });

app.post('/api/ledgers', (req, res) => {
  const { ledger, errors } = checkedLedger(req.body);
  if (Object.keys(errors).length) return invalid(res, errors);
  const row = { id: randomUUID(), revision: 1, ...ledger, status: 'pending', error: '', createdAt: now(), syncedAt: null };
  db.ledgers.push(row);
  save();
  res.status(201).json({ ledger: row });
});

// Ledgers that reached Tally are locked here: from then on Tally owns them.
function editable(req, res, next) {
  req.row = db.ledgers.find((l) => l.id === req.params.id);
  if (!req.row) return res.status(404).json({ error: 'Ledger not found' });
  if (req.row.status === 'synced') return res.status(409).json({ error: 'Already in Tally. Alter it in Tally instead.' });
  next();
}

// Saving an edit also puts a failed ledger back in the queue.
app.put('/api/ledgers/:id', editable, (req, res) => {
  const { ledger, errors } = checkedLedger(req.body, req.row.id);
  if (Object.keys(errors).length) return invalid(res, errors);
  const { id, revision, createdAt } = req.row;
  const row = { id, revision: revision + 1, ...ledger, status: 'pending', error: '', createdAt, syncedAt: null };
  db.ledgers[db.ledgers.indexOf(req.row)] = row;
  save();
  res.json({ ledger: row });
});

app.delete('/api/ledgers/:id', editable, (req, res) => {
  db.ledgers = db.ledgers.filter((l) => l !== req.row);
  save();
  res.json({ ok: true });
});

app.use('/api', (req, res) => res.status(404).json({ error: 'No such API' }));

// After `npm run build`, the backend also serves the web app itself.
const dist = path.join(here, '../frontend/dist');
if (fs.existsSync(dist)) app.use(express.static(dist));

app.use((err, req, res, next) => {
  if (!err.status || err.status >= 500) console.error(err);
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Server error' });
});

app.listen(PORT, HOST, (err) => {
  if (err) {
    console.error(`Could not start: ${err.message}`);
    process.exit(1);
  }
  console.log(`Ledger backend running on http://${HOST}:${PORT}`);
});
