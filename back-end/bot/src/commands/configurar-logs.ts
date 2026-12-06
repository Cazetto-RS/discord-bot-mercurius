import {
  ChannelType,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";

import type { MercuriusCommand } from "../types/command.js";
import { saveLogChannel } from "../modules/moderation/moderation-settings.repository.js";
import { appendAuditEvent } from "../services/audit.service.js";
import { logger } from "../utils/logger.js";

export const configurarLogsCommand = {
  data: new SlashCommandBuilder()
    .setName("configurar-logs")
    .setDescription("Define o canal onde os registros de moderação serão publicados.")
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addChannelOption((option) =>
      option
        .setName("canal")
        .setDescription("Canal de texto dos logs")
        .addChannelTypes(ChannelType.GuildText)
        .setRequired(true),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.inCachedGuild()) {
      await interaction.reply({
        content: "Execute este comando em um servidor do Discord.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const guild = interaction.guild;

    // Não basta ManageGuild: somente o proprietário configura.
    if (interaction.user.id !== guild.ownerId) {
      await interaction.reply({
        content: "Somente o proprietário do servidor pode configurar os logs.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      const channel = await guild.channels.fetch(interaction.options.getChannel("canal", true).id);

      if (!channel || channel.type !== ChannelType.GuildText) {
        await interaction.editReply("Canal não encontrado neste servidor.");
        return;
      }

      const me = await guild.members.fetchMe();
      const canPost = channel
        .permissionsFor(me)
        ?.has([
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.EmbedLinks,
        ]);

      if (!canPost) {
        await interaction.editReply(
          "O Mercurius precisa das permissões Ver Canal, Enviar Mensagens e Inserir Links nesse canal.",
        );
        return;
      }

      await saveLogChannel(guild.id, channel.id);

      try {
        await appendAuditEvent({
          guildId: guild.id,
          module: "authorization",
          eventType: "log_channel_updated",
          actorId: interaction.user.id,
          targetUserId: null,
          moderationCaseId: null,
          source: "discord",
          result: "success",
          metadata: { channelId: channel.id },
        });
      } catch (auditError) {
        logger.error("Falha ao auditar a mudança do canal de logs", auditError);
      }

      await interaction.editReply(`Canal de logs definido: <#${channel.id}>`);
    } catch (error) {
      logger.error(`Falha ao configurar o canal de logs no servidor ${guild.id}`, error);
      await interaction.editReply("Não foi possível salvar a configuração. Tente novamente.");
    }
  },
} satisfies MercuriusCommand;
