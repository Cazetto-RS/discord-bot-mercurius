import {
  InteractionContextType,
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";

import type { MercuriusCommand } from "../types/command.js";
import { openModerationModal } from "../modules/moderation/moderation-command.js";
import { MAX_TEMP_BAN_SECONDS } from "../validation/ban.schema.js";
import { parseDuration } from "../validation/duration.js";
import { MIN_DURATION_SECONDS } from "../validation/moderation.schema.js";

export const banCommand = {
  data: new SlashCommandBuilder()
    .setName("ban")
    .setDescription("Bane um membro de forma permanente ou temporária, com auditoria.")
    .setContexts(InteractionContextType.Guild)
    .addUserOption((option) =>
      option
        .setName("usuario")
        .setDescription("Membro que será banido")
        .setRequired(true),
    )
    .addStringOption((option) =>
      option
        .setName("duracao")
        .setDescription("Ex.: 30m, 12h, 7d, 2w. Sem duração = banimento permanente")
        .setRequired(false),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const rawDuration = interaction.options.getString("duracao");
    let durationSeconds: number | null = null;

    if (rawDuration !== null) {
      durationSeconds = parseDuration(rawDuration);

      if (
        durationSeconds === null ||
        durationSeconds < MIN_DURATION_SECONDS ||
        durationSeconds > MAX_TEMP_BAN_SECONDS
      ) {
        await interaction.reply({
          content: "Duração inválida. Use de 1 minuto a 365 dias, por exemplo: 30m, 12h, 7d ou 2w.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
    }

    await openModerationModal(interaction, "ban", durationSeconds);
  },
} satisfies MercuriusCommand;
