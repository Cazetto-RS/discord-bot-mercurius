import {
  InteractionContextType,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";

import type { MercuriusCommand } from "../types/command.js";
import { openModerationModal } from "../modules/moderation/moderation-command.js";

export const kickCommand = {
  data: new SlashCommandBuilder()
    .setName("kick")
    .setDescription("Expulsa um membro do servidor, com auditoria.")
    .setContexts(InteractionContextType.Guild)
    .addUserOption((option) =>
      option
        .setName("usuario")
        .setDescription("Membro que será expulso")
        .setRequired(true),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    await openModerationModal(interaction, "kick", null);
  },
} satisfies MercuriusCommand;
