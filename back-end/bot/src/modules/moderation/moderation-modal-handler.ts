import {
  MessageFlags,
  type Guild,
  type GuildMember,
  type ModalSubmitInteraction,
} from "discord.js";

import { authorizeDiscordCommand } from "../../authorization/discord-authorization.service.js";
import { appendAuditEvent } from "../../services/audit.service.js";
import { logger } from "../../utils/logger.js";
import { banRequestSchema } from "../../validation/ban.schema.js";
import { formatDuration } from "../../validation/duration.js";
import {
  kickRequestSchema,
  timeoutRequestSchema,
} from "../../validation/moderation.schema.js";
import {
  MODERATION_ACTIONS,
  buildAuditReason,
  parseModalId,
  type ModerationAction,
} from "./moderation-actions.js";
import { createModerationCase, finishModerationCase } from "./moderation.repository.js";

interface ValidRequest {
  reason: string;
  durationSeconds: number | null;
}

// Os dados do customId vêm do cliente: sempre validar de novo.
function validateRequest(
  action: ModerationAction,
  targetUserId: string,
  reason: string,
  durationSeconds: number | null,
): ValidRequest | null {
  if (action === "ban") {
    const result = banRequestSchema.safeParse(
      durationSeconds === null
        ? { targetUserId, reason, type: "permanent", durationSeconds: null }
        : { targetUserId, reason, type: "temporary", durationSeconds },
    );
    return result.success
      ? { reason: result.data.reason, durationSeconds: result.data.durationSeconds }
      : null;
  }

  if (action === "kick") {
    const result = kickRequestSchema.safeParse({ targetUserId, reason });
    return result.success ? { reason: result.data.reason, durationSeconds: null } : null;
  }

  const result = timeoutRequestSchema.safeParse({ targetUserId, reason, durationSeconds });
  return result.success
    ? { reason: result.data.reason, durationSeconds: result.data.durationSeconds }
    : null;
}

function punishmentTypeOf(
  action: ModerationAction,
  durationSeconds: number | null,
): "permanent" | "temporary" | null {
  if (action === "kick") return null;
  return durationSeconds === null ? "permanent" : "temporary";
}

async function applyPunishment(
  guild: Guild,
  target: GuildMember,
  action: ModerationAction,
  reason: string,
  durationSeconds: number | null,
): Promise<void> {
  if (action === "ban") {
    await guild.members.ban(target.id, { reason, deleteMessageSeconds: 0 });
  } else if (action === "kick") {
    await target.kick(reason);
  } else {
    await target.timeout((durationSeconds ?? 0) * 1000, reason);
  }
}

function successMessage(
  action: ModerationAction,
  targetId: string,
  durationSeconds: number | null,
  reason: string,
  caseId: string,
): string {
  let title: string;

  if (action === "ban") {
    title =
      durationSeconds === null
        ? `Banimento permanente aplicado a <@${targetId}>.`
        : `Banimento de ${formatDuration(durationSeconds)} aplicado a <@${targetId}>.`;
  } else if (action === "kick") {
    title = `<@${targetId}> foi expulso do servidor.`;
  } else {
    title = `<@${targetId}> está em timeout por ${formatDuration(durationSeconds ?? 0)}.`;
  }

  return `${title}\nMotivo: ${reason}\nCaso: ${caseId}`;
}

export async function handleModerationModal(
  interaction: ModalSubmitInteraction,
): Promise<void> {
  const parsedId = parseModalId(interaction.customId);

  if (!parsedId) return;

  const { action, requesterId, targetId } = parsedId;
  const config = MODERATION_ACTIONS[action];

  if (
    !interaction.inCachedGuild() ||
    !interaction.channelId ||
    requesterId !== interaction.user.id
  ) {
    await interaction.reply({
      content: "Formulário inválido ou pertencente a outro usuário.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const guild = interaction.guild;

  // Revalida a autorização no momento da submissão.
  const decision = await authorizeDiscordCommand({
    guild,
    userId: interaction.user.id,
    channelId: interaction.channelId,
    commandName: action,
  });

  if (!decision.allowed) {
    await interaction.editReply(`Operação negada: ${decision.reason}.`);
    return;
  }

  if (
    config.confirmationWord &&
    interaction.fields.getTextInputValue("confirmation").trim() !== config.confirmationWord
  ) {
    await interaction.editReply("Operação cancelada: confirmação incorreta.");
    return;
  }

  const request = validateRequest(
    action,
    targetId,
    interaction.fields.getTextInputValue("reason"),
    parsedId.durationSeconds,
  );

  if (!request) {
    await interaction.editReply(
      "Dados inválidos. Verifique o motivo e a duração e tente novamente.",
    );
    return;
  }

  if (targetId === interaction.user.id || targetId === guild.ownerId) {
    await interaction.editReply("Esse usuário não pode ser punido por você.");
    return;
  }

  // Se o Discord não permitir verificar membros e cargos, a operação falha.
  let target: GuildMember;
  let moderator: GuildMember;
  let botMember: GuildMember;

  try {
    [target, moderator, botMember] = await Promise.all([
      guild.members.fetch(targetId),
      guild.members.fetch(interaction.user.id),
      guild.members.fetchMe(),
    ]);
  } catch {
    await interaction.editReply(
      "Não foi possível verificar os membros e cargos. Nenhuma punição aplicada.",
    );
    return;
  }

  const moderatorIsOwner = interaction.user.id === guild.ownerId;

  if (
    !moderatorIsOwner &&
    moderator.roles.highest.comparePositionTo(target.roles.highest) <= 0
  ) {
    await interaction.editReply(
      "Você não pode punir um membro com cargo igual ou superior ao seu.",
    );
    return;
  }

  if (!botMember.permissions.has(config.botPermission) || !config.canPunish(target)) {
    await interaction.editReply(
      "O Mercurius não tem permissão ou hierarquia suficiente para punir esse membro.",
    );
    return;
  }

  const { durationSeconds } = request;
  const expiresAt =
    durationSeconds === null
      ? null
      : new Date(Date.now() + durationSeconds * 1000).toISOString();
  const auditMetadata: Record<string, number> =
    durationSeconds === null ? {} : { durationSeconds };

  // Registra a tentativa ANTES de executar a punição.
  let caseId: string | undefined;

  try {
    caseId = await createModerationCase({
      guildId: guild.id,

      targetUserId: target.id,
      targetUsername: target.user.username,
      targetDisplayName: target.displayName,
      targetAvatarUrl: target.user.displayAvatarURL(),

      moderatorId: interaction.user.id,
      moderatorUsername: interaction.user.username,

      action,
      punishmentType: punishmentTypeOf(action, durationSeconds),
      reason: request.reason,

      durationSeconds,
      expiresAt,

      source: "discord",
      sourceChannelId: interaction.channelId,
      interactionId: interaction.id,
    });

    await appendAuditEvent({
      guildId: guild.id,
      module: "moderation",
      eventType: `${action}_requested`,

      actorId: interaction.user.id,
      targetUserId: target.id,
      moderationCaseId: caseId,

      source: "discord",
      result: "pending",
      metadata: auditMetadata,
    });
  } catch (error) {
    logger.error("Não foi possível registrar a solicitação de moderação", error);

    // Evita deixar um caso "pending" órfão quando só a auditoria falhou.
    if (caseId) {
      try {
        await finishModerationCase({
          guildId: guild.id,
          caseId,
          result: "failed",
          errorCode: "AUDIT_FAILED",
        });
      } catch (finishError) {
        logger.error(`Falha ao encerrar o caso órfão ${caseId}`, finishError);
      }
    }

    await interaction.editReply(
      "Não consegui registrar a auditoria. Nenhuma punição foi aplicada.",
    );
    return;
  }

  try {
    await applyPunishment(
      guild,
      target,
      action,
      buildAuditReason(caseId, request.reason),
      durationSeconds,
    );
  } catch (error) {
    logger.error(`Punição (${action}) falhou no Discord: ${caseId}`, error);

    try {
      await finishModerationCase({
        guildId: guild.id,
        caseId,
        result: "failed",
        errorCode: `DISCORD_${action.toUpperCase()}_FAILED`,
      });

      await appendAuditEvent({
        guildId: guild.id,
        module: "moderation",
        eventType: `${action}_failed`,
        actorId: interaction.user.id,
        targetUserId: target.id,
        moderationCaseId: caseId,
        source: "discord",
        result: "failed",
        metadata: auditMetadata,
      });
    } catch (persistError) {
      logger.error(`Falha ao persistir resultado do caso ${caseId}`, persistError);
    }

    await interaction.editReply(
      `O Discord não confirmou a ${config.label}. Verifique o caso: ${caseId}.`,
    );
    return;
  }

  // O Discord confirmou. Agora atualizamos a auditoria.
  try {
    await finishModerationCase({ guildId: guild.id, caseId, result: "success" });

    await appendAuditEvent({
      guildId: guild.id,
      module: "moderation",
      eventType: `${action}_succeeded`,
      actorId: interaction.user.id,
      targetUserId: target.id,
      moderationCaseId: caseId,
      source: "discord",
      result: "success",
      metadata: auditMetadata,
    });

    await interaction.editReply(
      successMessage(action, target.id, durationSeconds, request.reason, caseId),
    );
  } catch (error) {
    logger.error(`Punição aplicada, mas auditoria incompleta: ${caseId}`, error);

    await interaction.editReply(
      `O Discord confirmou a ${config.label}, mas o registro precisa de conferência manual.\n` +
        `Caso: ${caseId}.\n` +
        "NÃO repita o comando.",
    );
  }
}
