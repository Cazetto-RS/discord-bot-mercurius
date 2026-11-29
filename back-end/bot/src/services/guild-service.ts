
import type { Guild } from "discord.js";

import { supabase } from "../database/supabase.js";

// Cadastra ou atualiza um servidor Discord. O ID do servidor é utilizado como chave primária, evitando a criação de registros duplicados.

export async function saveGuild(guild: Guild): Promise<void> {
    const { error } = await supabase
        .from("guilds")
        .upsert(
            {
                id: guild.id,
                name: guild.name,
                icon_url: guild.iconURL(),
                is_active: true,
                updated_at: new Date().toISOString(),
            },
            {
                onConflict: "id",
            }
        );

    if (error) {
        throw new Error(
            `Falha ao salvar servidor ${guild.id}: ${error.message}`
        );
    }
}


// Marca um servidor como inativo no banco de dados. Não exclui os registros existentes.
export async function deactivateGuild(
    guildId: string
): Promise<void> {
    const { error } = await supabase
        .from("guilds")
        .update({
            is_active: false,
            updated_at: new Date().toISOString(),
        })
        .eq("id", guildId);

    if (error) {
        throw new Error(
            `Falha ao desativar servidor ${guildId}: ${error.message}`
        );
    }
}