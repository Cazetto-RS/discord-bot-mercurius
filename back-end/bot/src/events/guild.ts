import { Events, type Client } from "discord.js";

import {
    saveGuild,
    deactivateGuild,
} from "../services/guild-service.js";

import { logger } from "../utils/logger.js";

// Registra os eventos relacionados aos servidores Discord

export function registerGuildEvents(client: Client): void {
    // Executado quando o Mercurius entra em um servidor.
    client.on(Events.GuildCreate, (guild) => {
        void (async () => {
            try {
                await saveGuild(guild);

                logger.info(
                    `Servidor ativado: ${guild.name} (${guild.id})`
                );
            } catch (error) {
                logger.error(
                    `Erro ao cadastrar servidor ${guild.id}`,
                    error
                );
            }
        })();
    });

    // Executado quando o Mercurius é removido de um servidor.
    client.on(Events.GuildDelete, (guild) => {
        void (async () => {
            try {
                await deactivateGuild(guild.id);

                logger.info(
                    `Servidor desativado: ${guild.name} (${guild.id})`
                );
            } catch (error) {
                logger.error(
                    `Erro ao desativar servidor ${guild.id}`,
                    error
                );
            }
        })();
    });
}