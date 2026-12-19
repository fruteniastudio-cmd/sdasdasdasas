import { PermissionsBitField } from 'discord.js';
import { loadConfig } from '../src/config.js';
import { BOT_ACCESS } from '../src/permissions.js';

try {
  const config = loadConfig();
  const url = new URL('https://discord.com/oauth2/authorize');
  url.searchParams.set('client_id', config.clientId);
  url.searchParams.set('scope', 'bot applications.commands');
  url.searchParams.set('permissions', new PermissionsBitField(BOT_ACCESS).bitfield.toString());
  console.log(url.href);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
