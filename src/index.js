import { Client, Events, GatewayIntentBits, Options } from 'discord.js';
import { loadConfig } from './config.js';
import { Store } from './db.js';
import { createLogger } from './logger.js';
import { TicketService } from './service.js';
import { AiService } from './ai.js';
import { createHandler } from './handlers.js';

let client;
let store;
let timer;
let stopping = false;
const inFlight = new Set();
const logger = createLogger(process.env.LOG_LEVEL || 'info');
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  clearInterval(timer);
  const force = setTimeout(() => process.exit(code), 25000);
  force.unref();
  await client?.destroy();
  await Promise.race([
    Promise.allSettled([...inFlight]),
    new Promise((resolve) => {
      const timeout = setTimeout(resolve, 20000);
      timeout.unref();
    }),
  ]);
  store?.close();
  process.exitCode = code;
  clearTimeout(force);
  process.exit(code);
}

try {
  const config = loadConfig();
  store = new Store(config.databasePath);
  client = new Client({
    intents: [GatewayIntentBits.Guilds],
    allowedMentions: { parse: [], repliedUser: false },
    makeCache: Options.cacheWithLimits({
      ...Options.DefaultMakeCacheSettings,
      MessageManager: 0,
      GuildMemberManager: {
        maxSize: 100,
        keepOverLimit: (member) => member.id === member.client.user.id,
      },
      UserManager: { maxSize: 200, keepOverLimit: (user) => user.id === user.client.user.id },
      PresenceManager: 0,
      GuildEmojiManager: 0,
      ReactionManager: 0,
    }),
    rest: { timeout: 15000, retries: 2 },
  });
  const service = new TicketService(client, store, config, logger);
  const ai = new AiService(store, config, { logger });
  let maintaining = false;
  const maintain = async (full = false) => {
    if (maintaining || stopping) return;
    maintaining = true;
    try {
      await service.recover();
      if (full) await service.reconcileOpen();
      store.prune(config.retentionDays);
    } catch (error) {
      logger.error('maintenance_failed', { code: error.code || error.name });
    } finally {
      maintaining = false;
    }
  };
  const runMaintenance = (full) => {
    const pending = maintain(full);
    inFlight.add(pending);
    void pending.finally(() => inFlight.delete(pending));
    return pending;
  };
  client.once(Events.ClientReady, async (ready) => {
    if (ready.user.id !== config.clientId) {
      logger.error('client_id_mismatch');
      await stop(1);
      return;
    }
    logger.info('bot_ready', {
      count: ready.guilds.cache.size,
      rssMb: Math.round(process.memoryUsage().rss / 1048576),
    });
    ready.user.setPresence({
      activities: [{ name: 'sua central de atendimento', type: 3 }],
      status: 'online',
    });
    await runMaintenance(true);
    if (stopping) return;
    let cycles = 0;
    timer = setInterval(() => {
      void runMaintenance(++cycles % 60 === 0);
    }, 60000);
    timer.unref();
  });
  const handle = createHandler({ store, service, ai, config, logger });
  client.on(Events.InteractionCreate, (interaction) => {
    if (stopping) return;
    const pending = handle(interaction);
    inFlight.add(pending);
    void pending.finally(() => inFlight.delete(pending));
  });
  client.on(Events.ChannelDelete, (channel) => {
    try {
      const ticket = store.byChannel(channel.id);
      if (ticket) {
        store.finishClose(ticket.id);
        store.deleted(ticket.id);
      }
    } catch (error) {
      logger.warn('channel_delete_reconcile_failed', { code: error.code || error.name });
    }
  });
  client.on(Events.Error, (error) =>
    logger.error('discord_client_error', { code: error.code || error.name }),
  );
  client.on(Events.Warn, () => logger.warn('discord_client_warning'));
  process.on('SIGINT', () => void stop());
  process.on('SIGTERM', () => void stop());
  process.on('unhandledRejection', (error) => {
    logger.error('unhandled_rejection', { code: error?.code || error?.name });
    void stop(1);
  });
  process.on('uncaughtException', (error) => {
    logger.error('uncaught_exception', { code: error?.code || error?.name });
    void stop(1);
  });
  await client.login(config.token);
} catch (error) {
  // Erros de configuração são locais, sem incluir valores de credenciais.
  console.error(
    error.name === 'UserError'
      ? error.message
      : 'Não foi possível iniciar. Verifique a configuração e as permissões da hospedagem.',
  );
  await stop(1);
}
