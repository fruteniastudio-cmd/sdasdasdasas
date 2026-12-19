import test from 'node:test';
import assert from 'node:assert/strict';
import { Collection, PermissionFlagsBits as P } from 'discord.js';
import { TicketService, ticketTopic } from '../src/service.js';
import { config, createStore, ids, openTicket, reserve, silentLogger, world } from './helpers.js';

function setup(t) {
  const store = createStore(t);
  const w = world(store);
  const service = new TicketService(w.client, store, config, silentLogger);
  return { ...w, store, service };
}
test('open creates a private channel with durable control and no message-content intent', async (t) => {
  const { service, store, interaction, channel } = setup(t);
  const ticket = await service.open(interaction, {
    kind: 'suporte',
    subject: 'Acesso',
    description: 'Preciso de ajuda com o acesso.',
  });
  assert.equal(ticket.channel_id, channel.id);
  assert.equal(store.ticket(ticket.id).status, 'open');
  assert.equal(channel.created.topic, ticketTopic(ticket.id));
  assert.equal(channel.created.permissionOverwrites.length, 4);
  assert.ok(store.ticket(ticket.id).control_message_id);
});
test('parallel opens create only one channel', async (t) => {
  const { service, store, interaction } = setup(t);
  const input = {
    kind: 'suporte',
    subject: 'Acesso',
    description: 'Preciso de ajuda com o acesso.',
  };
  const result = await Promise.allSettled([
    service.open(interaction, input),
    service.open(interaction, input),
  ]);
  assert.equal(result.filter((item) => item.status === 'fulfilled').length, 1);
  assert.equal(store.openTickets().length, 1);
});
test('channel creation failure releases the active reservation', async (t) => {
  const { service, store, interaction, guild } = setup(t);
  guild.channels.create = async () => {
    throw Object.assign(new Error(), { code: 50013 });
  };
  await assert.rejects(
    service.open(interaction, {
      kind: 'suporte',
      subject: 'Acesso',
      description: 'Preciso de ajuda.',
    }),
  );
  assert.equal(store.active(ids.guild, ids.user), undefined);
  assert.equal(store.ticket(1).status, 'failed');
});
test('uncertain network result preserves reservation and recovers a channel created remotely', async (t) => {
  const { service, store, interaction, guild, channel } = setup(t);
  guild.channels.create = async (values) => {
    channel.topic = values.topic;
    throw new Error('response lost after remote creation');
  };
  await assert.rejects(
    service.open(interaction, {
      kind: 'suporte',
      subject: 'Acesso',
      description: 'Preciso de ajuda.',
    }),
  );
  assert.equal(store.ticket(1).status, 'creating');
  await service.recover();
  assert.equal(store.ticket(1).status, 'open');
});
test('configuration cannot change team while private channels still exist', async (t) => {
  const { service, store, guild } = setup(t);
  openTicket(store);
  await assert.rejects(
    service.configure(guild, {
      category_id: ids.category,
      support_role_id: 'different-role',
      log_channel_id: ids.logs,
    }),
    /exclua os canais/,
  );
  assert.equal(store.settings(ids.guild).support_role_id, ids.role);
});
test('missing control message does not destroy an otherwise valid ticket', async (t) => {
  const { service, store, interaction, channel } = setup(t);
  channel.send = async () => {
    throw new Error('network error');
  };
  const ticket = await service.open(interaction, {
    kind: 'suporte',
    subject: 'Acesso',
    description: 'Preciso de ajuda.',
  });
  assert.equal(store.ticket(ticket.id).status, 'open');
  assert.equal(store.ticket(ticket.id).control_message_id, null);
});
test('full Discord categories fail before reserving a ticket', async (t) => {
  const { service, store, interaction, category } = setup(t);
  for (let n = 0; n < 50; n++) category.children.cache.set(String(n), {});
  await assert.rejects(
    service.open(interaction, {
      kind: 'suporte',
      subject: 'Acesso',
      description: 'Preciso de ajuda.',
    }),
    /categoria está cheia/,
  );
  assert.equal(store.active(ids.guild, ids.user), undefined);
});
test('two staff members cannot claim the same ticket', async (t) => {
  const { service, store, channel } = setup(t);
  const ticket = openTicket(store);
  const results = await Promise.allSettled([
    service.claim(ticket, ids.staff, channel),
    service.claim(ticket, 'other-staff', channel),
  ]);
  assert.equal(results.filter((item) => item.status === 'fulfilled').length, 1);
  assert.equal(store.ticket(ticket.id).assignee_id, ids.staff);
});
test('requesting a human is idempotent after success and retryable after send failure', async (t) => {
  const { service, store, channel } = setup(t);
  const ticket = openTicket(store);
  const send = channel.send;
  channel.send = async () => {
    throw new Error('network');
  };
  await assert.rejects(service.human(ticket, ids.user, channel));
  assert.equal(store.ticket(ticket.id).human_requested, 0);
  channel.send = send;
  await service.human(ticket, ids.user, channel);
  assert.equal(store.ticket(ticket.id).human_requested, 1);
  await assert.rejects(service.human(ticket, ids.user, channel), /já foi chamada/);
});
test('close locks channel, logs once and preserves history', async (t) => {
  const { service, store, channel, sentMessages } = setup(t);
  const ticket = openTicket(store);
  await service.close(ticket, ids.user, 'Tudo resolvido', channel);
  const closed = store.ticket(ticket.id);
  assert.equal(closed.status, 'closed');
  assert.ok(closed.log_message_id);
  assert.equal(channel.deleted, undefined);
  assert.ok(
    channel.lastEdit.permissionOverwrites
      .find((item) => item.id === ids.user)
      .deny.includes(P.SendMessages),
  );
  assert.equal(sentMessages.length, 1);
  await assert.rejects(
    service.close(ticket, ids.user, 'Outro motivo', channel),
    /já está em encerramento/,
  );
});
test('network failure during close remains pending and recovers after restart', async (t) => {
  const { service, store, channel, logs } = setup(t);
  const ticket = openTicket(store);
  const send = logs.send;
  logs.send = async () => {
    throw new Error('offline');
  };
  await assert.rejects(service.close(ticket, ids.user, 'Resolvido', channel));
  assert.equal(store.ticket(ticket.id).status, 'closing');
  logs.send = send;
  await service.recover();
  assert.equal(store.ticket(ticket.id).status, 'closed');
  assert.ok(store.ticket(ticket.id).log_message_id);
});
test('archive logging is not duplicated after local message persistence', async (t) => {
  const { service, store, channel, sentMessages } = setup(t);
  const ticket = openTicket(store);
  store.beginClose(ticket.id, ids.user, 'Resolvido');
  store.logMessage(ticket.id, 'already-logged');
  await service.completeClose(store.ticket(ticket.id), channel);
  assert.equal(sentMessages.length, 0);
  assert.equal(store.ticket(ticket.id).status, 'closed');
});
test('closing works after the original category is deleted and when archive is unavailable', async (t) => {
  const { service, store, channel, channels } = setup(t);
  const ticket = openTicket(store);
  channels.delete(ids.category);
  store.configure(ids.guild, ids.category, ids.role, ids.logs, 'missing-archive');
  await service.close(ticket, ids.user, 'Resolvido', channel);
  assert.equal(store.ticket(ticket.id).status, 'closed');
  assert.equal(channel.lastEdit.parent, undefined);
});
test('recovery locates orphaned channels by durable topic marker', async (t) => {
  const { service, store, channel } = setup(t);
  const ticket = reserve(store);
  channel.topic = ticketTopic(ticket.id);
  await service.recover();
  assert.equal(store.ticket(ticket.id).channel_id, channel.id);
  assert.equal(store.ticket(ticket.id).status, 'open');
});
test('recovery releases reservations when no channel was created', async (t) => {
  const { service, store } = setup(t);
  const ticket = reserve(store);
  await service.recover();
  assert.equal(store.ticket(ticket.id).status, 'failed');
});
test('an active request and recovery share the same lock', async (t) => {
  const { service, store, guild, interaction } = setup(t);
  let release;
  let created;
  const started = new Promise((resolve) => {
    created = resolve;
  });
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const create = guild.channels.create;
  guild.channels.create = async (values) => {
    created();
    await gate;
    return create(values);
  };
  const opening = service.open(interaction, {
    kind: 'suporte',
    subject: 'Acesso',
    description: 'Preciso de ajuda.',
  });
  await started;
  const recovery = service.recover();
  release();
  await Promise.all([opening, recovery]);
  assert.equal(store.openTickets().length, 1);
  assert.equal(store.ticket(1).status, 'open');
});
test('startup reconciliation repairs access and controls from persisted participants', async (t) => {
  const { service, store, channel } = setup(t);
  const ticket = openTicket(store);
  store.addParticipant(ticket.id, ids.staff);
  await service.reconcileOpen();
  assert.ok(channel.overwrites.find((item) => item.id === ids.staff));
  assert.ok(store.ticket(ticket.id).control_message_id);
});
test('external channel deletion reconciles the active reservation', async (t) => {
  const { service, store, channels } = setup(t);
  const ticket = openTicket(store);
  channels.delete(ids.channel);
  await service.reconcileOpen();
  assert.equal(store.ticket(ticket.id).status, 'closed');
  assert.equal(store.ticket(ticket.id).channel_id, null);
});
test('delete requires a closed logged ticket', async (t) => {
  const { service, store, channel } = setup(t);
  const ticket = openTicket(store);
  await assert.rejects(service.delete(ticket, ids.staff, channel), /Encerre/);
  await service.close(ticket, ids.user, 'Resolvido', channel);
  await service.delete(store.ticket(ticket.id), ids.staff, channel);
  assert.equal(channel.deleted, true);
  assert.equal(store.ticket(ticket.id).channel_id, null);
});
test('participant changes enforce membership, bot protection and DB synchronization', async (t) => {
  const { service, store, channel } = setup(t);
  const ticket = openTicket(store);
  const target = { id: ids.staff, bot: false };
  await assert.rejects(
    service.participant(ticket, { id: ids.user }, ids.staff, channel),
    /diferente/,
  );
  await assert.rejects(
    service.participant(ticket, { id: ids.bot, bot: true }, ids.staff, channel),
    /diferente/,
  );
  await service.participant(ticket, target, ids.staff, channel);
  assert.deepEqual(store.participants(ticket.id), [ids.staff]);
  assert.equal(channel.lastParticipant.id, ids.staff);
  await service.participant(ticket, target, ids.staff, channel, true);
  assert.deepEqual(store.participants(ticket.id), []);
  assert.equal(channel.removedParticipant, ids.staff);
});
test('re-publishing panel edits the existing message', async (t) => {
  const { service, store, guild, channel, sentMessages } = setup(t);
  await service.publishPanel(guild, channel);
  const id = store.settings(ids.guild).panel_message_id;
  await service.publishPanel(guild, channel);
  assert.equal(store.settings(ids.guild).panel_message_id, id);
  assert.equal(sentMessages.length, 1);
});
