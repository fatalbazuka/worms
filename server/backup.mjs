#!/usr/bin/env node
/**
 * Копия базы на ходу, без остановки сервера:
 *
 *   docker compose exec api node server/backup.mjs
 *   # → /data/backups/worms-2026-11-09T12-00-00.db (в томе worms_data)
 *
 * VACUUM INTO пишет целостный снимок даже под нагрузкой — в отличие от
 * простого копирования файла, которое при включённом WAL может поймать
 * базу на полпути. Снимок пишется под именем .tmp, проверяется
 * (integrity_check) и только потом получает своё имя: испорченная копия не
 * сойдёт за настоящую и не вытеснит старые (код выхода 1). Хранит последние
 * KEEP копий (по умолчанию 14). Нет свежей — строка админу утром (reports.mjs).
 *
 * Копии лежат в том же томе, что и база: уносить их с сервера — DEPLOY.md.
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';

const dbPath = process.env.DB_PATH || './data/worms.db';
const dir = process.env.BACKUP_DIR || join(dirname(dbPath), 'backups');
const keep = Number(process.env.KEEP) || 14;

mkdirSync(dir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const out = join(dir, `worms-${stamp}.db`);

const tmp = `${out}.tmp`;
for (const f of readdirSync(dir).filter((x) => /^worms-.*\.db\.tmp$/.test(x))) rmSync(join(dir, f));
const db = new DatabaseSync(dbPath, { readOnly: true });
db.exec(`vacuum into '${tmp.replace(/'/g, "''")}'`);
db.close();
let state;
try {
  const copy = new DatabaseSync(tmp, { readOnly: true });
  state = copy.prepare('pragma integrity_check').get().integrity_check;
  copy.close();
} catch (e) { state = e.message; }
if (state !== 'ok') {
  rmSync(tmp, { force: true });
  console.error(`копия повреждена и удалена: ${state}`);
  process.exit(1);
}
renameSync(tmp, out);
console.log(`копия: ${out}`);

const old = readdirSync(dir).filter((f) => /^worms-.*\.db$/.test(f)).sort().slice(0, -keep);
for (const f of old) rmSync(join(dir, f));
if (old.length) console.log(`удалены старые: ${old.length}`);
