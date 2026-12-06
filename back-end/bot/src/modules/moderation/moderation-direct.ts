import {
  MessageFlags,
  PermissionFlagsBits,
  type ChatInputCommandInteraction,
  type GuildMember,
} from "discord.js";

import { discordErrorCode } from "../../utils/discord-error.js";
import { logger } from "../../utils/logger.js";
import { reasonRequestSchema } from "../../validation/moderation.schema.js";
import { moderatorOutranks, type DirectAction } from "./moderation-actions.js";
import { authorizeSlashCommand } from "./moderation-command.js";
import { runModerationCase } from "./moderation-executor.js";
import {
  fetchMemberOrNull,
  fetchUserTarget,
  memberTarget,
  type CaseTarget,
} from "./moderation-targets.js";
import { markActiveBansRevoked } from "./moderation.repository.js";

const UNKNOWN_BAN = 10026;

const LABELS: Record<DirectAction, string> = {
  unban: "remoção do banimento",
  untimeout: "remoção do timeout",
  warn: "aviso",
};

/**
 * /unban, /untimeout e /warn: sem modal, o motivo vem como opção do comando.
 * Seguem o mesmo fluxo de /ban: política, hierarquia, caso e auditoria.
 */
export async function runDirectCommand(
  interaction: ChatInputCommandInteraction,
  action: DirectAction,
): Promise<void> {
  const guild = await authorizeSlashCommand(interaction, action);
  if (!guild || !interaction.channelId) return;

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const user = interaction.options.getUser("usuario", true);

  const request = reasonRequestSchema.safeParse({
    targetUserId: user.id,
    reason: interaction.options.getString("motivo", true),
  });

  if (!request.success) {
    await interaction.editReply("Motivo inválido: use de 3 a 512 caracteres.");
    return;
  }

  const { reason } = request.data;

  if (user.id === interaction.user.id || user.id === guild.ownerId) {
    await interaction.editReply("Esse usuário não pode ser alvo desta ação por você.");
    return;
  }

  let member: GuildMember | null;
  let moderator: GuildMember;
  let botMember: GuildMember;

  try {
    [member, moderator, botMember] = await Promise.all([
      fetchMemberOrNull(guild, user.id),
      guild.members.fetch(interaction.user.id),
      guild.members.fetchMe(),
    ]);
  } catch {
    await interaction.editReply("Não foi possível verificar os membros e cargos.");
    return;
  }

  const isOwner = interaction.user.id === guild.ownerId;
  let target: CaseTarget;
  let successText: string;
  let apply: (auditReason: string) => Promise<void>;

  if (action === "unban") {
    if (!botMember.permissions.has(PermissionFlagsBits.BanMembers)) {
      await interaction.editReply("O Mercurius não tem a permissão Banir Membros.");
      return;
    }

    try {
      await guild.bans.fetch(user.id);
    } catch (error) {
      await interaction.editReply(
        discordErrorCode(error) === UNKNOWN_BAN
          ? "Esse usuário não está banido."
          : "Não foi possível consultar a lista de banidos.",
      );
      return;
    }

    const userTarget = await fetchUserTarget(interaction.client, user.id);
    target = userTarget ?? { id: user.id, username: null, displayName: null, avatarUrl: null };
    successText = `<@${user.id}> foi desbanido.`;
    apply = async (auditReason) => {
      await guild.members.unban(user.id, auditReason);

      // Evita que o agendador tente remover o mesmo banimento depois.
      try {
        await markActiveBansRevoked({ guildId: guild.id, targetUserId: user.id });
      } catch (error) {
        logger.error(`Desbanido, mas não foi possível cancelar a expiração: ${user.id}`, error);
      }
    };
  } else {
    if (!member) {
      await interaction.editReply("Esse usuário não está no servidor.");
      return;
    }

    if (!moderatorOutranks(moderator, member, isOwner)) {
      await interaction.editReply("Você não pode agir sobre um membro com cargo igual ou superior ao seu.");
      return;
    }

    target = memberTarget(member);

    if (action === "untimeout") {
      if (!member.isCommunicationDisabled()) {
        await interaction.editReply("Esse membro não está em timeout.");
        return;
      }

      if (!botMember.permissions.has(PermissionFlagsBits.ModerateMembers) || !member.moderatable) {
        await interaction.editReply("O Mercurius não tem permissão ou hierarquia suficiente para isso.");
        return;
      }

      successText = `O timeout de <@${user.id}> foi removido.`;
      apply = async (auditReason) => {
        await member.timeout(null, auditReason);
      };
    } else {
      successText = `<@${user.id}> recebeu um aviso.`;
      apply = async () => {
        // O aviso é registrado no caso; a DM é só uma cortesia e pode estar bloqueada.
        try {
          await member.send(`Você recebeu um aviso em **${guild.name}**.\nMotivo: ${reason}`);
        } catch {
          // DMs fechadas não impedem o aviso.
        }
      };
    }
  }

  const message = await runModerationCase({
    guild,
    action,
    actor: { id: interaction.user.id, username: interaction.user.username },
    channelId: interaction.channelId,
    interactionId: interaction.id,
    target,
    reason,
    durationSeconds: null,
    punishmentType: null,
    label: LABELS[action],
    successText,
    apply,
  });

  await interaction.editReply(message);
}
