import type { Client } from "discord.js";

import { logger } from "../../utils/logger.js";
import { reconcileStaleCases } from "./case-reconciliation.js";
import { processExpiredBans } from "./expiration-scheduler.js";

const CHECK_INTERVAL_MS = 60_000;

/** Tarefas periódicas da moderação: remover bans vencidos e fechar casos órfãos. Roda também ao iniciar. */
export function startModerationMaintenance(client: Client): NodeJS.Timeout {
  const run = (): void => {
    void (async () => {
      try {
        await processExpiredBans(client);
      } catch (error) {
        logger.error("Falha ao processar banimentos expirados", error);
      }

      try {
        await reconcileStaleCases(client);
      } catch (error) {
        logger.error("Falha ao reconciliar casos pendentes", error);
      }
    })();
  };

  run();
  return setInterval(run, CHECK_INTERVAL_MS);
}
