import { REST, Routes } from 'discord.js';
import { loadConfig } from '../src/config.js';
import { commandData } from '../src/commands.js';

try {
  const config = loadConfig();
  const rest = new REST({ version: '10', timeout: 15000 }).setToken(config.token);
  const route = config.guildId
    ? Routes.applicationGuildCommands(config.clientId, config.guildId)
    : Routes.applicationCommands(config.clientId);
  await rest.put(route, { body: commandData() });
  console.log(
    `Comandos registrados no escopo ${config.guildId ? 'do servidor configurado' : 'global'}.`,
  );
} catch (error) {
  console.error(
    `Falha ao registrar comandos. Código: ${error.code || error.name}. Confira .env e acesso ao servidor.`,
  );
  process.exitCode = 1;
}
