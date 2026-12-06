
import { Events, type Client } from "discord.js";

import { startModerationMaintenance } from "../modules/moderation/moderation-maintenance.js";
import { saveGuild } from "../services/guild-service.js";
import { logger } from "../utils/logger.js";

// Executado quando o Mercurius está pronto. Sincroniza os servidores conhecidos com o Supabase.

export function registerReadyEvent(client: Client): void {
    client.once(Events.ClientReady, (readyClient) => {
        logger.info(
            `Mercurius conectado como ${readyClient.user.tag}`
        );

        // Remove bans vencidos (inclusive os que venceram com o bot offline) e fecha casos órfãos.
        startModerationMaintenance(readyClient);

        // Executa a sincronização sem bloquear os outros eventos.
        void (async () => {
            let successCount = 0;
            let errorCount = 0;

            for (const guild of readyClient.guilds.cache.values()) {
                try {
                    await saveGuild(guild);

                    logger.info(
                        `Servidor sincronizado: ${guild.name} (${guild.id})`
                    );

                    successCount++;
                } catch (error) {
                    errorCount++;

                    logger.error(
                        `Erro ao sincronizar servidor ${guild.id}`,
                        error
                    );
                }
            }

            logger.info(
                `Sincronização finalizada: ` +
                `${successCount} sucesso(s), ${errorCount} erro(s).`
            );
        })();
    });
}
