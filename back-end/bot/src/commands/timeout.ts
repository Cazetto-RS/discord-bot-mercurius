import {
  InteractionContextType,
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";

import type { MercuriusCommand } from "../types/command.js";
import { openModerationModal } from "../modules/moderation/moderation-command.js";
import { parseDuration } from "../validation/duration.js";
import {
  MAX_TIMEOUT_SECONDS,
  MIN_DURATION_SECONDS,
} from "../validation/moderation.schema.js";

export const timeoutCommand = {
  data: new SlashCommandBuilder()
    .setName("timeout")
    .setDescription("Silencia um membro temporariamente, com auditoria.")
    .setContexts(InteractionContextType.Guild)
    .addUserOption((option) =>
      option
        .setName("usuario")
        .setDescription("Membro que receberá o timeout")
        .setRequired(true),
    )
    .addStringOption((option) =>
      option
        .setName("duracao")
        .setDescription("Ex.: 10m, 2h, 7d (de 1 minuto a 28 dias)")
        .setRequired(true),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const durationSeconds = parseDuration(
      interaction.options.getString("duracao", true),
    );

    if (
      durationSeconds === null ||
      durationSeconds < MIN_DURATION_SECONDS ||
      durationSeconds > MAX_TIMEOUT_SECONDS
    ) {
      await interaction.reply({
        content: "Duração inválida. Use de 1 minuto a 28 dias, por exemplo: 10m, 2h ou 7d.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await openModerationModal(interaction, "timeout", durationSeconds);
  },
} satisfies MercuriusCommand;
