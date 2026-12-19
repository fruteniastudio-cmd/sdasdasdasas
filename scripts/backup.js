import { backup, DatabaseSync } from 'node:sqlite';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { loadConfig } from '../src/config.js';

const config = loadConfig(process.env, { credentials: false });
const folder = config.backupDirectory;
let db;
try {
  await mkdir(folder, { recursive: true });
  db = new DatabaseSync(config.databasePath, { readOnly: true });
  const destination = resolve(
    folder,
    `bot-ticket-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite`,
  );
  await backup(db, destination);
  console.log(`Backup consistente criado: ${destination}`);
} catch (error) {
  console.error(`Falha no backup. Código: ${error.code || error.name}.`);
  process.exitCode = 1;
} finally {
  db?.close();
}
