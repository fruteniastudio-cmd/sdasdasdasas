import { ChannelType } from 'discord.js';
import { UserError, invariant } from './errors.js';
import { isStaff, requireAccess, requireAdmin, requireStaff } from './permissions.js';
import { RateLimiter } from './locks.js';
import {
  articleModal,
  askModal,
  button,
  card,
  closeModal,
  icon,
  KINDS,
  modal,
  notice,
  openModal,
  row,
  text,
} from './ui.js';

export function createHandler({ store, service, ai, config, logger }) {
  const limiter = new RateLimiter();

  function context(interaction, expectedId, options) {
    const ticket = expectedId
      ? store.ticket(Number(expectedId))
      : store.byChannel(interaction.channelId);
    const settings = store.settings(interaction.guildId);
    requireAccess(interaction, ticket, settings, store, options);
    return { ticket, settings };
  }
  async function defer(interaction) {
    await interaction.deferReply({ flags: 64 });
  }
  async function reply(interaction, payload) {
    if (interaction.deferred || interaction.replied)
      return interaction.editReply({ ...payload, flags: payload.flags & ~64 });
    return interaction.reply(payload);
  }
  async function action(interaction, actionName, id) {
    const { ticket, settings } = context(interaction, id, { open: actionName !== 'delete' });
    if (actionName === 'claim') requireStaff(interaction, settings);
    if (actionName === 'delete') {
      requireStaff(interaction, settings);
      invariant(ticket.status === 'closed', 'Encerre o atendimento antes de excluir o canal.');
      return interaction.showModal(
        modal(`ticket:destroy:${ticket.id}`, 'Excluir atendimento', [
          {
            id: 'confirmation',
            label: `Digite EXCLUIR ${ticket.id}`,
            max: 40,
            description:
              'Apaga o canal e todas as mensagens. Mantém somente o registro de encerramento.',
          },
        ]),
      );
    }
    if (actionName === 'close') {
      invariant(
        ticket.owner_id === interaction.user.id || isStaff(interaction, settings),
        'Somente o cliente ou a equipe pode encerrar.',
      );
      return interaction.showModal(closeModal(ticket.id));
    }
    if (actionName === 'ask') {
      invariant(
        config.aiEnabled && settings?.ai_enabled,
        'A ajuda com IA está desativada. Use Chamar equipe.',
      );
      return interaction.showModal(askModal(ticket.id));
    }
    await defer(interaction);
    if (actionName === 'claim') {
      await service.claim(ticket, interaction.user.id, interaction.channel);
      return reply(
        interaction,
        notice('Atendimento assumido', 'Você é o responsável por este atendimento.'),
      );
    }
    if (actionName === 'human') {
      await service.human(ticket, interaction.user.id, interaction.channel);
      return reply(
        interaction,
        notice(
          'Equipe chamada',
          'Sua solicitação foi registrada. Aguarde a resposta de um atendente.',
        ),
      );
    }
    throw new UserError('Esta ação não está disponível.');
  }

  async function adminCommand(interaction) {
    requireAdmin(interaction);
    const sub = interaction.options.getSubcommand();
    const group = interaction.options.getSubcommandGroup(false);
    if (group === 'base') {
      const id = interaction.options.getInteger('id');
      if (sub === 'adicionar') return interaction.showModal(articleModal());
      if (sub === 'editar') {
        const article = store.article(id, interaction.guildId);
        invariant(article, 'Artigo não encontrado neste servidor.');
        return interaction.showModal(articleModal(article));
      }
      if (sub === 'excluir') {
        store.deleteArticle(id, interaction.guildId);
        return reply(interaction, notice('Conhecimento removido', `O artigo #${id} foi excluído.`));
      }
      const articles = store.knowledge(interaction.guildId);
      const page = interaction.options.getInteger('pagina') || 1;
      const pages = Math.max(1, Math.ceil(articles.length / 15));
      invariant(page <= pages, `A base tem ${pages} página(s).`);
      return reply(
        interaction,
        notice(
          `Base de conhecimento · ${page}/${pages}`,
          articles.length
            ? articles
                .slice((page - 1) * 15, page * 15)
                .map((article) => `\`#${article.id}\` ${text(article.title)}`)
                .join('\n') + (pages > 1 ? '\n\nUse a opção `pagina` para navegar.' : '')
            : 'Nenhuma resposta cadastrada. Use `/atendimento base adicionar`.',
        ),
      );
    }
    if (sub === 'configurar') {
      await defer(interaction);
      const category = interaction.options.getChannel('categoria', true);
      const role = interaction.options.getRole('equipe', true);
      const logs = interaction.options.getChannel('registros', true);
      const archive = interaction.options.getChannel('arquivo');
      invariant(
        category.type === ChannelType.GuildCategory && logs.type === ChannelType.GuildText,
        'Selecione uma categoria e um canal de texto válidos.',
      );
      invariant(
        category.guildId === interaction.guildId && logs.guildId === interaction.guildId,
        'Os canais devem pertencer a este servidor.',
      );
      await service.configure(interaction.guild, {
        category_id: category.id,
        support_role_id: role.id,
        log_channel_id: logs.id,
        archive_category_id: archive?.id,
      });
      return reply(
        interaction,
        notice(
          'Central configurada',
          `**Tickets** <#${category.id}>\n**Equipe** <@&${role.id}>\n**Registros** <#${logs.id}>\n\nPublique a central com \`/atendimento painel\`.`,
        ),
      );
    }
    if (sub === 'painel') {
      await defer(interaction);
      const channel = interaction.options.getChannel('canal', true);
      const message = await service.publishPanel(interaction.guild, channel);
      return reply(interaction, notice('Central publicada', `[Abrir painel](${message.url})`));
    }
    const settings = store.settings(interaction.guildId);
    invariant(settings, 'Configure a central com `/atendimento configurar`.');
    if (sub === 'ia') {
      const enabled = interaction.options.getBoolean('ativar', true);
      invariant(
        !enabled || config.aiEnabled,
        'Habilite AI_ENABLED e configure OPENAI_API_KEY na hospedagem primeiro.',
      );
      invariant(
        !enabled || store.knowledge(interaction.guildId).length > 0,
        'Cadastre respostas oficiais antes de ativar a IA.',
      );
      store.enableAi(interaction.guildId, enabled);
      return reply(
        interaction,
        notice(
          'Preferência salva',
          `A ajuda com IA está ${enabled ? 'ativada' : 'desativada'} neste servidor.`,
        ),
      );
    }
    const stats = store.stats(interaction.guildId);
    return reply(
      interaction,
      notice(
        'Central de atendimento',
        `**Abertos** ${stats.active || 0} · **Encerrados** ${stats.closed || 0}\n` +
          `**Categoria** <#${settings.category_id}>\n**Equipe** <@&${settings.support_role_id}>\n**Registros** <#${settings.log_channel_id}>\n` +
          `**IA** ${config.aiEnabled && settings.ai_enabled ? 'Ativada' : 'Desativada'}\n` +
          `**Conhecimento** ${store.knowledge(interaction.guildId).length} artigos\n**Memória do processo** ${Math.round(process.memoryUsage().rss / 1048576)} MB`,
      ),
    );
  }

  async function ticketCommand(interaction) {
    const sub = interaction.options.getSubcommand();
    if (sub === 'abrir') {
      invariant(store.settings(interaction.guildId), 'A central ainda não foi configurada.');
      return interaction.showModal(openModal(interaction.options.getString('setor', true)));
    }
    if (sub === 'meu') {
      const active = store.active(interaction.guildId, interaction.user.id);
      return reply(
        interaction,
        notice(
          'Seu atendimento',
          active?.channel_id
            ? `Continue em <#${active.channel_id}>.`
            : active
              ? 'Seu atendimento está sendo preparado.'
              : 'Você não tem atendimento ativo. Use `/ticket abrir`.',
        ),
      );
    }
    if (['adicionar', 'remover'].includes(sub)) {
      const { ticket, settings } = context(interaction);
      requireStaff(interaction, settings);
      const target = interaction.options.getUser('usuario', true);
      await defer(interaction);
      await service.participant(
        ticket,
        target,
        interaction.user.id,
        interaction.channel,
        sub === 'remover',
      );
      return reply(
        interaction,
        notice(
          'Participantes atualizados',
          `<@${target.id}> ${sub === 'remover' ? 'foi removido do' : 'foi adicionado ao'} atendimento.`,
        ),
      );
    }
    const mapping = {
      ajuda: 'ask',
      equipe: 'human',
      assumir: 'claim',
      encerrar: 'close',
      excluir: 'delete',
    };
    invariant(mapping[sub], 'Comando não reconhecido.');
    return action(interaction, mapping[sub]);
  }

  async function modalSubmit(interaction) {
    const parts = interaction.customId.split(':');
    const [namespace, type, id] = parts;
    if (namespace === 'admin' && type === 'article') {
      requireAdmin(interaction);
      const title = interaction.fields.getTextInputValue('title').trim();
      const body = interaction.fields.getTextInputValue('body').trim();
      invariant(
        title.length >= 3 && title.length <= 80 && body.length >= 10 && body.length <= 1500,
        'Revise o título e a resposta oficial.',
      );
      invariant(id === 'new' || /^[1-9]\d*$/.test(id), 'Artigo inválido.');
      const articleId = store.saveArticle(
        interaction.guildId,
        title,
        body,
        id === 'new' ? null : Number(id),
      );
      return reply(
        interaction,
        notice('Conhecimento salvo', `Artigo #${articleId}: **${text(title)}**`),
      );
    }
    invariant(namespace === 'ticket', 'Formulário não reconhecido.');
    if (type === 'open') {
      invariant(Object.hasOwn(KINDS, id), 'Setor inválido.');
      const subject = interaction.fields.getTextInputValue('subject').trim();
      const description = interaction.fields.getTextInputValue('description').trim();
      invariant(
        subject.length >= 3 &&
          subject.length <= 80 &&
          description.length >= 10 &&
          description.length <= 1000,
        'Revise o assunto e os detalhes do atendimento.',
      );
      await defer(interaction);
      const ticket = await service.open(interaction, { kind: id, subject, description });
      return reply(
        interaction,
        notice('Atendimento criado', `Seu espaço está pronto em <#${ticket.channel_id}>.`),
      );
    }
    invariant(/^[1-9]\d*$/.test(id), 'Atendimento inválido.');
    const { ticket, settings } = context(interaction, id, { open: type !== 'destroy' });
    if (type === 'finish') {
      invariant(
        ticket.owner_id === interaction.user.id || isStaff(interaction, settings),
        'Somente o cliente ou a equipe pode encerrar.',
      );
      const reason = interaction.fields.getTextInputValue('reason').trim();
      invariant(
        reason.length >= 3 && reason.length <= 300,
        'Informe um motivo entre 3 e 300 caracteres.',
      );
      await defer(interaction);
      await service.close(ticket, interaction.user.id, reason, interaction.channel);
      return reply(
        interaction,
        notice(
          'Atendimento encerrado',
          'O histórico foi preservado neste canal privado. A equipe pode excluir o canal quando necessário.',
        ),
      );
    }
    if (type === 'destroy') {
      requireStaff(interaction, settings);
      invariant(
        interaction.fields.getTextInputValue('confirmation').trim() === `EXCLUIR ${ticket.id}`,
        'A confirmação não corresponde ao atendimento.',
      );
      await defer(interaction);
      await reply(
        interaction,
        notice(
          'Exclusão confirmada',
          'O canal e as mensagens serão excluídos. O registro de encerramento será mantido.',
        ),
      );
      return service.delete(ticket, interaction.user.id, interaction.channel);
    }
    if (type === 'answer') {
      const question = interaction.fields.getTextInputValue('question').trim();
      invariant(
        limiter.take(`ai:${interaction.guildId}:${interaction.user.id}`, 15000),
        'Aguarde 15 segundos antes de outra consulta à IA.',
      );
      await defer(interaction);
      const result = await ai.answer(interaction.guildId, interaction.user.id, question);
      // A pergunta não é persistida nem publicada no canal.
      const current = store.ticket(ticket.id);
      invariant(
        current?.status === 'open',
        'O atendimento foi encerrado enquanto a consulta era processada.',
      );
      if (result.action === 'answer') {
        store.audit(ticket, interaction.user.id, 'ai_article_selected');
        return reply(
          interaction,
          card(`### ${icon('spark')}${text(result.article.title)}`, text(result.article.body), {
            ephemeral: true,
            actions: [row(button(`ticket:human:${ticket.id}`, 'Preciso da equipe', 'support'))],
            footer: `Resposta oficial #${result.article.id} • Selecionada com IA`,
          }),
        );
      }
      return reply(
        interaction,
        card(
          '### Vamos chamar a equipe?',
          result.action === 'unavailable'
            ? 'A ajuda com IA está indisponível no momento. A equipe pode continuar seu atendimento.'
            : 'Não encontrei uma resposta oficial suficiente para sua dúvida. Um atendente poderá ajudar.',
          {
            ephemeral: true,
            actions: [row(button(`ticket:human:${ticket.id}`, 'Chamar equipe', 'support', 1))],
          },
        ),
      );
    }
    throw new UserError('Formulário não reconhecido.');
  }

  return async (interaction) => {
    if (
      !interaction.isChatInputCommand() &&
      !interaction.isButton() &&
      !interaction.isStringSelectMenu() &&
      !interaction.isModalSubmit()
    )
      return;
    try {
      invariant(
        interaction.inGuild() && interaction.guild,
        'Este bot funciona dentro de servidores.',
      );
      invariant(
        limiter.take(`interaction:${interaction.user.id}`, 800),
        'Aguarde um instante antes de continuar.',
      );
      if (interaction.isChatInputCommand()) {
        if (interaction.commandName === 'atendimento') return await adminCommand(interaction);
        if (interaction.commandName === 'ticket') return await ticketCommand(interaction);
      } else if (interaction.isStringSelectMenu()) {
        invariant(interaction.customId === 'ticket:category', 'Menu não reconhecido.');
        const settings = store.settings(interaction.guildId);
        invariant(
          settings?.panel_message_id === interaction.message.id &&
            settings?.panel_channel_id === interaction.channelId,
          'Este painel foi substituído. Acesse a central atual.',
        );
        invariant(Object.hasOwn(KINDS, interaction.values[0]), 'Setor inválido.');
        return await interaction.showModal(openModal(interaction.values[0]));
      } else if (interaction.isButton()) {
        const [namespace, name, id] = interaction.customId.split(':');
        invariant(
          namespace === 'ticket' &&
            ['claim', 'human', 'ask', 'close'].includes(name) &&
            /^[1-9]\d*$/.test(id),
          'Botão não reconhecido.',
        );
        return await action(interaction, name, id);
      } else return await modalSubmit(interaction);
      throw new UserError('Comando não reconhecido.');
    } catch (error) {
      logger[error instanceof UserError ? 'info' : 'error']('interaction_failed', {
        interactionId: interaction.id,
        code: error.code || error.name,
      });
      const message =
        error instanceof UserError
          ? error.message
          : 'Não foi possível concluir agora. A equipe pode verificar as permissões e os registros do bot. Criações ou encerramentos interrompidos serão verificados novamente.';
      try {
        await reply(interaction, notice('Não foi possível continuar', message, true));
      } catch (replyError) {
        logger.warn('interaction_reply_failed', {
          interactionId: interaction.id,
          code: replyError.code,
        });
      }
    }
  };
}
