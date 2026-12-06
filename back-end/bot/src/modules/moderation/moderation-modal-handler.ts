import {
  MessageFlags,
  type Guild,
  type GuildMember,
  type ModalSubmitInteraction,
} from "discord.js";

import { authorizeDiscordCommand } from "../../authorization/discord-authorization.service.js";
import { banRequestSchema } from "../../validation/ban.schema.js";
import { formatDuration } from "../../validation/duration.js";
import {
  reasonRequestSchema,
  timeoutRequestSchema,
} from "../../validation/moderation.schema.js";
import {
  MODERATION_ACTIONS,
  POLICY_OF,
  moderatorOutranks,
  parseModalId,
  type ModerationAction,
} from "./moderation-actions.js";
import { recordDenied, runModerationCase } from "./moderation-executor.js";
import {
  fetchMemberOrNull,
  fetchUserTarget,
  memberTarget,
  type CaseTarget,
} from "./moderation-targets.js";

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
    const result = reasonRequestSchema.safeParse({ targetUserId, reason });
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
  targetId: string,
  member: GuildMember | null,
  action: ModerationAction,
  reason: string,
  durationSeconds: number | null,
): Promise<void> {
  if (action === "ban") {
    await guild.members.ban(targetId, { reason, deleteMessageSeconds: 0 });
    return;
  }

  if (!member) throw new Error("Membro ausente do servidor.");

  if (action === "kick") {
    await member.kick(reason);
  } else {
    await member.timeout((durationSeconds ?? 0) * 1000, reason);
  }
}

function successTitle(
  action: ModerationAction,
  targetId: string,
  durationSeconds: number | null,
): string {
  if (action === "ban") {
    return durationSeconds === null
      ? `Banimento permanente aplicado a <@${targetId}>.`
      : `Banimento de ${formatDuration(durationSeconds)} aplicado a <@${targetId}>.`;
  }

  if (action === "kick") return `<@${targetId}> foi expulso do servidor.`;

  return `<@${targetId}> está em timeout por ${formatDuration(durationSeconds ?? 0)}.`;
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
    commandName: POLICY_OF[action],
  });

  if (!decision.allowed) {
    await recordDenied({
      guildId: guild.id,
      actorId: interaction.user.id,
      command: action,
      targetUserId: targetId,
      reason: decision.reason,
    });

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
  let member: GuildMember | null;
  let moderator: GuildMember;
  let botMember: GuildMember;

  try {
    [member, moderator, botMember] = await Promise.all([
      fetchMemberOrNull(guild, targetId),
      guild.members.fetch(interaction.user.id),
      guild.members.fetchMe(),
    ]);
  } catch {
    await interaction.editReply(
      "Não foi possível verificar os membros e cargos. Nenhuma punição aplicada.",
    );
    return;
  }

  // Só o ban funciona em quem não está no servidor (ex.: já saiu).
  let target: CaseTarget;

  if (member) {
    target = memberTarget(member);
  } else if (action === "ban") {
    const user = await fetchUserTarget(interaction.client, targetId);

    if (!user) {
      await interaction.editReply("Usuário não encontrado no Discord.");
      return;
    }

    target = user;
  } else {
    await interaction.editReply("Esse usuário não está mais no servidor.");
    return;
  }

  if (member && !moderatorOutranks(moderator, member, interaction.user.id === guild.ownerId)) {
    await interaction.editReply(
      "Você não pode punir um membro com cargo igual ou superior ao seu.",
    );
    return;
  }

  if (!botMember.permissions.has(config.botPermission) || (member && !config.canPunish(member))) {
    await interaction.editReply(
      "O Mercurius não tem permissão ou hierarquia suficiente para punir esse membro.",
    );
    return;
  }

  const { durationSeconds } = request;

  const message = await runModerationCase({
    guild,
    action,
    actor: { id: interaction.user.id, username: interaction.user.username },
    channelId: interaction.channelId,
    interactionId: interaction.id,
    target,
    reason: request.reason,
    durationSeconds,
    punishmentType: punishmentTypeOf(action, durationSeconds),
    label: config.label,
    successText: successTitle(action, targetId, durationSeconds),
    apply: (auditReason) =>
      applyPunishment(guild, targetId, member, action, auditReason, durationSeconds),
  });

  await interaction.editReply(message);
}
