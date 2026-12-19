import { readdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

async function files(directory) {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = new URL(entry.name + (entry.isDirectory() ? '/' : ''), directory);
    if (entry.isDirectory()) result.push(...(await files(path)));
    else if (entry.name.endsWith('.js')) result.push(fileURLToPath(path));
  }
  return result;
}
const paths = (
  await Promise.all(
    ['../src/', '../scripts/', '../test/'].map((path) => files(new URL(path, import.meta.url))),
  )
).flat();
for (const path of paths) {
  const result = spawnSync(process.execPath, ['--check', path], { stdio: 'inherit' });
  if (result.status !== 0) process.exit(1);
}
console.log(`${paths.length} arquivos JavaScript verificados.`);
