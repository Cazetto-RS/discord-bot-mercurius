import {REST, Routes} from "discord.js";

import {env} from "./config/env.js";
import {getAllCommands} from "./handlers/command.registry.js";

const commands = getAllCommands().map(
    (command) => command.data.toJSON()
);

const rest = new REST({version: "10"}).setToken(
    env.DISCORD_TOKEN
);

async function deployCommands(): Promise<void> {
    try {
        const scope = env.DISCORD_GUILD_ID
            ? `servidor ${env.DISCORD_GUILD_ID}`
            : "todos os servidores (global)";

        console.log(
            `[Mercurius] Registrando ${commands.length} comandos em: ${scope}...`
        );

        // Comandos globais podem levar alguns minutos para aparecer no Discord.
        await rest.put(
            env.DISCORD_GUILD_ID
                ? Routes.applicationGuildCommands(
                    env.DISCORD_CLIENT_ID,
                    env.DISCORD_GUILD_ID
                )
                : Routes.applicationCommands(env.DISCORD_CLIENT_ID),
            {body: commands}
        );

        console.log(
            "[Mercurius] Comandos registrados com sucesso!"
        );
    } catch (error) {
        console.error(
            "[Mercurius] Erro ao registrar comandos:",
            error
        );

        process.exitCode = 1;
    }
}

void deployCommands();