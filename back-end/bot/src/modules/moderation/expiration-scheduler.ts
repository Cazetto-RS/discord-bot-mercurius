import type { Client } from "discord.js";

import { appendAuditEvent } from "../../services/audit.service.js";
import { discordErrorCode } from "../../utils/discord-error.js";
import { logger } from "../../utils/logger.js";
import {
  MAX_REVOKE_ATTEMPTS,
  findExpiredTemporaryBans,
  markCaseRevoked,
  recordRevokeFailure,
  type ExpiredBan,
} from "./moderation.repository.js";

const CHECK_INTERVAL_MS = 60_000;

// Código do Discord para "Unknown Ban": o usuário já não está banido.
const UNKNOWN_BAN = 10026;

let running = false;

async function registerFailure(ban: ExpiredBan, errorCode: string): Promise<void> {
  const attempts = ban.revokeAttempts + 1;

  try {
    await recordRevokeFailure({
      guildId: ban.guildId,
      caseId: ban.id,
      attempts,
      errorCode,
    });

    if (attempts >= MAX_REVOKE_ATTEMPTS) {
      logger.error(`Desistindo de remover o banimento do caso ${ban.id}: ${errorCode}`);

      await appendAuditEvent({
        guildId: ban.guildId,
        module: "moderation",
        eventType: "ban_expire_failed",
        actorId: "system",
        targetUserId: ban.targetUserId,
        moderationCaseId: ban.id,
        source: "system",
        result: "failed",
        metadata: { errorCode, attempts },
      });
    }
  } catch (error) {
    logger.error(`Falha ao registrar erro de remoção do caso ${ban.id}`, error);
  }
}

async function revokeBan(client: Client, ban: ExpiredBan): Promise<void> {
  const guild = client.guilds.cache.get(ban.guildId);

  if (!guild) {
    await registerFailure(ban, "GUILD_UNAVAILABLE");
    return;
  }

  try {
    await guild.members.unban(
      ban.targetUserId,
      `Mercurius: banimento temporário expirado (caso ${ban.id})`,
    );
  } catch (error) {
    // Se já foi desbanido manualmente, o objetivo está cumprido.
    if (discordErrorCode(error) !== UNKNOWN_BAN) {
      logger.error(`Falha ao remover o banimento expirado do caso ${ban.id}`, error);
      await registerFailure(ban, "DISCORD_UNBAN_FAILED");
      return;
    }
  }

  try {
    await markCaseRevoked({ guildId: ban.guildId, caseId: ban.id });

    await appendAuditEvent({
      guildId: ban.guildId,
      module: "moderation",
      eventType: "ban_expired",
      actorId: "system",
      targetUserId: ban.targetUserId,
      moderationCaseId: ban.id,
      source: "system",
      result: "success",
      metadata: {},
    });
  } catch (error) {
    // Na próxima rodada o unban é repetido (idempotente) e o registro é refeito.
    logger.error(`Banimento removido, mas o registro ficou incompleto: ${ban.id}`, error);
  }
}

/** Remove os banimentos temporários vencidos. Retorna quantos casos foram processados. */
export async function processExpiredBans(client: Client): Promise<number> {
  if (running) return 0;
  running = true;

  try {
    const expired = await findExpiredTemporaryBans();

    for (const ban of expired) {
      await revokeBan(client, ban);
    }

    return expired.length;
  } finally {
    running = false;
  }
}

/** Verifica a cada minuto; no início também recupera o que venceu com o bot offline. */
export function startExpirationScheduler(client: Client): NodeJS.Timeout {
  const run = (): void => {
    void processExpiredBans(client).catch((error) => {
      logger.error("Falha ao processar banimentos expirados", error);
    });
  };

  run();
  return setInterval(run, CHECK_INTERVAL_MS);
}
