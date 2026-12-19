import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UserError } from './errors.js';

export function resolveEmojisPath(env = process.env) {
  return env.EMOJIS_PATH
    ? resolve(env.EMOJIS_PATH)
    : fileURLToPath(new URL('../config/emojis.json', import.meta.url));
}

export const snowflake = (value) => typeof value === 'string' && /^[1-9]\d{16,19}$/.test(value);

function integer(env, name, fallback, min, max) {
  const value = env[name] === undefined || env[name] === '' ? fallback : Number(env[name]);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new UserError(`${name} deve ser um inteiro entre ${min} e ${max}.`);
  }
  return value;
}

export function loadConfig(env = process.env, { credentials = true } = {}) {
  if (credentials && (!env.DISCORD_TOKEN || !snowflake(env.DISCORD_CLIENT_ID))) {
    throw new UserError('Configure DISCORD_TOKEN e DISCORD_CLIENT_ID no arquivo .env.');
  }
  if (env.DISCORD_GUILD_ID && !snowflake(env.DISCORD_GUILD_ID)) {
    throw new UserError('DISCORD_GUILD_ID inválido.');
  }
  if (env.AI_ENABLED && !['true', 'false'].includes(env.AI_ENABLED)) {
    throw new UserError('AI_ENABLED deve ser true ou false.');
  }
  const aiEnabled = env.AI_ENABLED === 'true';
  if (aiEnabled && !env.OPENAI_API_KEY)
    throw new UserError('Configure OPENAI_API_KEY para habilitar a IA.');
  return Object.freeze({
    token: env.DISCORD_TOKEN,
    clientId: env.DISCORD_CLIENT_ID,
    guildId: env.DISCORD_GUILD_ID || null,
    databasePath: resolve(env.DATABASE_PATH || './data/bot-ticket.sqlite'),
    emojisPath: resolveEmojisPath(env),
    backupDirectory: resolve(env.BACKUP_DIRECTORY || './backups'),
    aiEnabled,
    apiKey: env.OPENAI_API_KEY,
    model: env.OPENAI_MODEL || 'gpt-6-luna',
    dailyGuildLimit: integer(env, 'AI_DAILY_GUILD_LIMIT', 100, 1, 10000),
    dailyUserLimit: integer(env, 'AI_DAILY_USER_LIMIT', 10, 1, 1000),
    aiConcurrency: integer(env, 'AI_CONCURRENCY', 2, 1, 8),
    aiTimeoutMs: integer(env, 'AI_TIMEOUT_MS', 20000, 1000, 60000),
    ticketCooldown: integer(env, 'TICKET_COOLDOWN_SECONDS', 60, 10, 3600) * 1000,
    retentionDays: integer(env, 'RETENTION_DAYS', 90, 1, 3650),
    logLevel: ['debug', 'info', 'warn', 'error'].includes(env.LOG_LEVEL) ? env.LOG_LEVEL : 'info',
  });
}
