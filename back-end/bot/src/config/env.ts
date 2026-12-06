import {config} from "dotenv";
import {fileURLToPath} from "node:url"

const envPath = fileURLToPath (
    new URL("../../../../.env", import.meta.url)
);

config({path: envPath});

function requireEnv(name: string): string {
    const value = process.env[name];

    if (!value?.trim()) {
        throw new Error(
            `Variável de ambiente obrigatória não encontrada: ${name}`
        );
    }

    return value;
}

export const env = {
    DISCORD_TOKEN: requireEnv("DISCORD_TOKEN"),
    DISCORD_CLIENT_ID: requireEnv("DISCORD_CLIENT_ID"),
    // Opcional: com ele, os comandos são registrados só nesse servidor (testes);
    // sem ele, são registrados globalmente (todos os servidores).
    DISCORD_GUILD_ID: process.env.DISCORD_GUILD_ID?.trim() || undefined,

    SUPABASE_URL: requireEnv("SUPABASE_URL"),
    SUPABASE_SECRET_KEY: requireEnv("SUPABASE_SECRET_KEY")
}