import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { Store } from '../src/db.js';
import { ids } from './helpers.js';

test('backup CLI creates a readable, consistent SQLite snapshot', () => {
  const directory = mkdtempSync(join(tmpdir(), 'bot-ticket-backup-'));
  const database = join(directory, 'original.sqlite');
  const snapshots = join(directory, 'persistent', 'backups');
  const source = new Store(database);
  source.configure(ids.guild, ids.category, ids.role, ids.logs);
  const script = resolve('scripts/backup.js');
  try {
    const result = spawnSync(process.execPath, [script], {
      cwd: directory,
      encoding: 'utf8',
      env: {
        ...process.env,
        DATABASE_PATH: database,
        BACKUP_DIRECTORY: snapshots,
        AI_ENABLED: 'false',
      },
    });
    assert.equal(result.status, 0, result.stderr);
    const files = readdirSync(snapshots);
    assert.equal(files.length, 1);
    const restored = new DatabaseSync(join(snapshots, files[0]), { readOnly: true });
    assert.equal(restored.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.equal(
      restored.prepare('SELECT support_role_id FROM guild_settings').get().support_role_id,
      ids.role,
    );
    restored.close();
  } finally {
    source.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
test('startup without credentials exits cleanly before opening a database', () => {
  const result = spawnSync(process.execPath, ['src/index.js'], {
    encoding: 'utf8',
    env: { ...process.env, DISCORD_TOKEN: '', DISCORD_CLIENT_ID: '' },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Configure DISCORD_TOKEN/);
  assert.ok(!result.stderr.includes('stack'));
});
