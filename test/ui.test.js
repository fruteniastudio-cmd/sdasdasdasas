import test from 'node:test';
import assert from 'node:assert/strict';
import { ContainerBuilder, ModalBuilder } from 'discord.js';
import { commandData } from '../src/commands.js';
import {
  articleModal,
  askModal,
  closeModal,
  closedCard,
  notice,
  openModal,
  panelCard,
  text,
  ticketCard,
} from '../src/ui.js';
import { ids } from './helpers.js';

const ticket = {
  id: 1,
  owner_id: ids.user,
  kind: 'suporte',
  subject: '*'.repeat(80),
  description: '_'.repeat(1000),
  created_at: Date.now(),
  close_reason: 'Atendimento concluído.',
  closed_by: ids.staff,
};
function inspect(value, result = { count: 0, text: 0 }) {
  result.count++;
  if (value.type === 10) {
    assert.ok(value.content.length <= 4000);
    result.text += value.content.length;
  }
  for (const child of value.components || []) inspect(child, result);
  return result;
}
test('actual Discord builders validate all Components V2 message layouts', () => {
  for (const payload of [
    panelCard(),
    ticketCard(ticket),
    ticketCard({ ...ticket, assignee_id: ids.staff, human_requested: 1 }),
    closedCard(ticket),
    notice('Teste', 'Mensagem privada'),
  ]) {
    assert.ok(payload.flags & 32768);
    assert.deepEqual(payload.allowedMentions.parse, []);
    assert.equal(payload.content, undefined);
    assert.equal(payload.embeds, undefined);
    const container = new ContainerBuilder(payload.components[0]).toJSON();
    const result = inspect(container);
    assert.ok(result.count <= 40);
    assert.ok(result.text <= 4000);
    assert.ok(!/[\u{1F300}-\u{1FAFF}]/u.test(JSON.stringify(container)));
  }
});
test('actual Discord builders validate all modal fields', () => {
  for (const value of [
    openModal('suporte'),
    closeModal(1),
    askModal(1),
    articleModal(),
    articleModal({ id: 1, title: 'Título', body: 'Resposta oficial.' }),
  ]) {
    const result = new ModalBuilder(value).toJSON();
    assert.ok(result.components.length <= 5);
    assert.ok(result.custom_id.length <= 100);
    for (const field of result.components) assert.equal(field.type, 18);
  }
});
test('user-provided Markdown and mentions are escaped', () => {
  const escaped = text('<@123> @everyone **texto** `segredo`\n');
  assert.ok(!escaped.includes('@everyone'));
  assert.ok(escaped.includes('\\*'));
  assert.ok(escaped.includes('\\<'));
  assert.ok(!escaped.includes('\n'));
});
test('commands are guild-only and admin command has default permissions', () => {
  const commands = commandData();
  assert.equal(commands.length, 2);
  for (const command of commands) assert.deepEqual(command.contexts, [0]);
  assert.equal(
    commands.find((command) => command.name === 'atendimento').default_member_permissions,
    '32',
  );
  assert.equal(
    commands.find((command) => command.name === 'ticket').default_member_permissions,
    undefined,
  );
});
