import { ChannelType, PermissionFlagsBits as P } from 'discord.js';
import { invariant, isUnknownChannel } from './errors.js';
import { KeyedLock } from './locks.js';
import {
  BOT_ACCESS,
  NO_THREADS,
  overwriteFingerprint,
  privateOverwrites,
  requireBotPermissions,
} from './permissions.js';
import { card, closedCard, panelCard, ticketCard } from './ui.js';
export const ticketTopic = (id) => `Atendimento #${id} • Bot ticket`;

export class TicketService {
  constructor(client, store, config, logger) {
    this.client = client;
    this.store = store;
    this.config = config;
    this.logger = logger;
    this.locks = new KeyedLock();
  }

  async configure(guild, settings) {
    return this.locks.run(`guild:${guild.id}`, async () => {
      const previous = this.store.settings(guild.id);
      const hasActive =
        this.store.hasChannels(guild.id) ||
        this.store.pending().some((ticket) => ticket.guild_id === guild.id);
      invariant(
        !previous || previous.support_role_id === settings.support_role_id || !hasActive,
        'Encerre e exclua os canais de tickets existentes antes de alterar o cargo da equipe.',
      );
      await this.validateSettings(guild, settings);
      this.store.configure(
        guild.id,
        settings.category_id,
        settings.support_role_id,
        settings.log_channel_id,
        settings.archive_category_id || null,
      );
    });
  }

  async validateSettings(guild, settings) {
    invariant(settings, 'A central ainda não foi configurada pela administração.');
    const [category, role, logs, me] = await Promise.all([
      guild.channels.fetch(settings.category_id),
      guild.roles.fetch(settings.support_role_id),
      guild.channels.fetch(settings.log_channel_id),
      guild.members.fetchMe(),
    ]);
    invariant(
      category?.type === ChannelType.GuildCategory,
      'A categoria de atendimento não existe mais. Avise a administração.',
    );
    invariant(
      role && role.id !== guild.id && !role.managed,
      'O cargo da equipe não é válido. Avise a administração.',
    );
    invariant(
      logs?.type === ChannelType.GuildText,
      'O canal de registros não existe mais. Avise a administração.',
    );
    invariant(
      !logs.permissionsFor(guild.roles.everyone)?.has(P.ViewChannel),
      'O canal de registros deve ser privado: negue Ver canal para @everyone.',
    );
    requireBotPermissions(category, me, BOT_ACCESS);
    requireBotPermissions(logs, me);
    if (settings.archive_category_id) {
      const archive = await guild.channels.fetch(settings.archive_category_id);
      invariant(
        archive?.type === ChannelType.GuildCategory && archive.id !== category.id,
        'Escolha uma categoria de arquivo diferente da categoria de tickets.',
      );
      requireBotPermissions(archive, me, BOT_ACCESS);
    }
    return { category, role, logs, me };
  }

  async open(interaction, input) {
    const { settings, me, ticket } = await this.locks.run(
      `guild:${interaction.guildId}`,
      async () => {
        const settings = this.store.settings(interaction.guildId);
        const { me, category } = await this.validateSettings(interaction.guild, settings);
        invariant(
          category.children.cache.size < 50,
          'A categoria está cheia. Peça à equipe para arquivar ou excluir canais encerrados.',
        );
        const ticket = this.store.reserve(
          { guildId: interaction.guildId, ownerId: interaction.user.id, ...input },
          this.config.ticketCooldown,
        );
        return { settings, me, ticket };
      },
    );
    return this.locks.run(ticket.id, async () => {
      let channel;
      try {
        channel = await interaction.guild.channels.create({
          name: `ticket-${String(ticket.id).padStart(5, '0')}`,
          type: ChannelType.GuildText,
          parent: settings.category_id,
          topic: ticketTopic(ticket.id),
          rateLimitPerUser: 2,
          permissionOverwrites: privateOverwrites(
            interaction.guildId,
            interaction.user.id,
            settings.support_role_id,
            me.id,
          ),
          reason: `Atendimento ${ticket.id}`,
        });
        this.store.attach(ticket.id, channel.id);
      } catch (error) {
        const definitive = error.status
          ? error.status >= 400 && error.status < 500 && error.status !== 429
          : [10003, 50001, 50013, 50035, 30013].includes(error.code);
        if (!channel && definitive) this.store.fail(ticket.id);
        throw error;
      }
      // Se a mensagem falhar, o canal e a reserva permanecem recuperáveis.
      const current = this.store.ticket(ticket.id);
      try {
        await this.ensureControl(current, channel);
      } catch (error) {
        this.logger.warn('control_send_failed', { ticketId: ticket.id, code: error.code });
      }
      this.store.audit(current, interaction.user.id, 'opened');
      return current;
    });
  }

  async ensureControl(ticket, channel) {
    if (ticket.control_message_id) {
      try {
        return await channel.messages.edit(ticket.control_message_id, ticketCard(ticket));
      } catch (error) {
        if (error.code !== 10008) throw error;
      }
    }
    // Evita duplicar controles se o processo caiu após o envio e antes do COMMIT local.
    const recent = await channel.messages.fetch({ limit: 25 });
    const existing = recent.find(
      (message) =>
        message.author.id === this.client.user.id &&
        message.components?.some((component) =>
          JSON.stringify(component.toJSON()).includes(`ticket:claim:${ticket.id}`),
        ),
    );
    const message = existing
      ? await existing.edit(ticketCard(ticket))
      : await channel.send(ticketCard(ticket));
    this.store.control(ticket.id, message.id);
    return message;
  }

  async refresh(ticket, channel) {
    try {
      await this.ensureControl(ticket, channel);
    } catch (error) {
      this.logger.warn('control_refresh_failed', { ticketId: ticket.id, code: error.code });
    }
  }

  async claim(ticket, actorId, channel) {
    return this.locks.run(ticket.id, async () => {
      this.store.claim(ticket.id, actorId);
      this.store.audit(ticket, actorId, 'claimed');
      await this.refresh(this.store.ticket(ticket.id), channel);
    });
  }

  async human(ticket, actorId, channel) {
    return this.locks.run(ticket.id, async () => {
      const current = this.store.ticket(ticket.id);
      invariant(current?.status === 'open', 'Este atendimento não está aberto.');
      invariant(!current.human_requested, 'A equipe já foi chamada para este atendimento.');
      const roleId = this.store.settings(ticket.guild_id)?.support_role_id;
      await channel.send({
        content: `${roleId ? `<@&${roleId}> ` : ''}O cliente solicitou atendimento da equipe.`,
        allowedMentions: { parse: [], roles: roleId ? [roleId] : [] },
      });
      this.store.human(ticket.id);
      this.store.audit(ticket, actorId, 'human_requested');
      await this.refresh(this.store.ticket(ticket.id), channel);
    });
  }

  async participant(ticket, target, actorId, channel, remove = false) {
    return this.locks.run(ticket.id, async () => {
      invariant(
        this.store.ticket(ticket.id)?.status === 'open',
        'Este atendimento não está aberto.',
      );
      invariant(
        target.id !== ticket.owner_id && !target.bot,
        'Escolha uma pessoa diferente do cliente e de contas de bot.',
      );
      const settings = this.store.settings(ticket.guild_id);
      const member = await channel.guild.members.fetch(target.id);
      invariant(
        !member.permissions.has(P.ManageGuild) && !member.roles.cache.has(settings.support_role_id),
        'Essa pessoa já pertence à equipe de atendimento.',
      );
      const participants = this.store.participants(ticket.id);
      if (remove) {
        invariant(
          participants.includes(target.id),
          'Essa pessoa não foi adicionada ao atendimento.',
        );
        await channel.permissionOverwrites.delete(
          target.id,
          `Participante removido por ${actorId}`,
        );
        this.store.removeParticipant(ticket.id, target.id);
      } else {
        invariant(participants.length < 10, 'Limite de 10 participantes extras atingido.');
        invariant(!participants.includes(target.id), 'Essa pessoa já participa do atendimento.');
        this.store.addParticipant(ticket.id, target.id);
        await channel.permissionOverwrites.edit(
          target.id,
          {
            ViewChannel: true,
            SendMessages: true,
            ReadMessageHistory: true,
            AttachFiles: true,
            EmbedLinks: true,
            CreatePublicThreads: false,
            CreatePrivateThreads: false,
            SendMessagesInThreads: false,
          },
          { reason: `Participante adicionado por ${actorId}` },
        );
      }
      this.store.audit(ticket, actorId, remove ? 'participant_removed' : 'participant_added');
    });
  }

  async close(ticket, actorId, reason, channel) {
    return this.locks.run(ticket.id, async () => {
      // Valida destino antes de reservar o encerramento. Falhas posteriores mantêm
      // status closing para nova tentativa durante a recuperação.
      const settings = this.store.settings(ticket.guild_id);
      invariant(settings, 'A central ainda não foi configurada.');
      const me = await channel.guild.members.fetchMe();
      requireBotPermissions(channel, me, BOT_ACCESS);
      await this.validateLogs(channel.guild, settings, me);
      this.store.beginClose(ticket.id, actorId, reason);
      return this.completeClose(this.store.ticket(ticket.id), channel);
    });
  }

  async validateLogs(guild, settings, me) {
    const logs = await guild.channels.fetch(settings.log_channel_id);
    invariant(logs?.type === ChannelType.GuildText, 'O canal de registros não está disponível.');
    requireBotPermissions(logs, me);
    invariant(
      !logs.permissionsFor(guild.roles.everyone)?.has(P.ViewChannel),
      'O canal de registros deve ser privado.',
    );
    return logs;
  }

  async completeClose(ticket, channel) {
    const guild = channel.guild;
    const settings = this.store.settings(ticket.guild_id);
    invariant(settings, 'A configuração do servidor não foi encontrada.');
    const me = await guild.members.fetchMe();
    requireBotPermissions(channel, me, BOT_ACCESS);
    const readOnlyDeny = [P.SendMessages, P.AddReactions, ...NO_THREADS];
    const read = [P.ViewChannel, P.ReadMessageHistory];
    const overwrites = [
      { id: guild.id, type: 0, deny: [P.ViewChannel] },
      { id: settings.support_role_id, type: 0, allow: read, deny: readOnlyDeny },
      { id: ticket.owner_id, type: 1, allow: read, deny: readOnlyDeny },
      ...this.store
        .participants(ticket.id)
        .map((id) => ({ id, type: 1, allow: read, deny: readOnlyDeny })),
      { id: me.id, type: 1, allow: BOT_ACCESS },
    ];
    let archive;
    if (settings.archive_category_id && channel.parentId !== settings.archive_category_id) {
      try {
        archive = await guild.channels.fetch(settings.archive_category_id);
      } catch (error) {
        if (!isUnknownChannel(error)) throw error;
      }
      if (archive?.type !== ChannelType.GuildCategory || archive.children.cache.size >= 50) {
        archive = null;
        this.logger.warn('archive_category_unavailable', { ticketId: ticket.id });
      }
    }
    await channel.edit({
      name: `encerrado-${String(ticket.id).padStart(5, '0')}`,
      ...(archive ? { parent: archive.id, lockPermissions: false } : {}),
      permissionOverwrites: overwrites,
      reason: `Encerramento do atendimento ${ticket.id}`,
    });
    const logs = await this.validateLogs(guild, settings, me);
    if (!ticket.log_message_id) {
      const recent = await logs.messages.fetch({ limit: 100 });
      const existing = recent.find(
        (message) =>
          message.author.id === this.client.user.id &&
          message.components?.some((component) =>
            JSON.stringify(component.toJSON()).includes(`<#${channel.id}>`),
          ),
      );
      const payload = closedCard(ticket);
      payload.components[0].components.push({
        type: 10,
        content: `**Canal de origem** <#${channel.id}>`,
      });
      const log = existing || (await logs.send(payload));
      this.store.logMessage(ticket.id, log.id);
    }
    if (ticket.control_message_id) {
      try {
        await channel.messages.edit(ticket.control_message_id, closedCard(ticket));
      } catch (error) {
        if (error.code !== 10008) throw error;
      }
    }
    this.store.finishClose(ticket.id);
    this.store.audit(ticket, ticket.closed_by, 'closed');
    return this.store.ticket(ticket.id);
  }

  async delete(ticket, actorId, channel) {
    return this.locks.run(ticket.id, async () => {
      const current = this.store.ticket(ticket.id);
      invariant(
        current?.status === 'closed' && current.log_message_id,
        'Encerre o atendimento e confirme o registro antes de excluir o canal.',
      );
      await channel.delete(`Exclusão do atendimento ${ticket.id} por ${actorId}`);
      this.store.deleted(ticket.id);
      this.store.audit(ticket, actorId, 'channel_deleted');
    });
  }

  async publishPanel(guild, channel) {
    return this.locks.run(`panel:${guild.id}`, async () => {
      const settings = this.store.settings(guild.id);
      await this.validateSettings(guild, settings);
      requireBotPermissions(channel, await guild.members.fetchMe());
      if (settings.panel_message_id && settings.panel_channel_id === channel.id) {
        try {
          const message = await channel.messages.edit(settings.panel_message_id, panelCard());
          return message;
        } catch (error) {
          if (error.code !== 10008) throw error;
        }
      }
      if (settings.panel_message_id && settings.panel_channel_id !== channel.id) {
        try {
          const previous = await guild.channels.fetch(settings.panel_channel_id);
          await previous?.messages.edit(
            settings.panel_message_id,
            card('### Central transferida', `Acesse a central em <#${channel.id}>.`),
          );
        } catch (error) {
          if (!isUnknownChannel(error) && error.code !== 10008) throw error;
        }
      }
      const message = await channel.send(panelCard());
      this.store.panel(guild.id, channel.id, message.id);
      return message;
    });
  }

  async recover() {
    // Uma passagem no início; novos ciclos tratam somente reservas pendentes.
    for (const snapshot of this.store.pending()) {
      await this.locks.run(snapshot.id, async () => {
        const ticket = this.store.ticket(snapshot.id);
        if (!ticket || !['creating', 'closing'].includes(ticket.status)) return;
        try {
          const guild = await this.client.guilds.fetch(ticket.guild_id);
          let channel;
          if (ticket.channel_id) channel = await guild.channels.fetch(ticket.channel_id);
          else {
            const channels = await guild.channels.fetch();
            channel = channels.find((item) => item?.topic === ticketTopic(ticket.id));
          }
          if (ticket.status === 'creating') {
            if (!channel) this.store.fail(ticket.id);
            else {
              this.store.attach(ticket.id, channel.id);
              await this.ensureControl(this.store.ticket(ticket.id), channel);
            }
          } else if (!channel) {
            this.store.finishClose(ticket.id);
            this.store.deleted(ticket.id);
          } else await this.completeClose(this.store.ticket(ticket.id), channel);
        } catch (error) {
          if (isUnknownChannel(error)) {
            if (ticket.status === 'creating') this.store.fail(ticket.id);
            else {
              this.store.finishClose(ticket.id);
              this.store.deleted(ticket.id);
            }
          } else
            this.logger.warn('ticket_recovery_pending', { ticketId: ticket.id, code: error.code });
        }
      });
    }
  }

  async reconcileOpen() {
    for (const ticket of this.store.openTickets()) {
      await this.locks.run(ticket.id, async () => {
        if (this.store.ticket(ticket.id)?.status !== 'open') return;
        try {
          const guild = await this.client.guilds.fetch(ticket.guild_id);
          const channel = await guild.channels.fetch(ticket.channel_id);
          if (!channel) {
            this.store.finishClose(ticket.id);
            this.store.deleted(ticket.id);
            return;
          }
          const settings = this.store.settings(ticket.guild_id);
          if (settings) {
            const expected = [
              ...privateOverwrites(
                guild.id,
                ticket.owner_id,
                settings.support_role_id,
                this.client.user.id,
              ),
              ...this.store
                .participants(ticket.id)
                .map((id) => ({
                  id,
                  type: 1,
                  allow: [
                    P.ViewChannel,
                    P.SendMessages,
                    P.ReadMessageHistory,
                    P.AttachFiles,
                    P.EmbedLinks,
                  ],
                  deny: NO_THREADS,
                })),
            ];
            if (
              overwriteFingerprint(expected) !==
              overwriteFingerprint([...channel.permissionOverwrites.cache.values()])
            ) {
              await channel.permissionOverwrites.set(
                expected,
                'Sincronização dos acessos do atendimento',
              );
            }
          }
          // Repara a janela entre o envio e a persistência do controle.
          if (!ticket.control_message_id) await this.ensureControl(ticket, channel);
        } catch (error) {
          if (isUnknownChannel(error)) {
            this.store.finishClose(ticket.id);
            this.store.deleted(ticket.id);
          } else
            this.logger.warn('ticket_reconcile_failed', { ticketId: ticket.id, code: error.code });
        }
      });
    }
  }
}
