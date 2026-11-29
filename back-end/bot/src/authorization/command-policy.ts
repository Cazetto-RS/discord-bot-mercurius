// Representa as configurações de um comando armazenadas no Supabase

export interface CommandPolicy {
    guild_id: string;
    command_name: string;
    enabled: boolean;

    role_mode: "specific" | "minimum";
    allowed_role_ids: string[];
    minimum_role_id: string | null;

    channel_mode: "all" | "allowlist";
    allowed_channel_ids: string[];
    blocked_channel_ids: string[];
}

// Informações confiáveis necessárias para decidir se uma execução pode ser autorizado
export interface AuthorizationContext {
    channelId: string;
    memberRoleIds: string[];

    // Resultado da comparação da hierarquia de cargos. Deve ser calculado pelo backend usando o discord, nunca aceito diretamente do navegador.
    meetsMinimumRole: boolean;
}

export type AuthorizationReason =
  | "ALLOWED"
  | "POLICY_NOT_FOUND"
  | "COMMAND_DISABLED"
  | "ROLE_NOT_ALLOWED"
  | "CHANNEL_NOT_ALLOWED"
  | "CHANNEL_BLOCKED"
  | "INVALID_POLICY"
  | "DATABASE_ERROR"
  | "MEMBER_NOT_FOUND"
  | "ROLE_NOT_FOUND"
  | "DISCORD_ERROR";

export interface AuthorizationDecision {
    allowed: boolean;
    reason: AuthorizationReason;
}