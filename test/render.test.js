import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { loadConfig } from '../src/config.js';
import { prepareRenderStorage, startForRender } from '../scripts/render-start.js';
import { ids } from './helpers.js';

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'bot-ticket-render-'));
  t.after(async () => {
    const target = resolve(directory);
    assert.ok(target.startsWith(resolve(tmpdir()) + sep + 'bot-ticket-render-'));
    await rm(target, { recursive: true, force: true });
  });
  const env = {
    DISCORD_TOKEN: 'test-token',
    DISCORD_CLIENT_ID: ids.bot,
    DISCORD_GUILD_ID: ids.guild,
    DATABASE_PATH: join(directory, 'persistent', 'bot.sqlite'),
    EMOJIS_PATH: join(directory, 'persistent', 'config', 'emojis.json'),
    BACKUP_DIRECTORY: join(directory, 'persistent', 'backups'),
  };
  return { directory, env, config: loadConfig(env) };
}

test('Render storage creates writable persistent folders and a real emoji configuration', async (t) => {
  const { config } = await fixture(t);
  await prepareRenderStorage(config);
  assert.ok((await stat(dirname(config.databasePath))).isDirectory());
  assert.ok((await stat(config.backupDirectory)).isDirectory());
  const emojis = JSON.parse(await readFile(config.emojisPath, 'utf8'));
  assert.deepEqual(Object.keys(emojis).sort(), [
    'arrow',
    'check',
    'lock',
    'spark',
    'support',
    'ticket',
  ]);
  assert.ok(Object.values(emojis).every((value) => value === null));
});

test('Render restart preserves existing emoji configuration instead of replacing it', async (t) => {
  const { config } = await fixture(t);
  await prepareRenderStorage(config);
  const existing = JSON.stringify({ ticket: null, note: 'existing-test-configuration' });
  await writeFile(config.emojisPath, existing);
  await prepareRenderStorage(config);
  assert.equal(await readFile(config.emojisPath, 'utf8'), existing);
});

test('Render bootstrap registers commands, uploads icons and starts the bot in order', async (t) => {
  const { env } = await fixture(t);
  const calls = [];
  await startForRender({
    env,
    run: async (name, childEnv) => {
      calls.push(name);
      assert.equal(childEnv.EMOJIS_PATH, env.EMOJIS_PATH);
      assert.ok((await stat(env.EMOJIS_PATH)).isFile());
    },
    start: async () => calls.push('bot'),
  });
  assert.deepEqual(calls, ['register.js', 'emojis.js', 'bot']);
});

test('Render bootstrap validates credentials before any external operation or disk initialization', async (t) => {
  const { env } = await fixture(t);
  const calls = [];
  await assert.rejects(
    startForRender({
      env: { ...env, DISCORD_CLIENT_ID: '' },
      run: async () => calls.push('external'),
      start: async () => calls.push('bot'),
    }),
    /Configure DISCORD_TOKEN/,
  );
  assert.deepEqual(calls, []);
  await assert.rejects(stat(dirname(env.DATABASE_PATH)), { code: 'ENOENT' });
});

for (const failedStep of ['register.js', 'emojis.js']) {
  test(`Render bootstrap does not start the bot after ${failedStep} fails`, async (t) => {
    const { env } = await fixture(t);
    const calls = [];
    await assert.rejects(
      startForRender({
        env,
        run: async (name) => {
          calls.push(name);
          if (name === failedStep) throw new Error('test failure');
        },
        start: async () => calls.push('bot'),
      }),
      /test failure/,
    );
    assert.ok(!calls.includes('bot'));
    if (failedStep === 'register.js') assert.ok(!calls.includes('emojis.js'));
  });
}

test('Render shutdown between initialization steps cancels further external calls', async (t) => {
  const { env } = await fixture(t);
  const controller = new AbortController();
  const calls = [];
  await assert.rejects(
    startForRender({
      env,
      signal: controller.signal,
      run: async (name) => {
        calls.push(name);
        controller.abort();
      },
      start: async () => calls.push('bot'),
    }),
    { name: 'AbortError' },
  );
  assert.deepEqual(calls, ['register.js']);
});
