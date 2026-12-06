import {Client, Events, GatewayIntentBits} from "discord.js";

import {env} from "./config/env.js";
import { registerReadyEvent } from "./events/ready.js";
import { registerInteractionEvent } from "./events/interaction-create.js";
import { registerGatewayEvents } from "./events/gateway.js";
import { registerGuildEvents } from "./events/guild.js";
import { logger } from "./utils/logger.js";


const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
    ],
});

registerReadyEvent(client);
registerInteractionEvent(client);
registerGatewayEvents(client);
registerGuildEvents(client);

// Sem este handler, um erro do cliente derruba o processo.
client.on(Events.Error, (error) => {
    logger.error("Erro no cliente do Discord", error);
});

process.on("unhandledRejection", (reason) => {
    logger.error("Promise rejeitada sem tratamento", reason);
});

// Encerramento limpo com Ctrl+C ou parada do serviço.
async function shutdown(signal: string): Promise<void> {
    logger.info(`${signal} recebido. Encerrando o bot...`);

    await client.destroy();
    process.exit(0);
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));

async function main(): Promise<void> {
    try {
        console.log("[Mercurius] Iniciando bot...");

        await client.login(env.DISCORD_TOKEN);
    } catch (error) {
        console.error(
            "[Mercurius] Falha ao conectar ao Discord:",
            error
        );

        process.exitCode = 1;
    }
}

void main();
