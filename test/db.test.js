import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../src/db.js';
import { createStore, ids, openTicket, reserve } from './helpers.js';

test('settings updates preserve panel and AI preference', (t) => {
  const store = createStore(t);
  store.panel(ids.guild, 'panel-channel', 'panel-message');
  store.enableAi(ids.guild, true);
  store.configure(ids.guild, 'new-category', ids.role, ids.logs, 'archive');
  assert.equal(store.settings(ids.guild).ai_enabled, 1);
  assert.equal(store.settings(ids.guild).panel_message_id, 'panel-message');
  assert.equal(store.settings(ids.guild).archive_category_id, 'archive');
  assert.equal(store.settings(ids.otherGuild), undefined);
});
test('only one active ticket per person and guild, including creating and closing', (t) => {
  const store = createStore(t);
  const ticket = reserve(store);
  assert.throws(() => reserve(store), /preparado/);
  store.attach(ticket.id, ids.channel);
  assert.throws(() => reserve(store), /já tem/);
  store.beginClose(ticket.id, ids.user, 'Resolvido');
  assert.throws(() => reserve(store), /já tem/);
  assert.doesNotThrow(() => reserve(store, { guildId: ids.otherGuild }));
});
test('cooldown survives closed tickets and failed reservations', (t) => {
  const store = createStore(t);
  const ticket = reserve(store, {}, 100000);
  store.fail(ticket.id);
  assert.throws(() => reserve(store, {}, 120000), /Aguarde/);
  assert.doesNotThrow(() => reserve(store, {}, 160001));
});
test('guild capacity is enforced transactionally', (t) => {
  const store = createStore(t);
  for (let n = 0; n < 45; n++) reserve(store, { ownerId: `user-${n}` });
  assert.throws(() => reserve(store), /muitos atendimentos/);
});
test('claim uses atomic compare-and-set', (t) => {
  const store = createStore(t);
  const ticket = openTicket(store);
  store.claim(ticket.id, ids.staff);
  assert.throws(() => store.claim(ticket.id, 'another-staff'), /já foi assumido/);
  assert.equal(store.ticket(ticket.id).assignee_id, ids.staff);
});
test('closed ticket clears issue content and preserves minimal closure metadata', (t) => {
  const store = createStore(t);
  const ticket = openTicket(store);
  store.beginClose(ticket.id, ids.user, 'Problema resolvido');
  store.logMessage(ticket.id, 'log-1');
  store.finishClose(ticket.id);
  const closed = store.ticket(ticket.id);
  assert.equal(closed.status, 'closed');
  assert.equal(closed.subject, '');
  assert.equal(closed.description, '');
  assert.equal(closed.close_reason, 'Problema resolvido');
  assert.equal(closed.log_message_id, 'log-1');
  assert.equal(store.active(ids.guild, ids.user), undefined);
});
test('knowledge operations are isolated by guild', (t) => {
  const store = createStore(t);
  const id = store.saveArticle(ids.guild, 'Acesso', 'Resposta oficial de acesso.');
  assert.equal(store.article(id, ids.otherGuild), undefined);
  assert.throws(
    () => store.saveArticle(ids.otherGuild, 'Outro', 'Resposta alterada.', id),
    /não encontrado/,
  );
  assert.throws(() => store.deleteArticle(id, ids.otherGuild), /não encontrado/);
  assert.equal(store.knowledge(ids.guild).length, 1);
  store.saveArticle(ids.guild, 'Acesso atualizado', 'Resposta atualizada.', id);
  assert.equal(store.article(id, ids.guild).title, 'Acesso atualizado');
});
test('knowledge has a bounded size', (t) => {
  const store = createStore(t);
  for (let n = 0; n < 100; n++) store.saveArticle(ids.guild, `Artigo ${n}`, 'Conteúdo oficial.');
  assert.throws(() => store.saveArticle(ids.guild, 'Excedente', 'Não deve entrar.'), /100 artigos/);
});
test('AI quota persists by UTC day and never increments after rejection', (t) => {
  const store = createStore(t);
  const day = new Date('2026-12-19T23:59:00Z');
  store.reserveAi(ids.guild, ids.user, 3, 2, day);
  store.reserveAi(ids.guild, ids.user, 3, 2, day);
  assert.throws(() => store.reserveAi(ids.guild, ids.user, 3, 2, day), /limite diário/);
  store.reserveAi(ids.guild, ids.staff, 3, 2, day);
  assert.throws(() => store.reserveAi(ids.guild, 'third-user', 3, 2, day), /limite diário/);
  assert.doesNotThrow(() =>
    store.reserveAi(ids.guild, ids.user, 3, 2, new Date('2026-12-20T00:00:01Z')),
  );
});
test('pruning preserves Discord archives and cascades only deleted/failed records', (t) => {
  const store = createStore(t);
  const ticket = openTicket(store);
  store.addParticipant(ticket.id, ids.staff);
  store.audit(ticket, ids.user, 'opened');
  store.beginClose(ticket.id, ids.user, 'Resolvido');
  store.finishClose(ticket.id);
  const later = Date.now() + 100 * 86400000;
  store.prune(90, later);
  assert.ok(store.ticket(ticket.id));
  store.deleted(ticket.id);
  store.prune(90, later);
  assert.equal(store.ticket(ticket.id), undefined);
  assert.deepEqual(store.participants(ticket.id), []);
  assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM audit').get().n, 0);
});
test('failed transaction rolls back all changes', (t) => {
  const store = createStore(t);
  assert.throws(() =>
    store.transaction(() => {
      store.enableAi(ids.guild, true);
      throw new Error('rollback');
    }),
  );
  assert.equal(store.settings(ids.guild).ai_enabled, 0);
});
test('SQLite settings and pending recovery survive real file reopen', () => {
  const directory = mkdtempSync(join(tmpdir(), 'bot-ticket-test-'));
  const path = join(directory, 'test.sqlite');
  try {
    let store = new Store(path);
    store.configure(ids.guild, ids.category, ids.role, ids.logs);
    const ticket = reserve(store);
    store.close();
    store = new Store(path);
    assert.equal(store.pending()[0].id, ticket.id);
    assert.equal(store.settings(ids.guild).support_role_id, ids.role);
    store.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
