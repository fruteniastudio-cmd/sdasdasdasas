import { readFile, writeFile, rename, mkdir, copyFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { dirname } from 'node:path';
import { REST, Routes } from 'discord.js';
import { loadConfig } from '../src/config.js';

try {
  const config = loadConfig();
  const rest = new REST({ version: '10', timeout: 15000 }).setToken(config.token);
  const path = config.emojisPath;
  await mkdir(dirname(path), { recursive: true });
  try {
    await copyFile(
      new URL('../config/emojis.json', import.meta.url),
      path,
      constants.COPYFILE_EXCL,
    );
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  const route = Routes.applicationEmojis(config.clientId);
  const { items } = await rest.get(route);
  const emojis = {};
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
    await writeFile(`${path}.tmp`, `${JSON.stringify({ ...previous, ...emojis }, null, 2)}\n`);
    await rename(`${path}.tmp`, path);
    console.log(`Ícone ${key} disponível.`);
  }
  console.log(
    'IDs reais salvos no arquivo de emojis configurado. Reinicie o bot e atualize o painel.',
  );
} catch (error) {
  console.error(
    `Falha ao enviar ícones. Código: ${error.code || error.name}. Você pode executar o comando novamente.`,
  );
  process.exitCode = 1;
}
