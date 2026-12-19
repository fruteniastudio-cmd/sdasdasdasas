import test from 'node:test';
import assert from 'node:assert/strict';
import { AiService, retrieve, tokens } from '../src/ai.js';
import { config, createStore, ids, silentLogger } from './helpers.js';

function setup(t, fetchImpl) {
  const store = createStore(t);
  store.enableAi(ids.guild, true);
  const id = store.saveArticle(
    ids.guild,
    'Horário de atendimento',
    'O horário de atendimento é de segunda a sexta, das 9h às 18h.',
  );
  return { store, id, ai: new AiService(store, config, { fetchImpl, logger: silentLogger }) };
}
const response = (value) => ({
  ok: true,
  json: async () => ({
    status: 'completed',
    output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(value) }] }],
  }),
});

test('retrieval normalizes Portuguese accents and bounds context', () => {
  assert.ok(tokens('HORÁRIO de atendimento').includes('horario'));
  const articles = Array.from({ length: 10 }, (_, id) => ({
    id,
    title: 'Horário',
    body: 'Horário de atendimento.',
  }));
  assert.equal(retrieve('Qual o horário?', articles).length, 3);
  assert.equal(retrieve('Assunto inexistente', articles).length, 0);
});
test('AI returns exact official text, sends only question and bounded articles, disables storage', async (t) => {
  let request;
  const { ai, id } = setup(t, async (url, options) => {
    request = { url, ...options };
    return response({ action: 'answer', source_id: 1 });
  });
  const result = await ai.answer(ids.guild, ids.user, 'Qual o horário de atendimento?');
  assert.equal(result.article.id, id);
  assert.equal(
    result.article.body,
    'O horário de atendimento é de segunda a sexta, das 9h às 18h.',
  );
  const body = JSON.parse(request.body);
  assert.equal(body.store, false);
  assert.equal(body.text.format.strict, true);
  assert.equal(body.max_output_tokens, 150);
  assert.ok(request.signal instanceof AbortSignal);
  assert.ok(!request.body.includes(ids.user));
  assert.ok(!request.body.includes(ids.guild));
});
test('no matching knowledge makes zero external requests and uses no quota', async (t) => {
  let requests = 0;
  const { ai, store } = setup(t, async () => {
    requests++;
  });
  assert.deepEqual(await ai.answer(ids.guild, ids.user, 'Quero cancelar uma compra'), {
    action: 'handoff',
  });
  assert.equal(requests, 0);
  assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM ai_usage').get().n, 0);
});
for (const [name, data] of [
  ['unknown source', { action: 'answer', source_id: 999 }],
  ['source from wrong tenant', { action: 'answer', source_id: 2 }],
  ['handoff', { action: 'handoff', source_id: null }],
  ['invalid action', { action: 'invent', source_id: 1 }],
]) {
  test(`AI rejects ${name}`, async (t) => {
    const { ai, store } = setup(t, async () => response(data));
    store.saveArticle(ids.otherGuild, 'Horário privado', 'Conteúdo de outro servidor.');
    assert.deepEqual(await ai.answer(ids.guild, ids.user, 'Qual o horário de atendimento?'), {
      action: 'handoff',
    });
  });
}
for (const [name, fetchImpl, expected] of [
  ['HTTP 429', async () => ({ ok: false, status: 429 }), 'unavailable'],
  [
    'network timeout',
    async () => {
      throw new DOMException('timeout', 'TimeoutError');
    },
    'unavailable',
  ],
  [
    'invalid JSON',
    async () => ({
      ok: true,
      json: async () => {
        throw new SyntaxError();
      },
    }),
    'unavailable',
  ],
  [
    'truncated output',
    async () => ({ ok: true, json: async () => ({ status: 'incomplete' }) }),
    'handoff',
  ],
  [
    'refusal',
    async () => ({
      ok: true,
      json: async () => ({
        status: 'completed',
        output: [{ type: 'message', content: [{ type: 'refusal' }] }],
      }),
    }),
    'handoff',
  ],
]) {
  test(`provider ${name} has a safe fallback`, async (t) => {
    const { ai } = setup(t, fetchImpl);
    assert.deepEqual(await ai.answer(ids.guild, ids.user, 'Qual o horário de atendimento?'), {
      action: expected,
    });
  });
}
test('both global and guild AI switches are enforced', async (t) => {
  const { ai, store } = setup(t, async () => assert.fail('must not call provider'));
  store.enableAi(ids.guild, false);
  await assert.rejects(ai.answer(ids.guild, ids.user, 'Qual o horário?'), /desativada/);
  store.enableAi(ids.guild, true);
  const disabled = new AiService(store, { ...config, aiEnabled: false });
  await assert.rejects(disabled.answer(ids.guild, ids.user, 'Qual o horário?'), /desativada/);
});
test('AI concurrency is bounded without queuing extra paid requests', async (t) => {
  let resolve;
  const gate = new Promise((done) => {
    resolve = done;
  });
  const { store } = setup(t, async () => {});
  const ai = new AiService(
    store,
    { ...config, aiConcurrency: 1 },
    {
      fetchImpl: async () => {
        await gate;
        return response({ action: 'handoff', source_id: null });
      },
    },
  );
  const first = ai.answer(ids.guild, ids.user, 'Qual o horário?');
  await assert.rejects(ai.answer(ids.guild, ids.staff, 'Qual o horário?'), /ocupada/);
  resolve();
  await first;
  assert.equal(store.db.prepare('SELECT SUM(count) AS n FROM ai_usage').get().n, 1);
});
test('knowledge revoked during an in-flight request is not displayed', async (t) => {
  let storeRef;
  const { ai, store, id } = setup(t, async () => {
    storeRef.deleteArticle(1, ids.guild);
    return response({ action: 'answer', source_id: 1 });
  });
  storeRef = store;
  assert.equal(id, 1);
  assert.deepEqual(await ai.answer(ids.guild, ids.user, 'Qual o horário de atendimento?'), {
    action: 'handoff',
  });
});
