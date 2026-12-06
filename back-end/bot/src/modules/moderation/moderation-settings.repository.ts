import { supabase } from "../../database/supabase.js";
import { discordIdSchema } from "../../validation/discord-id-schema.js";

/** Canal onde os registros de moderação são publicados; null se não configurado. */
export async function getLogChannelId(guildId: string): Promise<string | null> {
  const id = discordIdSchema.parse(guildId);

  const { data, error } = await supabase.from("guild_moderation_settings")
    .select("log_channel_id")
    .eq("guild_id", id)
    .maybeSingle();

  if (error) throw new Error("Não foi possível consultar o canal de logs.");

  return typeof data?.log_channel_id === "string" ? data.log_channel_id : null;
}

/** Operação PRIVILEGIADA: o chamador deve garantir que quem pede é o proprietário. */
export async function saveLogChannel(guildId: string, channelId: string): Promise<void> {
  const row = {
    guild_id: discordIdSchema.parse(guildId),
    log_channel_id: discordIdSchema.parse(channelId),
  };

  const { error } = await supabase.from("guild_moderation_settings")
    .upsert(row, { onConflict: "guild_id" });

  if (error) throw new Error("Não foi possível salvar o canal de logs.");
}
