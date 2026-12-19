import { readFile, writeFile, rename } from 'node:fs/promises';
import { REST, Routes } from 'discord.js';
import { loadConfig } from '../src/config.js';

try {
  const config = loadConfig();
  const rest = new REST({ version: '10', timeout: 15000 }).setToken(config.token);
  const route = Routes.applicationEmojis(config.clientId);
  const { items } = await rest.get(route);
  const emojis = {};
  const path = new URL('../config/emojis.json', import.meta.url);
  for (const key of ['ticket', 'support', 'spark', 'lock', 'check', 'arrow']) {
    const name = `bt_${key}`;
    let emoji = items.find((item) => item.name === name);
    if (!emoji) {
      const image = await readFile(new URL(`../assets/icons/${key}.png`, import.meta.url));
      emoji = await rest.post(route, {
        body: { name, image: `data:image/png;base64,${image.toString('base64')}` },
      });
    }
    emojis[key] = emoji.id;
    // Checkpoint a cada emoji: é seguro executar novamente após interrupções.
    const previous = JSON.parse(await readFile(path, 'utf8'));
    await writeFile(
      new URL('../config/emojis.json.tmp', import.meta.url),
      `${JSON.stringify({ ...previous, ...emojis }, null, 2)}\n`,
    );
    await rename(new URL('../config/emojis.json.tmp', import.meta.url), path);
    console.log(`Ícone ${key} disponível.`);
  }
  console.log('IDs reais salvos em config/emojis.json. Reinicie o bot e atualize o painel.');
} catch (error) {
  console.error(
    `Falha ao enviar ícones. Código: ${error.code || error.name}. Você pode executar o comando novamente.`,
  );
  process.exitCode = 1;
}
