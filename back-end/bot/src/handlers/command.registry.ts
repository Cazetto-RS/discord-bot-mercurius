import type { MercuriusCommand } from "../types/command.js";
import { pingCommand } from "../commands/ping.js";
import {
    configurarBanCommand,
    configurarKickCommand,
    configurarTimeoutCommand,
} from "../commands/configurar-moderacao.js";
import { banCommand } from "../commands/ban.js";
import { kickCommand } from "../commands/kick.js";
import { timeoutCommand } from "../commands/timeout.js";

// Lista central dos comandos disponíveis no Bot Mercurius, cada comando deve implementar a interface MercuriusCommand

const commands: MercuriusCommand[] = [
    pingCommand,
    configurarBanCommand,
    configurarKickCommand,
    configurarTimeoutCommand,
    banCommand,
    kickCommand,
    timeoutCommand,
];

// Registro de comando, organizado pelo nome

const commandRegistry = new Map<string, MercuriusCommand>();

for (const command of commands) {
    const name = command.data.name;

    // Impede o registro duplicados de comandos
    if (commandRegistry.has(name)) {
        throw new Error(
            `[Mercurius] Comando duplicado: ${name}`
        );
    }

    commandRegistry.set(name, command);
}

// Retorna um comando registrado pelo nome, caso não exista, retornará undefined

export function getCommand(
    name: string
): MercuriusCommand | undefined {
    return commandRegistry.get(name);
}

// Retorna todos os comandos registrados, será utilizado para enviar os comandos ao Discord

export function getAllCommands(): MercuriusCommand[] {
    return [...commandRegistry.values()];
}