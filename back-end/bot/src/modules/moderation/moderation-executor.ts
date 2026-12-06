import type { Guild } from "discord.js";

import { appendAuditEvent } from "../../services/audit.service.js";
import { logger } from "../../utils/logger.js";
import type { CaseAction } from "./moderation-actions.js";
import { buildAuditReason } from "./moderation-actions.js";
import { sendModerationLog } from "./moderation-log.js";
import type { CaseTarget } from "./moderation-targets.js";
import { createModerationCase, finishModerationCase } from "./moderation.repository.js";

export interface RunCaseInput {
  guild: Guild;
  action: CaseAction;
  actor: { id: string; username: string };
  channelId: string;
  interactionId: string;
  target: CaseTarget;
  reason: string;
  durationSeconds: number | null;
  punishmentType: "permanent" | "temporary" | null;
  // Nome da ação nas mensagens de erro (ex.: "banimento").
  label: string;
  // Primeira linha da resposta de sucesso.
  successText: string;
  // Executa a ação no Discord; recebe o motivo já formatado para o audit log.
  apply: (auditReason: string) => Promise<void>;
}

/**
 * Registra o caso ANTES, executa a ação e atualiza o resultado DEPOIS.
 * Devolve o texto que deve ser mostrado ao moderador. Nunca lança.
 */
export async function runModerationCase(input: RunCaseInput): Promise<string> {
  const { guild, action, actor, target, reason, durationSeconds } = input;

  const expiresAt =
    durationSeconds === null ? null : new Date(Date.now() + durationSeconds * 1000).toISOString();
  const metadata: Record<string, number> = durationSeconds === null ? {} : { durationSeconds };

  const audit = {
    guildId: guild.id,
    module: "moderation",
    actorId: actor.id,
    targetUserId: target.id,
    source: "discord" as const,
    metadata,
  };

  // Registra a tentativa ANTES de executar a ação.
  let caseId: string | undefined;

  try {
    caseId = await createModerationCase({
      guildId: guild.id,

      targetUserId: target.id,
      targetUsername: target.username,
      targetDisplayName: target.displayName,
      targetAvatarUrl: target.avatarUrl,

      moderatorId: actor.id,
      moderatorUsername: actor.username,

      action,
      punishmentType: input.punishmentType,
      reason,

      durationSeconds,
      expiresAt,

      source: "discord",
      sourceChannelId: input.channelId,
      interactionId: input.interactionId,
    });

    await appendAuditEvent({
      ...audit,
      eventType: `${action}_requested`,
      moderationCaseId: caseId,
      result: "pending",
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

    return "Não consegui registrar a auditoria. Nenhuma punição foi aplicada.";
  }

  try {
    await input.apply(buildAuditReason(caseId, reason));
  } catch (error) {
    logger.error(`Ação (${action}) falhou no Discord: ${caseId}`, error);

    try {
      await finishModerationCase({
        guildId: guild.id,
        caseId,
        result: "failed",
        errorCode: `DISCORD_${action.toUpperCase()}_FAILED`,
      });

      await appendAuditEvent({
        ...audit,
        eventType: `${action}_failed`,
        moderationCaseId: caseId,
        result: "failed",
      });
    } catch (persistError) {
      logger.error(`Falha ao persistir resultado do caso ${caseId}`, persistError);
    }

    return `O Discord não confirmou a ${input.label}. Verifique o caso: ${caseId}.`;
  }

  // O Discord confirmou. Agora atualizamos a auditoria.
  try {
    await finishModerationCase({ guildId: guild.id, caseId, result: "success" });

    await appendAuditEvent({
      ...audit,
      eventType: `${action}_succeeded`,
      moderationCaseId: caseId,
      result: "success",
    });
  } catch (error) {
    logger.error(`Ação aplicada, mas auditoria incompleta: ${caseId}`, error);

    return (
      `O Discord confirmou a ${input.label}, mas o registro precisa de conferência manual.\n` +
      `Caso: ${caseId}.\n` +
      "NÃO repita o comando."
    );
  }

  await sendModerationLog(guild, {
    action,
    caseId,
    targetId: target.id,
    actorId: actor.id,
    reason,
    durationSeconds,
  });

  return `${input.successText}\nMotivo: ${reason}\nCaso: ${caseId}`;
}

/** Registra uma tentativa negada. Best-effort: falha de auditoria não muda a resposta ao usuário. */
export async function recordDenied(input: {
  guildId: string;
  actorId: string;
  command: string;
  targetUserId: string | null;
  reason: string;
}): Promise<void> {
  try {
    await appendAuditEvent({
      guildId: input.guildId,
      module: "moderation",
      eventType: `${input.command}_denied`,
      actorId: input.actorId,
      targetUserId: input.targetUserId,
      moderationCaseId: null,
      source: "discord",
      result: "denied",
      metadata: { reason: input.reason },
    });
  } catch (error) {
    logger.error("Falha ao auditar tentativa negada", error);
  }
}
