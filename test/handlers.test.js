import test from 'node:test';
import assert from 'node:assert/strict';
import { PermissionFlagsBits as P, PermissionsBitField } from 'discord.js';
import { createHandler } from '../src/handlers.js';
import {
  config,
  createStore,
  ids,
  mockInteraction,
  openTicket,
  silentLogger,
  world,
} from './helpers.js';

function setup(t, type, overrides = {}) {
  const store = createStore(t);
  const w = world(store);
  const calls = [];
  const service = Object.fromEntries(
    [
      'open',
      'claim',
      'human',
      'close',
      'delete',
      'participant',
      'publishPanel',
      'validateSettings',
      'configure',
    ].map((name) => [
      name,
      async (...args) => {
        calls.push({ name, args });
        return { channel_id: ids.channel };
      },
    ]),
  );
  const ai = { answer: async () => ({ action: 'handoff' }) };
  const handler = createHandler({ store, service, ai, config, logger: silentLogger });
  const interaction = mockInteraction({
    guild: w.guild,
    channel: w.channel,
    inGuild: () => true,
    isChatInputCommand: () => type === 'command',
    isButton: () => type === 'button',
    isStringSelectMenu: () => type === 'select',
    isModalSubmit: () => type === 'modal',
    reply: async (value) => {
      interaction.response = value;
      interaction.replied = true;
    },
    editReply: async (value) => {
      interaction.response = value;
    },
    deferReply: async (value) => {
      interaction.deferred = true;
      interaction.deferFlags = value.flags;
    },
    showModal: async (value) => {
      interaction.modal = value;
    },
    ...overrides,
  });
  return { store, calls, interaction, handler, ai };
}
const content = (interaction) => JSON.stringify(interaction.response);
const admin = { memberPermissions: new PermissionsBitField(P.ManageGuild) };

test('admin slash commands enforce runtime permissions even if Discord configuration changes', async (t) => {
  const { handler, interaction, calls } = setup(t, 'command', { commandName: 'atendimento' });
  await handler(interaction);
  assert.equal(calls.length, 0);
  assert.match(content(interaction), /Gerenciar servidor/);
  assert.ok(interaction.response.flags & 64);
});
test('unauthorized button cannot claim a ticket', async (t) => {
  const { handler, interaction, store, calls } = setup(t, 'button', { customId: 'ticket:claim:1' });
  openTicket(store);
  await handler(interaction);
  assert.equal(calls.length, 0);
  assert.match(content(interaction), /exclusiva da equipe/);
});
test('staff button claims a ticket and edits deferred response without ephemeral mutation', async (t) => {
  const { handler, interaction, store, calls } = setup(t, 'button', {
    customId: 'ticket:claim:1',
    ...admin,
  });
  openTicket(store);
  await handler(interaction);
  assert.equal(calls[0].name, 'claim');
  assert.equal(interaction.deferFlags, 64);
  assert.equal(interaction.response.flags & 64, 0);
  assert.ok(interaction.response.flags & 32768);
});
test('buttons cannot operate on a ticket from another channel', async (t) => {
  const { handler, interaction, store, calls } = setup(t, 'button', {
    customId: 'ticket:human:1',
    channelId: 'another-channel',
  });
  openTicket(store);
  await handler(interaction);
  assert.equal(calls.length, 0);
  assert.match(content(interaction), /correspondente/);
});
test('added participants cannot close the owner ticket', async (t) => {
  const { handler, interaction, store } = setup(t, 'button', {
    customId: 'ticket:close:1',
    user: { id: ids.staff },
  });
  const ticket = openTicket(store);
  store.addParticipant(ticket.id, ids.staff);
  await handler(interaction);
  assert.equal(interaction.modal, undefined);
  assert.match(content(interaction), /Somente o cliente/);
});
test('stale panel selection cannot create tickets', async (t) => {
  const { handler, interaction } = setup(t, 'select', {
    customId: 'ticket:category',
    values: ['suporte'],
    message: { id: 'stale' },
  });
  await handler(interaction);
  assert.equal(interaction.modal, undefined);
  assert.match(content(interaction), /substituído/);
});
test('current panel selection opens a real modal', async (t) => {
  const { handler, interaction, store } = setup(t, 'select', {
    customId: 'ticket:category',
    values: ['suporte'],
    message: { id: 'current' },
  });
  store.panel(ids.guild, ids.channel, 'current');
  await handler(interaction);
  assert.equal(interaction.modal.custom_id, 'ticket:open:suporte');
  assert.equal(interaction.modal.components.length, 2);
});
test('forged or invalid open form values cannot create channels', async (t) => {
  const { handler, interaction, calls } = setup(t, 'modal', {
    customId: 'ticket:open:suporte',
    fields: { getTextInputValue: () => 'x' },
  });
  await handler(interaction);
  assert.equal(calls.length, 0);
  assert.match(content(interaction), /Revise o assunto/);
});
test('valid open form creates a ticket and returns private channel link', async (t) => {
  const { handler, interaction, calls } = setup(t, 'modal', {
    customId: 'ticket:open:suporte',
    fields: {
      getTextInputValue: (id) =>
        id === 'subject' ? 'Minha dúvida' : 'Tenho uma dúvida sobre o serviço.',
    },
  });
  await handler(interaction);
  assert.equal(calls[0].name, 'open');
  assert.match(content(interaction), new RegExp(ids.channel));
  assert.equal(interaction.deferFlags, 64);
});
test('delete confirmation mismatch is rejected before deleting', async (t) => {
  const { handler, interaction, store, calls } = setup(t, 'modal', {
    customId: 'ticket:destroy:1',
    ...admin,
    fields: { getTextInputValue: () => 'EXCLUIR 2' },
  });
  const ticket = openTicket(store);
  store.beginClose(ticket.id, ids.user, 'Resolvido');
  store.finishClose(ticket.id);
  await handler(interaction);
  assert.equal(calls.length, 0);
  assert.match(content(interaction), /confirmação não corresponde/);
});
test('admin-only knowledge modals re-check permissions on submission', async (t) => {
  const { handler, interaction, store } = setup(t, 'modal', { customId: 'admin:article:new' });
  await handler(interaction);
  assert.equal(store.knowledge(ids.guild).length, 0);
  assert.match(content(interaction), /Gerenciar servidor/);
});
test('AI response stays private and offers an authorized human request', async (t) => {
  const { handler, interaction, store } = setup(t, 'modal', {
    customId: 'ticket:answer:1',
    fields: { getTextInputValue: () => 'Qual o horário de atendimento?' },
  });
  openTicket(store);
  await handler(interaction);
  assert.equal(interaction.deferFlags, 64);
  assert.match(content(interaction), /Chamar equipe/);
  assert.ok(!content(interaction).includes('Qual o horário'));
});
test('paginated knowledge stays within Discord text limits at maximum title size', async (t) => {
  const { handler, interaction, store } = setup(t, 'command', {
    commandName: 'atendimento',
    ...admin,
    options: {
      getSubcommand: () => 'listar',
      getSubcommandGroup: () => 'base',
      getInteger: (name) => (name === 'pagina' ? 1 : null),
    },
  });
  for (let n = 0; n < 100; n++)
    store.saveArticle(ids.guild, '*'.repeat(80), 'Resposta oficial válida.');
  await handler(interaction);
  const length = interaction.response.components[0].components
    .filter((item) => item.type === 10)
    .reduce((sum, item) => sum + item.content.length, 0);
  assert.ok(length <= 4000);
  assert.match(content(interaction), /1\/7/);
});
