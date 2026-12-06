import {
  EmbedBuilder,
  InteractionContextType,
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";

import type { MercuriusCommand } from "../types/command.js";
import { authorizeSlashCommand } from "../modules/moderation/moderation-command.js";
import { listUserCases } from "../modules/moderation/moderation.repository.js";

const STATUS_MARK: Record<string, string> = { success: "✅", pending: "⏳", failed: "❌" };

export const historicoCommand = {
  data: new SlashCommandBuilder()
    .setName("historico")
    .setDescription("Mostra o histórico de moderação de um usuário neste servidor.")
    .setContexts(InteractionContextType.Guild)
    .addUserOption((option) =>
      option
        .setName("usuario")
        .setDescription("Usuário consultado")
        .setRequired(true),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    // Usa a política de /warn: quem pode avisar pode consultar o histórico.
    const guild = await authorizeSlashCommand(interaction, "historico");
    if (!guild) return;

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const user = interaction.options.getUser("usuario", true);
    const cases = await listUserCases(guild.id, user.id, 10);

    if (cases.length === 0) {
      await interaction.editReply(`Nenhum registro de moderação para <@${user.id}>.`);
      return;
    }

    const lines = cases.map((item) => {
      const unix = Math.floor(new Date(item.createdAt).getTime() / 1000);
      const reason = item.reason.length > 90 ? `${item.reason.slice(0, 87)}...` : item.reason;

      return (
        `${STATUS_MARK[item.status] ?? "•"} <t:${unix}:d> **${item.action}** ` +
        `por <@${item.moderatorId}> — ${reason} \`${item.id.slice(0, 8)}\``
      );
    });

    const embed = new EmbedBuilder()
      .setTitle(`Histórico de ${user.username}`)
      .setDescription(lines.join("\n"))
      .setFooter({ text: `${cases.length} registro(s) mais recentes` });

    await interaction.editReply({ embeds: [embed] });
  },
} satisfies MercuriusCommand;
