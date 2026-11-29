import type { Guild } from "discord.js";
import { evaluateCommandPolicy, } from "./authorization-service.js";
import { findCommandPolicy, } from "./command-policy-repository.js";
import type { AuthorizationDecision, } from "./command-policy.js";

export interface DiscordAuthorizationInput {
  guild: Guild;
  userId: string;
  channelId: string;
  commandName: string;
}

// Verifica se um usuário pode executar determinado comando em um servidor e canal do Discord
export async function authorizeDiscordCommand(
  input: DiscordAuthorizationInput
): Promise<AuthorizationDecision> {
  const {
    guild,
    userId,
    channelId,
    commandName,
  } = input;

  // 1. Consulta as regras do servidor.
  const lookup = await findCommandPolicy(
    guild.id,
    commandName
  );

  if (lookup.status === "not_found") {
    return {
      allowed: false,
      reason: "POLICY_NOT_FOUND",
    };
  }

  if (lookup.status === "error") {
    return {
      allowed: false,
      reason: lookup.reason,
    };
  }

  const policy = lookup.policy;

  // 2. Comando desativado: não precisamos
  // consultar os cargos no Discord.
  if (!policy.enabled) {
    return {
      allowed: false,
      reason: "COMMAND_DISABLED",
    };
  }

  try {
    // 3. Busca o membro atual no servidor.
    const member = await guild.members.fetch(userId);

    let meetsMinimumRole = false;

    // 4. Compara a hierarquia quando necessário.
    if (policy.role_mode === "minimum") {
      if (!policy.minimum_role_id) {
        return {
          allowed: false,
          reason: "INVALID_POLICY",
        };
      }

      const minimumRole = await guild.roles.fetch(
        policy.minimum_role_id
      );

      if (!minimumRole) {
        return {
          allowed: false,
          reason: "ROLE_NOT_FOUND",
        };
      }

      meetsMinimumRole =
        member.roles.highest.comparePositionTo(
          minimumRole
        ) >= 0;
    }

    // 5. Reutiliza nossa função pura.
    return evaluateCommandPolicy(policy, {
      channelId,
      memberRoleIds: [...member.roles.cache.keys()],
      meetsMinimumRole,
    });
  } catch (error) {
    // A API pode falhar ou o usuário pode
    // não estar mais no servidor.
    const code =
      typeof error === "object" &&
      error !== null &&
      "code" in error
        ? error.code
        : undefined;

    return {
      allowed: false,
      reason:
        code === 10007
          ? "MEMBER_NOT_FOUND"
          : "DISCORD_ERROR",
    };
  }
}
