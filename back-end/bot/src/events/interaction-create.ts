import { Client, Events, MessageFlags } from "discord.js";
import { getCommand } from "../handlers/command.registry.js";
import { performance } from "node:perf_hooks";
import { logger } from "../utils/logger.js";
import { MODAL_ID_PREFIX } from "../modules/moderation/moderation-actions.js";
import { handleModerationModal } from "../modules/moderation/moderation-modal-handler.js";

export function registerInteractionEvent(
    client: Client
): void {
    client.on(Events.InteractionCreate, async (interaction) => {

        if (interaction.isModalSubmit()) {
            if (interaction.customId.startsWith(MODAL_ID_PREFIX)) {
                try {
                    await handleModerationModal(interaction);
                } catch (error) {
                    logger.error(
                        "Falha inesperada ao processar modal de moderação",
                        error
                    );

                    if (!interaction.replied) {
                        try {
                            if (interaction.deferred) {
                                await interaction.editReply(
                                    "Erro ao processar a solicitação."
                                );
                            } else {
                                await interaction.reply({
                                    content: "Erro ao processar a solicitação.",
                                    flags: MessageFlags.Ephemeral,
                                });
                            }
                        } catch {
                            // Não foi possível responder pelo Discord.
                        }
                    }
                }
            }

            return;
        }

        // Ignora as interações que não possuem "/"
        if (!interaction.isChatInputCommand()) return;

        // Procura o comando no registro central
        const command = getCommand(interaction.commandName);

        // Trata comando que não foram encontrados
        if (!command) {
            console.warn(
                `[Mercurius] Comando não registrado: ${interaction.commandName}`
            );

            await interaction.reply({
                content: "Este comando não existe ou está indisponível",
                flags: MessageFlags.Ephemeral
            });

            return;
        }

        const commandName = interaction.commandName;
        const userId = interaction.user.id;
        const username = interaction.user.username;
        const guildId = interaction.guildId ?? "DM";

        const startTime = performance.now();

        logger.info(
            `Comando /${commandName} recebido |` +
            `Usuário: ${username} (${userId}) |` +
            `Servidor: ${guildId}`
        );

        try {
            await command.execute(interaction);

            const duration = performance.now() - startTime;

            logger.info(
                `Comando /${commandName} executado em ${duration.toFixed(2)} ms`
            )
        } catch (error) {
            const duration = performance.now() - startTime;

            logger.error(
                `Falha no comando /${commandName} após ${duration.toFixed(2)} ms`
            )

            console.error(
                `[Mercurius] Erro no comando ${interaction.commandName}:`,
                error
            );

            try {
                const message = {
                    content: "Ocorreu um erro ao executar este comando",
                    flags: MessageFlags.Ephemeral as const,
                };

                // Seleciona a resposta conforme o estado da intenração
                if (interaction.replied || interaction.deferred) {
                    await interaction.followUp(message);
                } else {
                    await interaction.reply(message)
                }
            } catch (responseError) {
                console.error(
                    "[Mercurius] Não foi possível informar o erro ao usuário:",
                    responseError
                );
            }
        }
    });
}