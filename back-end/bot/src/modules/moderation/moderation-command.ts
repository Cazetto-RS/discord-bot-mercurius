import {
  ActionRowBuilder,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ChatInputCommandInteraction,
} from "discord.js";

import { authorizeDiscordCommand } from "../../authorization/discord-authorization.service.js";
import { formatDuration } from "../../validation/duration.js";
import {
  MODERATION_ACTIONS,
  buildModalId,
  type ModerationAction,
} from "./moderation-actions.js";

/**
 * Parte comum de /ban, /kick e /timeout: autoriza, protege o alvo e abre o modal.
 * A duração já deve ter sido validada pelo comando.
 */
export async function openModerationModal(
  interaction: ChatInputCommandInteraction,
  action: ModerationAction,
  durationSeconds: number | null,
): Promise<void> {
  const config = MODERATION_ACTIONS[action];

  if (!interaction.inCachedGuild() || !interaction.channelId) {
    await interaction.reply({
      content: "Comando disponível apenas no servidor.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const decision = await authorizeDiscordCommand({
    guild: interaction.guild,
    userId: interaction.user.id,
    channelId: interaction.channelId,
    commandName: action,
  });

  if (!decision.allowed) {
    await interaction.reply({
      content: `Você não pode utilizar /${action} aqui. Código: ${decision.reason}.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const target = interaction.options.getUser("usuario", true);

  if (target.id === interaction.user.id || target.id === interaction.guild.ownerId) {
    await interaction.reply({
      content: "Esse usuário não pode ser punido por você.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const title =
    durationSeconds === null
      ? config.modalTitle
      : `${config.modalTitle} (${formatDuration(durationSeconds)})`;

  const modal = new ModalBuilder()
    .setCustomId(buildModalId(action, interaction.user.id, target.id, durationSeconds))
    .setTitle(title);

  const reason = new TextInputBuilder()
    .setCustomId("reason")
    .setLabel(`Motivo da ${config.label}`)
    .setStyle(TextInputStyle.Paragraph)
    .setMinLength(3)
    .setMaxLength(512)
    .setRequired(true);

  modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(reason));

  if (config.confirmationWord) {
    const confirmation = new TextInputBuilder()
      .setCustomId("confirmation")
      .setLabel(`Digite ${config.confirmationWord} para confirmar`)
      .setStyle(TextInputStyle.Short)
      .setRequired(true);

    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(confirmation),
    );
  }

  await interaction.showModal(modal);
}
