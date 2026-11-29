import type {
  AuthorizationContext,
  AuthorizationDecision,
  CommandPolicy,
} from "./command-policy.js";

/** Função pura: nega por padrão e não depende do Discord nem do Supabase. */
export function evaluateCommandPolicy(
  policy: CommandPolicy | null,
  context: AuthorizationContext,
): AuthorizationDecision {
  if (!policy) return { allowed: false, reason: "POLICY_NOT_FOUND" };
  if (!policy.enabled) return { allowed: false, reason: "COMMAND_DISABLED" };

  // Verificar consistência ANTES de avaliar cargo/canal; sem bypass por listas vazias.
  if (
    !["specific", "minimum"].includes(policy.role_mode) ||
    !["all", "allowlist"].includes(policy.channel_mode) ||
    (policy.role_mode === "specific" && policy.allowed_role_ids.length === 0) ||
    (policy.role_mode === "minimum" && !policy.minimum_role_id?.trim()) ||
    (policy.channel_mode === "allowlist" && policy.allowed_channel_ids.length === 0)
  ) {
    return { allowed: false, reason: "INVALID_POLICY" };
  }

  if (policy.blocked_channel_ids.includes(context.channelId)) {
    return { allowed: false, reason: "CHANNEL_BLOCKED" };
  }
  if (
    policy.channel_mode === "allowlist" &&
    !policy.allowed_channel_ids.includes(context.channelId)
  ) {
    return { allowed: false, reason: "CHANNEL_NOT_ALLOWED" };
  }

  if (policy.role_mode === "specific") {
    if (!policy.allowed_role_ids.some((id) => context.memberRoleIds.includes(id))) {
      return { allowed: false, reason: "ROLE_NOT_ALLOWED" };
    }
  } else if (!context.meetsMinimumRole) {
    return { allowed: false, reason: "ROLE_NOT_ALLOWED" };
  }

  return { allowed: true, reason: "ALLOWED" };
}
