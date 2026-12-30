// Small JSON-file database. Writes are synchronous and go through a temp file,
// so a crash mid-write cannot leave a half-written db.json behind.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.DATA_DIR || path.join(here, 'data');
const file = path.join(dataDir, 'db.json');

const empty = {
  ledgers: [],
  tally: { companyName: '', booksFrom: '', uploadedAt: null, ledgers: [], groups: [] },
};

fs.mkdirSync(dataDir, { recursive: true });
export const db = fs.existsSync(file)
  ? { ...empty, ...JSON.parse(fs.readFileSync(file, 'utf8')) }
  : structuredClone(empty);

export function save() {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, file);
}
