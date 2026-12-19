import test from 'node:test';
import assert from 'node:assert/strict';
import { PermissionFlagsBits as P, PermissionsBitField } from 'discord.js';
import {
  isAdmin,
  isStaff,
  overwriteFingerprint,
  privateOverwrites,
  requireAccess,
  requireStaff,
} from '../src/permissions.js';
import { loadConfig } from '../src/config.js';
import { KeyedLock, RateLimiter } from '../src/locks.js';
import { createLogger } from '../src/logger.js';
import { createStore, ids, mockInteraction, openTicket } from './helpers.js';

test('member and admin permissions are checked independently', (t) => {
  const store = createStore(t);
  const settings = store.settings(ids.guild);
  const user = mockInteraction();
  assert.equal(isAdmin(user), false);
  assert.equal(isStaff(user, settings), false);
  assert.throws(() => requireStaff(user, settings), /exclusiva/);
  assert.equal(isStaff(mockInteraction({ member: { roles: [ids.role] } }), settings), true);
  assert.equal(
    isAdmin(mockInteraction({ memberPermissions: new PermissionsBitField(P.ManageGuild) })),
    true,
  );
});
test('access rejects another guild, another channel, outsiders and stale buttons', (t) => {
  const store = createStore(t);
  const ticket = openTicket(store);
  const settings = store.settings(ids.guild);
  assert.doesNotThrow(() => requireAccess(mockInteraction(), ticket, settings, store));
  for (const overrides of [
    { guildId: ids.otherGuild },
    { channelId: 'wrong-channel' },
    { user: { id: 'outsider' } },
  ]) {
    assert.throws(() => requireAccess(mockInteraction(overrides), ticket, settings, store));
  }
  store.addParticipant(ticket.id, ids.staff);
  assert.doesNotThrow(() =>
    requireAccess(mockInteraction({ user: { id: ids.staff } }), ticket, settings, store),
  );
  store.beginClose(ticket.id, ids.user, 'Resolvido');
  assert.throws(
    () => requireAccess(mockInteraction(), store.ticket(ticket.id), settings, store),
    /não está aberto/,
  );
});
test('channel overwrites hide from everyone and grant only required identities', () => {
  const values = privateOverwrites(ids.guild, ids.user, ids.role, ids.bot);
  assert.equal(values.length, 4);
  assert.ok(values[0].deny.includes(P.ViewChannel));
  assert.ok(!values.some((item) => item.allow?.includes(P.Administrator)));
  assert.ok(values.find((item) => item.id === ids.user).deny.includes(P.CreatePublicThreads));
  assert.equal(overwriteFingerprint(values), overwriteFingerprint([...values].reverse()));
});
test('invalid environment fails early without exposing provided secrets', () => {
  assert.throws(
    () => loadConfig({ DISCORD_TOKEN: 'super-secret' }),
    (error) => !error.message.includes('super-secret'),
  );
  assert.throws(() => loadConfig({ AI_ENABLED: 'yes' }, { credentials: false }), /AI_ENABLED/);
  assert.throws(() => loadConfig({ AI_ENABLED: 'true' }, { credentials: false }), /OPENAI_API_KEY/);
  assert.throws(
    () => loadConfig({ AI_CONCURRENCY: '0' }, { credentials: false }),
    /AI_CONCURRENCY/,
  );
  assert.throws(
    () => loadConfig({ RETENTION_DAYS: 'NaN' }, { credentials: false }),
    /RETENTION_DAYS/,
  );
  assert.equal(loadConfig({}, { credentials: false }).aiEnabled, false);
});
test('logger drops tokens, prompts, response bodies and raw error objects', () => {
  const lines = [];
  const sink = { info: (line) => lines.push(line) };
  createLogger('info', sink).info('test_event', {
    token: 'secret',
    prompt: 'private',
    error: new Error('secret'),
    guildId: ids.guild,
  });
  assert.equal(lines.length, 1);
  assert.ok(!lines[0].includes('secret'));
  assert.ok(!lines[0].includes('private'));
  assert.ok(lines[0].includes(ids.guild));
});
test('locks serialize the same ticket and release after failure', async () => {
  const lock = new KeyedLock();
  const result = [];
  await Promise.allSettled([
    lock.run(1, async () => {
      result.push('a');
      await Promise.resolve();
      result.push('b');
      throw new Error('expected');
    }),
    lock.run(1, async () => {
      result.push('c');
    }),
  ]);
  assert.deepEqual(result, ['a', 'b', 'c']);
  assert.equal(lock.size, 0);
});
test('rate limit rejects bursts and expires without an unbounded history', () => {
  const limit = new RateLimiter();
  assert.equal(limit.take('person', 800, 1000), true);
  assert.equal(limit.take('person', 800, 1100), false);
  limit.sweep(2000);
  assert.equal(limit.take('person', 800, 2000), true);
});
