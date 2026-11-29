import { SlashCommandBuilder, type ChatInputCommandInteraction } from "discord.js";
import type { MercuriusCommand } from "../types/command.js";

export const pingCommand = {
  data: new SlashCommandBuilder()
    .setName("ping")
    .setDescription("Verifica se o Mercurius está online"),
  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    await interaction.reply({ content: "Pong! Mercurius está online." });
  },
} satisfies MercuriusCommand;
