import { readFileSync } from 'node:fs';
import { snowflake } from './config.js';

export const COLORS = Object.freeze({
  brand: 0x8b9cf8,
  success: 0x65bea0,
  neutral: 0x545966,
  error: 0xdf8290,
});
export const KINDS = Object.freeze({
  suporte: {
    label: 'Suporte',
    description: 'Dúvidas e ajuda com nossos serviços',
    icon: 'support',
  },
  comercial: { label: 'Comercial', description: 'Informações antes de contratar', icon: 'ticket' },
  financeiro: { label: 'Financeiro', description: 'Pagamentos e cobranças', icon: 'lock' },
});
const KEYS = ['ticket', 'support', 'spark', 'lock', 'check', 'arrow'];
let emojis = {};

export function loadEmojis(path = new URL('../config/emojis.json', import.meta.url)) {
  const values = JSON.parse(readFileSync(path, 'utf8'));
  for (const key of KEYS) {
    if (values[key] !== null && values[key] !== undefined && !snowflake(values[key]))
      throw new Error(`ID de emoji inválido: ${key}`);
  }
  emojis = values;
  return values;
}
loadEmojis();
export const icon = (key) => (emojis[key] ? `<:bt_${key}:${emojis[key]}> ` : '');
export const text = (value) =>
  String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/([\\`*_{}\[\]<>~|])/g, '\\$1')
    .replace(/@/g, '@\u200b');
export const safeMentions = { parse: [], repliedUser: false };
export const row = (...components) => ({ type: 1, components });
export function button(customId, label, key, style = 2, disabled = false) {
  return {
    type: 2,
    custom_id: customId,
    label,
    style,
    disabled,
    ...(emojis[key] ? { emoji: { id: emojis[key], name: `bt_${key}` } } : {}),
  };
}
const display = (content) => ({ type: 10, content });
const divider = () => ({ type: 14, divider: true, spacing: 1 });

export function card(
  title,
  body,
  { actions = [], footer, color = COLORS.brand, ephemeral = false } = {},
) {
  return {
    flags: 32768 | (ephemeral ? 64 : 0),
    allowedMentions: safeMentions,
    components: [
      {
        type: 17,
        accent_color: color,
        components: [
          display(title),
          display(body),
          ...(actions.length ? [divider(), ...actions] : []),
          ...(footer ? [display(`-# ${footer}`)] : []),
        ],
      },
    ],
  };
}
export const notice = (title, body, error = false) =>
  card(`### ${title}`, body, { ephemeral: true, color: error ? COLORS.error : COLORS.brand });

export function panelCard() {
  return card(
    `## ${icon('ticket')}Central de atendimento`,
    'Um espaço para resolver o que você precisa.\nSelecione o assunto para conversar com nossa equipe.',
    {
      actions: [
        row({
          type: 3,
          custom_id: 'ticket:category',
          placeholder: 'Como podemos ajudar?',
          min_values: 1,
          max_values: 1,
          options: Object.entries(KINDS).map(([value, item]) => ({
            label: item.label,
            value,
            description: item.description,
            ...(emojis[item.icon]
              ? { emoji: { id: emojis[item.icon], name: `bt_${item.icon}` } }
              : {}),
          })),
        }),
      ],
      footer: 'Atendimento privado • Um ticket ativo por pessoa',
    },
  );
}

export function ticketCard(ticket) {
  return card(
    `## ${icon('ticket')}Atendimento ${String(ticket.id).padStart(5, '0')}`,
    `**${text(ticket.subject)}**\n${text(ticket.description)}\n\n` +
      `**Setor** ${KINDS[ticket.kind]?.label || 'Suporte'}\n**Cliente** <@${ticket.owner_id}>\n` +
      `**Responsável** ${ticket.assignee_id ? `<@${ticket.assignee_id}>` : 'Aguardando a equipe'}\n` +
      `**Acompanhamento** ${ticket.human_requested ? 'Atendimento humano solicitado' : 'Equipe disponível pelo botão abaixo'}`,
    {
      actions: [
        row(
          button(`ticket:claim:${ticket.id}`, 'Assumir', 'check', 2, Boolean(ticket.assignee_id)),
          button(
            `ticket:human:${ticket.id}`,
            'Chamar equipe',
            'support',
            1,
            Boolean(ticket.human_requested),
          ),
          button(`ticket:ask:${ticket.id}`, 'Ajuda com IA', 'spark'),
          button(`ticket:close:${ticket.id}`, 'Encerrar', 'lock', 2),
        ),
      ],
      footer: 'Não compartilhe senhas, tokens ou dados de cartão. A IA é opcional.',
    },
  );
}

export function modal(customId, title, fields) {
  return {
    custom_id: customId,
    title,
    components: fields.map(
      ({
        id,
        label,
        style = 1,
        required = true,
        max = 100,
        min = 1,
        value,
        placeholder,
        description,
      }) => ({
        type: 18,
        label,
        ...(description ? { description } : {}),
        component: {
          type: 4,
          custom_id: id,
          style,
          required,
          max_length: max,
          min_length: min,
          ...(value ? { value } : {}),
          ...(placeholder ? { placeholder } : {}),
        },
      }),
    ),
  };
}

export const openModal = (kind) =>
  modal(`ticket:open:${kind}`, 'Novo atendimento', [
    {
      id: 'subject',
      label: 'Assunto',
      max: 80,
      min: 3,
      placeholder: 'Descreva o assunto em poucas palavras',
    },
    {
      id: 'description',
      label: 'O que aconteceu?',
      style: 2,
      max: 1000,
      min: 10,
      placeholder: 'Conte os detalhes para agilizar seu atendimento',
    },
  ]);
export const closeModal = (id) =>
  modal(`ticket:finish:${id}`, 'Encerrar atendimento', [
    { id: 'reason', label: 'Motivo do encerramento', style: 2, max: 300, min: 3 },
  ]);
export const askModal = (id) =>
  modal(`ticket:answer:${id}`, 'Ajuda com IA', [
    {
      id: 'question',
      label: 'Qual é sua dúvida?',
      style: 2,
      max: 1000,
      min: 5,
      description: 'Sua pergunta será enviada à OpenAI. Não inclua dados pessoais ou segredos.',
    },
  ]);
export const articleModal = (article) =>
  modal(
    `admin:article:${article?.id || 'new'}`,
    article ? 'Editar conhecimento' : 'Novo conhecimento',
    [
      { id: 'title', label: 'Título', max: 80, min: 3, value: article?.title },
      {
        id: 'body',
        label: 'Resposta oficial',
        style: 2,
        max: 1500,
        min: 10,
        value: article?.body,
        description: 'Publique somente informações oficiais, sem dados de clientes.',
      },
    ],
  );

export function closedCard(ticket) {
  return card(
    `### ${icon('lock')}Atendimento ${String(ticket.id).padStart(5, '0')} encerrado`,
    `**Cliente** <@${ticket.owner_id}>\n**Encerrado por** <@${ticket.closed_by}>\n` +
      `**Responsável** ${ticket.assignee_id ? `<@${ticket.assignee_id}>` : 'Sem atribuição'}\n` +
      `**Motivo** ${text(ticket.close_reason)}\n**Aberto em** <t:${Math.floor(ticket.created_at / 1000)}:f>`,
    {
      color: COLORS.neutral,
      footer: 'Registro de encerramento • O histórico permanece no canal privado até a exclusão.',
    },
  );
}
