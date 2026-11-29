import { z } from "zod";
import { supabase } from "../database/supabase.js";
import { discordIdSchema } from "../validation/discord-id-schema.js";

const auditSchema = z.strictObject({
  guildId: discordIdSchema,
  module: z.string().regex(/^[a-z_]{2,40}$/),
  eventType: z.string().regex(/^[a-z_]{2,80}$/),
  actorId: z.union([discordIdSchema, z.literal("system")]),
  targetUserId: discordIdSchema.nullable(),
  moderationCaseId: z.uuid().nullable(),
  source: z.enum(["discord", "dashboard", "system"]),
  result: z.enum(["pending", "success", "failed", "denied"]),
  metadata: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).default({}),
});

export type AuditEventInput = z.input<typeof auditSchema>;

/** Registra um evento independente do módulo. Nunca grava token, segredo ou erro bruto. */
export async function appendAuditEvent(input: AuditEventInput): Promise<string> {
  const value = auditSchema.parse(input);
  const { data, error } = await supabase.from("audit_events").insert({
    guild_id: value.guildId,
    module: value.module,
    event_type: value.eventType,
    actor_id: value.actorId,
    target_user_id: value.targetUserId,
    moderation_case_id: value.moderationCaseId,
    source: value.source,
    result: value.result,
    metadata: value.metadata,
  }).select("id").single();
  if (error || typeof data?.id !== "string") {
    throw new Error("Não foi possível registrar o evento de auditoria.");
  }
  return data.id;
}
