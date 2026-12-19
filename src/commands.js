import {
  ChannelType,
  InteractionContextType,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from 'discord.js';
import { KINDS } from './ui.js';

const admin = new SlashCommandBuilder()
  .setName('atendimento')
  .setDescription('Administração da central de atendimento.')
  .setContexts(InteractionContextType.Guild)
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addSubcommand((sub) =>
    sub
      .setName('configurar')
      .setDescription('Definir canais e cargo da equipe.')
      .addChannelOption((option) =>
        option
          .setName('categoria')
          .setDescription('Categoria dos tickets privados.')
          .addChannelTypes(ChannelType.GuildCategory)
          .setRequired(true),
      )
      .addRoleOption((option) =>
        option.setName('equipe').setDescription('Cargo dos atendentes.').setRequired(true),
      )
      .addChannelOption((option) =>
        option
          .setName('registros')
          .setDescription('Canal privado de registros.')
          .addChannelTypes(ChannelType.GuildText)
          .setRequired(true),
      )
      .addChannelOption((option) =>
        option
          .setName('arquivo')
          .setDescription('Categoria opcional para tickets encerrados.')
          .addChannelTypes(ChannelType.GuildCategory),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('painel')
      .setDescription('Publicar ou atualizar a central.')
      .addChannelOption((option) =>
        option
          .setName('canal')
          .setDescription('Canal onde a central será publicada.')
          .addChannelTypes(ChannelType.GuildText)
          .setRequired(true),
      ),
  )
  .addSubcommand((sub) =>
    sub.setName('status').setDescription('Ver configuração e indicadores reais.'),
  )
  .addSubcommand((sub) =>
    sub
      .setName('ia')
      .setDescription('Habilitar ou desabilitar a IA neste servidor.')
      .addBooleanOption((option) =>
        option
          .setName('ativar')
          .setDescription('Disponibilizar a IA para os clientes.')
          .setRequired(true),
      ),
  )
  .addSubcommandGroup((group) =>
    group
      .setName('base')
      .setDescription('Base de respostas oficiais.')
      .addSubcommand((sub) =>
        sub.setName('adicionar').setDescription('Cadastrar uma resposta oficial.'),
      )
      .addSubcommand((sub) =>
        sub
          .setName('editar')
          .setDescription('Editar uma resposta oficial.')
          .addIntegerOption((option) =>
            option.setName('id').setDescription('ID do artigo.').setMinValue(1).setRequired(true),
          ),
      )
      .addSubcommand((sub) =>
        sub
          .setName('listar')
          .setDescription('Listar os artigos cadastrados.')
          .addIntegerOption((option) =>
            option
              .setName('pagina')
              .setDescription('Página da base de conhecimento.')
              .setMinValue(1)
              .setMaxValue(7),
          ),
      )
      .addSubcommand((sub) =>
        sub
          .setName('excluir')
          .setDescription('Excluir uma resposta oficial.')
          .addIntegerOption((option) =>
            option.setName('id').setDescription('ID do artigo.').setMinValue(1).setRequired(true),
          ),
      ),
  );

const ticket = new SlashCommandBuilder()
  .setName('ticket')
  .setDescription('Abrir e acompanhar seu atendimento.')
  .setContexts(InteractionContextType.Guild)
  .addSubcommand((sub) =>
    sub
      .setName('abrir')
      .setDescription('Iniciar um atendimento privado.')
      .addStringOption((option) =>
        option
          .setName('setor')
          .setDescription('Assunto do atendimento.')
          .setRequired(true)
          .addChoices(
            ...Object.entries(KINDS).map(([value, kind]) => ({ name: kind.label, value })),
          ),
      ),
  )
  .addSubcommand((sub) => sub.setName('meu').setDescription('Encontrar seu atendimento ativo.'))
  .addSubcommand((sub) =>
    sub.setName('ajuda').setDescription('Consultar uma resposta oficial com IA.'),
  )
  .addSubcommand((sub) => sub.setName('equipe').setDescription('Solicitar atendimento humano.'))
  .addSubcommand((sub) =>
    sub.setName('assumir').setDescription('Assumir o atendimento atual como atendente.'),
  )
  .addSubcommand((sub) =>
    sub.setName('encerrar').setDescription('Encerrar e preservar o histórico do atendimento.'),
  )
  .addSubcommand((sub) =>
    sub
      .setName('adicionar')
      .setDescription('Adicionar uma pessoa ao atendimento (equipe).')
      .addUserOption((option) =>
        option
          .setName('usuario')
          .setDescription('Pessoa que participará do atendimento.')
          .setRequired(true),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('remover')
      .setDescription('Remover uma pessoa adicionada ao atendimento (equipe).')
      .addUserOption((option) =>
        option
          .setName('usuario')
          .setDescription('Participante que será removido.')
          .setRequired(true),
      ),
  )
  .addSubcommand((sub) =>
    sub.setName('excluir').setDescription('Excluir o canal encerrado e seu histórico (equipe).'),
  );

export const commands = [admin, ticket];
export const commandData = () => commands.map((command) => command.toJSON());
