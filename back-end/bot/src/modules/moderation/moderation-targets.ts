import type { Client, Guild, GuildMember } from "discord.js";

import { discordErrorCode } from "../../utils/discord-error.js";

const UNKNOWN_MEMBER = 10007;

/** Dados do alvo que são gravados no caso. */
export interface CaseTarget {
  id: string;
  username: string | null;
  displayName: string | null;
  avatarUrl: string | null;
}

export function memberTarget(member: GuildMember): CaseTarget {
  return {
    id: member.id,
    username: member.user.username,
    displayName: member.displayName,
    avatarUrl: member.user.displayAvatarURL(),
  };
}

/** Busca o membro; devolve null se ele não estiver no servidor e propaga qualquer outro erro. */
export async function fetchMemberOrNull(guild: Guild, id: string): Promise<GuildMember | null> {
  try {
    return await guild.members.fetch(id);
  } catch (error) {
    if (discordErrorCode(error) === UNKNOWN_MEMBER) return null;
    throw error;
  }
}

/** Para alvos que não são membros (banidos ou que já saíram). Null se o usuário não existir. */
export async function fetchUserTarget(client: Client, id: string): Promise<CaseTarget | null> {
  try {
    const user = await client.users.fetch(id);

    return {
      id: user.id,
      username: user.username,
      displayName: user.globalName ?? user.username,
      avatarUrl: user.displayAvatarURL(),
    };
  } catch {
    return null;
  }
}
