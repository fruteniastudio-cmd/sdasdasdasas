import { Store } from '../src/db.js';
import { Collection, PermissionFlagsBits as P, PermissionsBitField } from 'discord.js';

export const ids = {
  guild: '111111111111111111',
  otherGuild: '222222222222222222',
  user: '333333333333333333',
  staff: '444444444444444444',
  bot: '555555555555555555',
  channel: '666666666666666666',
  role: '777777777777777777',
  category: '888888888888888888',
  logs: '999999999999999999',
};
export function createStore(t) {
  const store = new Store();
  t.after(() => store.close());
  store.configure(ids.guild, ids.category, ids.role, ids.logs);
  return store;
}
export function reserve(store, input = {}, now = Date.now()) {
  return store.reserve(
    {
      guildId: ids.guild,
      ownerId: ids.user,
      kind: 'suporte',
      subject: 'Acesso ao serviço',
      description: 'Preciso de ajuda para acessar.',
      ...input,
    },
    60000,
    now,
  );
}
export function openTicket(store) {
  const ticket = reserve(store);
  store.attach(ticket.id, ids.channel);
  return store.ticket(ticket.id);
}
export function mockInteraction(overrides = {}) {
  return {
    id: 'interaction',
    guildId: ids.guild,
    channelId: ids.channel,
    user: { id: ids.user },
    memberPermissions: new PermissionsBitField(),
    member: { roles: { cache: new Collection() } },
    ...overrides,
  };
}
export const silentLogger = { debug() {}, info() {}, warn() {}, error() {} };
export const config = {
  ticketCooldown: 60000,
  aiEnabled: true,
  dailyGuildLimit: 3,
  dailyUserLimit: 2,
  aiConcurrency: 2,
  aiTimeoutMs: 1000,
  apiKey: 'test-key',
  model: 'test-model',
};
export function world(store) {
  const allPermissions = new PermissionsBitField(Object.values(P));
  const me = { id: ids.bot };
  const role = { id: ids.role, managed: false };
  let sent = 0;
  const sentMessages = [];
  const message = (payload) => {
    const result = {
      id: String(++sent),
      author: { id: ids.bot },
      components: payload?.components?.map((item) => ({ toJSON: () => item })) || [],
      edit: async (next) => {
        result.payload = next;
        return result;
      },
    };
    return result;
  };
  const channels = new Collection();
  const base = {
    permissionsFor: (target) =>
      target.id === ids.guild ? new PermissionsBitField() : allPermissions,
    messages: {
      fetch: async () => new Collection(),
      edit: async (id, payload) => message(payload),
    },
    send: async (payload) => {
      const result = message(payload);
      sentMessages.push(payload);
      return result;
    },
  };
  const category = { ...base, id: ids.category, type: 4, children: { cache: new Collection() } };
  const logs = { ...base, id: ids.logs, type: 0 };
  const channel = {
    ...base,
    id: ids.channel,
    type: 0,
    parentId: ids.category,
    topic: null,
    permissionOverwrites: {
      cache: new Collection(),
      set: async (values) => {
        channel.overwrites = values;
      },
      edit: async (id, value) => {
        channel.lastParticipant = { id, value };
      },
      delete: async (id) => {
        channel.removedParticipant = id;
      },
    },
    edit: async (values) => {
      channel.lastEdit = values;
      return channel;
    },
    delete: async () => {
      channel.deleted = true;
      channels.delete(channel.id);
    },
  };
  channels.set(category.id, category);
  channels.set(logs.id, logs);
  channels.set(channel.id, channel);
  const guild = {
    id: ids.guild,
    roles: { everyone: { id: ids.guild }, fetch: async () => role },
    members: {
      fetchMe: async () => me,
      fetch: async (id) => ({
        id,
        permissions: new PermissionsBitField(),
        roles: { cache: new Collection() },
      }),
    },
    channels: {
      fetch: async (id) => (id ? channels.get(id) || null : channels),
      create: async (values) => {
        channel.created = values;
        channel.topic = values.topic;
        channels.set(channel.id, channel);
        return channel;
      },
    },
  };
  channel.guild = guild;
  logs.guild = guild;
  category.guild = guild;
  const client = { user: { id: ids.bot }, guilds: { fetch: async () => guild } };
  return {
    guild,
    client,
    channel,
    category,
    logs,
    sentMessages,
    channels,
    interaction: mockInteraction({ guild, channel }),
  };
}
