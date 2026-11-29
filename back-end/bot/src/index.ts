import {Client, GatewayIntentBits} from "discord.js";

import {env} from "./config/env.js";
import { registerReadyEvent } from "./events/ready.js";
import { registerInteractionEvent } from "./events/interaction-create.js";
import { registerGatewayEvents } from "./events/gateway.js";
import { registerGuildEvents } from "./events/guild.js";


const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
    ],
});

registerReadyEvent(client);
registerInteractionEvent(client);
registerGatewayEvents(client);
registerGuildEvents(client);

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