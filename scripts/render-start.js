import { spawn } from 'node:child_process';
import { access, copyFile, mkdir } from 'node:fs/promises';
import { constants } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.js';

export async function prepareRenderStorage(config) {
  const directories = new Set([
    dirname(config.databasePath),
    dirname(config.emojisPath),
    config.backupDirectory,
  ]);
  for (const directory of directories) {
    await mkdir(directory, { recursive: true });
    await access(directory, constants.W_OK);
  }
  try {
    await copyFile(
      new URL('../config/emojis.json', import.meta.url),
      config.emojisPath,
      constants.COPYFILE_EXCL,
    );
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
}

function runScript(name, env, signal) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(process.execPath, [fileURLToPath(new URL(name, import.meta.url))], {
      env,
      stdio: 'inherit',
      signal,
    });
    child.once('error', reject);
    child.once('exit', (code, exitSignal) => {
      if (code === 0 && !signal.aborted) resolveRun();
      else
        reject(
          Object.assign(new Error('Falha na preparação do bot.'), { code: code ?? exitSignal }),
        );
    });
  });
}

export async function startForRender({
  env = process.env,
  run = runScript,
  start = () => import('../src/index.js'),
  signal = new AbortController().signal,
} = {}) {
  const config = loadConfig(env);
  signal.throwIfAborted();
  await prepareRenderStorage(config);
  signal.throwIfAborted();
  await run('register.js', env, signal);
  signal.throwIfAborted();
  await run('emojis.js', env, signal);
  signal.throwIfAborted();
  await start();
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.on('SIGINT', cancel);
  process.on('SIGTERM', cancel);
  try {
    await startForRender({
      signal: controller.signal,
      start: async () => {
        process.off('SIGINT', cancel);
        process.off('SIGTERM', cancel);
        return import('../src/index.js');
      },
    });
  } catch (error) {
    if (!controller.signal.aborted) {
      console.error(
        error.name === 'UserError'
          ? error.message
          : `Não foi possível preparar o bot. Confira o disco, as variáveis e os logs anteriores. Código: ${error.code || error.name}.`,
      );
      process.exitCode = 1;
    }
  } finally {
    process.off('SIGINT', cancel);
    process.off('SIGTERM', cancel);
  }
}
