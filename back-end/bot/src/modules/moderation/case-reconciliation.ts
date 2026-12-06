import type { Client, Guild } from "discord.js";

import { appendAuditEvent } from "../../services/audit.service.js";
import { discordErrorCode } from "../../utils/discord-error.js";
import { logger } from "../../utils/logger.js";
import { fetchMemberOrNull } from "./moderation-targets.js";
import {
  finishModerationCase,
  findStalePendingCases,
  type StaleCase,
} from "./moderation.repository.js";

const UNKNOWN_BAN = 10026;

let running = false;

/** true = a ação está no Discord; false = não está; null = não dá para saber. Erros inesperados são propagados. */
async function verifyApplied(guild: Guild, stale: StaleCase): Promise<boolean | null> {
  switch (stale.action) {
    case "ban":
    case "unban": {
      let banned = true;

      try {
        await guild.bans.fetch(stale.targetUserId);
      } catch (error) {
        if (discordErrorCode(error) !== UNKNOWN_BAN) throw error;
        banned = false;
      }

      return stale.action === "ban" ? banned : !banned;
    }

    case "timeout":
    case "untimeout": {
      // Um timeout curto já pode ter expirado: não dá para concluir nada.
      if (stale.action === "timeout" && stale.expiresAt && Date.parse(stale.expiresAt) <= Date.now()) {
        return null;
      }

      const member = await fetchMemberOrNull(guild, stale.targetUserId);
      if (!member) return null;

      const disabled = member.isCommunicationDisabled();
      return stale.action === "timeout" ? disabled : !disabled;
    }

    default:
      return null;
  }
}

async function reconcile(client: Client, stale: StaleCase): Promise<void> {
  const guild = client.guilds.cache.get(stale.guildId);

  // Servidor indisponível: tenta de novo na próxima rodada.
  if (!guild) return;

  let applied: boolean | null;

  try {
    applied = await verifyApplied(guild, stale);
  } catch (error) {
    logger.error(`Não foi possível verificar o caso pendente ${stale.id}`, error);
    return;
  }

  const result = applied ? "success" : "failed";
  const errorCode =
    applied === true ? null : applied === false ? "ORPHANED_NOT_APPLIED" : "ORPHANED_UNVERIFIED";

  try {
    await finishModerationCase({ guildId: stale.guildId, caseId: stale.id, result, errorCode });

    await appendAuditEvent({
      guildId: stale.guildId,
      module: "moderation",
      eventType: "case_reconciled",
      actorId: "system",
      targetUserId: stale.targetUserId,
      moderationCaseId: stale.id,
      source: "system",
      result,
      metadata: { action: stale.action, errorCode },
    });
  } catch (error) {
    logger.error(`Falha ao reconciliar o caso ${stale.id}`, error);
  }
}

/** Fecha casos que ficaram `pending` (ex.: o bot caiu no meio da punição). Retorna quantos foram analisados. */
export async function reconcileStaleCases(client: Client): Promise<number> {
  if (running) return 0;
  running = true;

  try {
    const stale = await findStalePendingCases();

    for (const item of stale) {
      await reconcile(client, item);
    }

    return stale.length;
  } finally {
    running = false;
  }
}
