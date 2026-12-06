import { ChannelType, EmbedBuilder, type Guild } from "discord.js";

import { logger } from "../../utils/logger.js";
import { formatDuration } from "../../validation/duration.js";
import { getLogChannelId } from "./moderation-settings.repository.js";

export interface ModerationLogEntry {
  action: string;
  caseId: string;
  targetId: string;
  actorId: string;
  reason?: string;
  durationSeconds?: number | null;
}

const COLORS: Record<string, number> = {
  ban: 0xed4245,
  kick: 0xe67e22,
  timeout: 0xf1c40f,
  warn: 0xf1c40f,
  unban: 0x57f287,
  untimeout: 0x57f287,
  ban_expired: 0x57f287,
};

const TITLES: Record<string, string> = {
  ban: "Banimento",
  kick: "Expulsão",
  timeout: "Timeout",
  warn: "Aviso",
  unban: "Desbanimento",
  untimeout: "Timeout removido",
  ban_expired: "Banimento expirado",
};

/** Publica o registro no canal de logs. Nunca lança: o log não pode quebrar a moderação. */
export async function sendModerationLog(guild: Guild, entry: ModerationLogEntry): Promise<void> {
  try {
    const channelId = await getLogChannelId(guild.id);
    if (!channelId) return;

    const channel = await guild.channels.fetch(channelId);
    if (!channel || channel.type !== ChannelType.GuildText) return;

    const embed = new EmbedBuilder()
      .setTitle(`${TITLES[entry.action] ?? entry.action} | caso ${entry.caseId.slice(0, 8)}`)
      .setColor(COLORS[entry.action] ?? 0x5865f2)
      .addFields(
        { name: "Alvo", value: `<@${entry.targetId}> (${entry.targetId})`, inline: true },
        {
          name: "Responsável",
          value: entry.actorId === "system" ? "Sistema" : `<@${entry.actorId}>`,
          inline: true,
        },
      )
      .setFooter({ text: `Caso ${entry.caseId}` })
      .setTimestamp();

    if (entry.durationSeconds) {
      embed.addFields({ name: "Duração", value: formatDuration(entry.durationSeconds), inline: true });
    }
    if (entry.reason) {
      embed.addFields({ name: "Motivo", value: entry.reason.slice(0, 1024) });
    }

    await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
  } catch (error) {
    logger.error(`Falha ao publicar o log de moderação no servidor ${guild.id}`, error);
  }
}
