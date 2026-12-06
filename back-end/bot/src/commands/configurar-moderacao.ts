import {
  ChannelType,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import type { MercuriusCommand } from "../types/command.js";
import { saveCommandPolicy } from "../authorization/command-policy-writer.js";
import type { PolicyName } from "../modules/moderation/moderation-actions.js";
import { appendAuditEvent } from "../services/audit.service.js";
import { logger } from "../utils/logger.js";

/** Configuração da política de um comando de moderação, exclusiva do proprietário do servidor. */
function createConfigureCommand(commandName: PolicyName): MercuriusCommand {
  return {
    data: new SlashCommandBuilder()
      .setName(`configurar-${commandName}`)
      .setDescription(`Define o cargo mínimo e o canal permitido para /${commandName}.`)
      .setContexts(InteractionContextType.Guild)
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addRoleOption((option) =>
        option.setName("cargo")
          .setDescription(`Cargo mínimo para executar /${commandName}`)
          .setRequired(true),
      )
      .addChannelOption((option) =>
        option.setName("canal")
          .setDescription(`Canal de texto permitido para /${commandName}`)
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
      // Não basta ManageGuild: somente o proprietário configura a política.
      if (interaction.user.id !== guild.ownerId) {
        await interaction.reply({
          content: `Somente o proprietário do servidor pode configurar /${commandName}.`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const role = interaction.options.getRole("cargo", true);
      const channel = interaction.options.getChannel("canal", true);

      if (role.id === guild.id) {
        await interaction.reply({
          content: "Escolha um cargo diferente de @everyone.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      try {
        // Conferência no estado atual do Discord; não aceitar IDs de outro servidor.
        const [guildRole, guildChannel] = await Promise.all([
          guild.roles.fetch(role.id),
          guild.channels.fetch(channel.id),
        ]);

        if (!guildRole || !guildChannel || guildChannel.type !== ChannelType.GuildText) {
          await interaction.editReply("Cargo ou canal não encontrado neste servidor.");
          return;
        }

        await saveCommandPolicy({
          guild_id: guild.id,
          command_name: commandName,
          enabled: true,
          role_mode: "minimum",
          allowed_role_ids: [],
          minimum_role_id: guildRole.id,
          channel_mode: "allowlist",
          allowed_channel_ids: [guildChannel.id],
          blocked_channel_ids: [],
        });

        try {
          await appendAuditEvent({
            guildId: guild.id,
            module: "authorization",
            eventType: "policy_updated",
            actorId: interaction.user.id,
            targetUserId: null,
            moderationCaseId: null,
            source: "discord",
            result: "success",
            metadata: {
              commandName,
              minimumRoleId: guildRole.id,
              channelId: guildChannel.id,
            },
          });
        } catch (auditError) {
          logger.error("Falha ao auditar a mudança de política", auditError);
        }

        await interaction.editReply({
          content:
            `**Configuração de /${commandName} salva!**\n` +
            `Cargo mínimo: <@&${guildRole.id}>\n` +
            `Canal permitido: <#${guildChannel.id}>`,
        });
        logger.info(
          `Política /${commandName} alterada | Servidor: ${guild.id} | Responsável: ${interaction.user.id}`,
        );
      } catch (error) {
        // O erro real só vai ao log interno, nunca para a resposta do Discord.
        logger.error(`Falha ao configurar /${commandName} no servidor ${guild.id}`, error);
        await interaction.editReply("Não foi possível salvar a configuração. Tente novamente.");
      }
    },
  };
}

export const configurarBanCommand = createConfigureCommand("ban");
export const configurarKickCommand = createConfigureCommand("kick");
export const configurarTimeoutCommand = createConfigureCommand("timeout");
export const configurarWarnCommand = createConfigureCommand("warn");
