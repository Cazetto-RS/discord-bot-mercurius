import { z } from "zod";
import { supabase } from "../../database/supabase.js";
import { discordIdSchema } from "../../validation/discord-id-schema.js";

// O repositório NUNCA decide quem pode punir. O serviço de aplicação
// deve autenticar/autorizar o ator antes de chamar estas funções.
const createCaseSchema = z.strictObject({
  guildId: discordIdSchema,
  targetUserId: discordIdSchema,
  targetUsername: z.string().max(128).nullable(),
  targetDisplayName: z.string().max(128).nullable(),
  targetAvatarUrl: z.url().max(2048).nullable(),
  moderatorId: discordIdSchema,
  moderatorUsername: z.string().max(128).nullable(),
  action: z.enum(["ban", "unban", "kick", "timeout", "untimeout", "warn"]),
  punishmentType: z.enum(["permanent", "temporary"]).nullable(),
  reason: z.string().trim().min(3).max(512),
  durationSeconds: z.number().int().positive().nullable(),
  expiresAt: z.iso.datetime().nullable(),
  source: z.enum(["discord", "dashboard"]),
  sourceChannelId: discordIdSchema.nullable(),
  interactionId: discordIdSchema.nullable(),
}).superRefine((input, ctx) => {
  if (input.action === "ban" && !input.punishmentType) {
    ctx.addIssue({ code: "custom", path: ["punishmentType"], message: "Banimento exige tipo." });
  }
  if (input.punishmentType === "temporary" && (!input.durationSeconds || !input.expiresAt)) {
    ctx.addIssue({ code: "custom", path: ["expiresAt"], message: "Punição temporária exige prazo." });
  }
  if (input.punishmentType !== "temporary" && (input.durationSeconds !== null || input.expiresAt !== null)) {
    ctx.addIssue({ code: "custom", path: ["durationSeconds"], message: "Somente punição temporária aceita prazo." });
  }
});

export type CreateModerationCaseInput = z.input<typeof createCaseSchema>;
export type ModerationResult = "success" | "failed";

/** Abre o caso como pending ANTES da chamada à API do Discord. */
export async function createModerationCase(input: CreateModerationCaseInput): Promise<string> {
  const value = createCaseSchema.parse(input);
  const { data, error } = await supabase.from("moderation_cases").insert({
    guild_id: value.guildId,
    target_user_id: value.targetUserId,
    target_username: value.targetUsername,
    target_display_name: value.targetDisplayName,
    target_avatar_url: value.targetAvatarUrl,
    moderator_id: value.moderatorId,
    moderator_username: value.moderatorUsername,
    action: value.action,
    punishment_type: value.punishmentType,
    reason: value.reason,
    duration_seconds: value.durationSeconds,
    expires_at: value.expiresAt,
    source: value.source,
    source_channel_id: value.sourceChannelId,
    interaction_id: value.interactionId,
    status: "pending",
  }).select("id").single();

  if (error || typeof data?.id !== "string") {
    throw new Error("Não foi possível registrar a solicitação de moderação.");
  }
  return data.id;
}

/** Só finaliza um caso pending, dentro do mesmo servidor. */
export async function finishModerationCase(input: {
  guildId: string;
  caseId: string;
  result: ModerationResult;
  errorCode?: string | null;
}): Promise<void> {
  const guildId = discordIdSchema.parse(input.guildId);
  const caseId = z.uuid().parse(input.caseId);
  const errorCode = input.result === "failed" ? (input.errorCode ?? "UNKNOWN_ERROR") : null;
  if (errorCode && !/^[A-Z0-9_]{1,80}$/.test(errorCode)) {
    throw new Error("Código de falha inválido.");
  }
  const { data, error } = await supabase.from("moderation_cases")
    .update({
      status: input.result,
      executed_at: input.result === "success" ? new Date().toISOString() : null,
      error_code: errorCode,
    })
    .eq("guild_id", guildId)
    .eq("id", caseId)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();

  if (error || !data) {
    throw new Error("Não foi possível finalizar o caso; estado, servidor ou ID inválido.");
  }
}

/** Quantas vezes o bot tenta remover um banimento temporário expirado antes de desistir. */
export const MAX_REVOKE_ATTEMPTS = 20;

export interface ExpiredBan {
  id: string;
  guildId: string;
  targetUserId: string;
  revokeAttempts: number;
}

const expiredBanRowSchema = z.object({
  id: z.uuid(),
  guild_id: discordIdSchema,
  target_user_id: discordIdSchema,
  revoke_attempts: z.number().int().min(0),
});

/** Banimentos temporários aplicados com sucesso, já vencidos e ainda não removidos. */
export async function findExpiredTemporaryBans(limit = 25): Promise<ExpiredBan[]> {
  const { data, error } = await supabase.from("moderation_cases")
    .select("id,guild_id,target_user_id,revoke_attempts")
    .eq("action", "ban")
    .eq("punishment_type", "temporary")
    .eq("status", "success")
    .is("revoked_at", null)
    .lt("revoke_attempts", MAX_REVOKE_ATTEMPTS)
    .lte("expires_at", new Date().toISOString())
    .order("expires_at", { ascending: true })
    .limit(limit);

  if (error) throw new Error("Não foi possível consultar banimentos expirados.");

  return z.array(expiredBanRowSchema).parse(data ?? []).map((row) => ({
    id: row.id,
    guildId: row.guild_id,
    targetUserId: row.target_user_id,
    revokeAttempts: row.revoke_attempts,
  }));
}

/** Marca o banimento temporário como removido. Idempotente. */
export async function markCaseRevoked(input: { guildId: string; caseId: string }): Promise<void> {
  const guildId = discordIdSchema.parse(input.guildId);
  const caseId = z.uuid().parse(input.caseId);

  const { error } = await supabase.from("moderation_cases")
    .update({ revoked_at: new Date().toISOString(), revoke_error_code: null })
    .eq("guild_id", guildId)
    .eq("id", caseId)
    .is("revoked_at", null);

  if (error) throw new Error("Não foi possível registrar a remoção do banimento.");
}

/** Guarda a tentativa que falhou; `attempts` é o total já contando esta. */
export async function recordRevokeFailure(input: {
  guildId: string;
  caseId: string;
  attempts: number;
  errorCode: string;
}): Promise<void> {
  const guildId = discordIdSchema.parse(input.guildId);
  const caseId = z.uuid().parse(input.caseId);

  const { error } = await supabase.from("moderation_cases")
    .update({ revoke_attempts: input.attempts, revoke_error_code: input.errorCode })
    .eq("guild_id", guildId)
    .eq("id", caseId)
    .is("revoked_at", null);

  if (error) throw new Error("Não foi possível registrar a falha de remoção do banimento.");
}

/** Cancela a remoção automática de bans temporários de um usuário que acabou de ser desbanido. */
export async function markActiveBansRevoked(input: { guildId: string; targetUserId: string }): Promise<void> {
  const guildId = discordIdSchema.parse(input.guildId);
  const targetUserId = discordIdSchema.parse(input.targetUserId);

  const { error } = await supabase.from("moderation_cases")
    .update({ revoked_at: new Date().toISOString(), revoke_error_code: null })
    .eq("guild_id", guildId)
    .eq("target_user_id", targetUserId)
    .eq("action", "ban")
    .eq("punishment_type", "temporary")
    .eq("status", "success")
    .is("revoked_at", null);

  if (error) throw new Error("Não foi possível cancelar a expiração dos banimentos.");
}

export interface StaleCase {
  id: string;
  guildId: string;
  targetUserId: string;
  action: string;
  expiresAt: string | null;
}

const staleCaseRowSchema = z.object({
  id: z.uuid(),
  guild_id: discordIdSchema,
  target_user_id: discordIdSchema,
  action: z.string(),
  expires_at: z.string().nullable(),
});

/** Casos que ficaram `pending` por mais tempo que o normal (processo caiu no meio da punição). */
export async function findStalePendingCases(olderThanMinutes = 10, limit = 25): Promise<StaleCase[]> {
  const cutoff = new Date(Date.now() - olderThanMinutes * 60_000).toISOString();

  const { data, error } = await supabase.from("moderation_cases")
    .select("id,guild_id,target_user_id,action,expires_at")
    .eq("status", "pending")
    .lt("created_at", cutoff)
    .order("created_at", { ascending: true })
    .limit(limit);

  if (error) throw new Error("Não foi possível consultar casos pendentes.");

  return z.array(staleCaseRowSchema).parse(data ?? []).map((row) => ({
    id: row.id,
    guildId: row.guild_id,
    targetUserId: row.target_user_id,
    action: row.action,
    expiresAt: row.expires_at,
  }));
}

export interface UserCase {
  id: string;
  action: string;
  status: string;
  reason: string;
  moderatorId: string;
  createdAt: string;
}

const userCaseRowSchema = z.object({
  id: z.uuid(),
  action: z.string(),
  status: z.string(),
  reason: z.string(),
  moderator_id: discordIdSchema,
  created_at: z.string(),
});

/** Últimos casos de um usuário em um servidor, do mais recente para o mais antigo. */
export async function listUserCases(guildIdInput: string, userIdInput: string, limit = 10): Promise<UserCase[]> {
  const guildId = discordIdSchema.parse(guildIdInput);
  const userId = discordIdSchema.parse(userIdInput);

  const { data, error } = await supabase.from("moderation_cases")
    .select("id,action,status,reason,moderator_id,created_at")
    .eq("guild_id", guildId)
    .eq("target_user_id", userId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw new Error("Não foi possível consultar o histórico.");

  return z.array(userCaseRowSchema).parse(data ?? []).map((row) => ({
    id: row.id,
    action: row.action,
    status: row.status,
    reason: row.reason,
    moderatorId: row.moderator_id,
    createdAt: row.created_at,
  }));
}
