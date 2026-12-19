import { PermissionFlagsBits as P, PermissionsBitField } from 'discord.js';
import { invariant } from './errors.js';

export function isAdmin(interaction) {
  return Boolean(interaction.memberPermissions?.has(P.ManageGuild));
}
export function hasRole(interaction, roleId) {
  const roles = interaction.member?.roles;
  return Array.isArray(roles) ? roles.includes(roleId) : Boolean(roles?.cache?.has(roleId));
}
export const isStaff = (interaction, settings) =>
  isAdmin(interaction) || hasRole(interaction, settings?.support_role_id);
export function requireAdmin(interaction) {
  invariant(isAdmin(interaction), 'Você precisa da permissão Gerenciar servidor.');
}
export function requireStaff(interaction, settings) {
  invariant(isStaff(interaction, settings), 'Esta ação é exclusiva da equipe de atendimento.');
}
export function requireAccess(interaction, ticket, settings, store, { open = true } = {}) {
  invariant(
    ticket &&
      ticket.guild_id === interaction.guildId &&
      ticket.channel_id === interaction.channelId,
    'Use esta ação dentro do atendimento correspondente.',
  );
  invariant(!open || ticket.status === 'open', 'Este atendimento não está aberto.');
  invariant(
    ticket.owner_id === interaction.user.id ||
      isStaff(interaction, settings) ||
      store.participants(ticket.id).includes(interaction.user.id),
    'Você não participa deste atendimento.',
  );
}

export const MEMBER_ACCESS = [
  P.ViewChannel,
  P.SendMessages,
  P.ReadMessageHistory,
  P.AttachFiles,
  P.EmbedLinks,
];
export const BOT_ACCESS = [...MEMBER_ACCESS, P.ManageChannels, P.ManageRoles];
export const NO_THREADS = [P.CreatePublicThreads, P.CreatePrivateThreads, P.SendMessagesInThreads];
export function overwriteFingerprint(values) {
  return values
    .map(
      (item) =>
        `${item.id}:${item.type}:${PermissionsBitField.resolve(item.allow || 0n)}:${PermissionsBitField.resolve(item.deny || 0n)}`,
    )
    .sort()
    .join('|');
}
export function privateOverwrites(guildId, ownerId, roleId, botId) {
  return [
    { id: guildId, type: 0, deny: [P.ViewChannel] },
    { id: roleId, type: 0, allow: MEMBER_ACCESS, deny: NO_THREADS },
    { id: ownerId, type: 1, allow: MEMBER_ACCESS, deny: NO_THREADS },
    { id: botId, type: 1, allow: BOT_ACCESS },
  ];
}

export function requireBotPermissions(channel, member, permissions = MEMBER_ACCESS) {
  invariant(
    channel.permissionsFor(member)?.has(permissions),
    'O bot não tem as permissões necessárias nesse canal. Consulte a documentação de instalação.',
  );
}
