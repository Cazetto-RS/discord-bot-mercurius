import {
  InteractionContextType,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";

import type { MercuriusCommand } from "../types/command.js";
import { runDirectCommand } from "../modules/moderation/moderation-direct.js";

export const unbanCommand = {
  data: new SlashCommandBuilder()
    .setName("unban")
    .setDescription("Remove o banimento de um usuário, com auditoria.")
    .setContexts(InteractionContextType.Guild)
    .addUserOption((option) =>
      option
        .setName("usuario")
        .setDescription("Usuário banido")
        .setRequired(true),
    )
    .addStringOption((option) =>
      option
        .setName("motivo")
        .setDescription("Motivo registrado no caso (3 a 512 caracteres)")
        .setMinLength(3)
        .setMaxLength(512)
        .setRequired(true),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    await runDirectCommand(interaction, "unban");
  },
} satisfies MercuriusCommand;
