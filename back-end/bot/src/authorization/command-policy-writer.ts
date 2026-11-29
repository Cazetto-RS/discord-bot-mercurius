import { z } from "zod";
import { supabase } from "../database/supabase.js";
import type { CommandPolicy } from "./command-policy.js";

export type CommandPolicyInput = Pick<
  CommandPolicy,
  | "guild_id" | "command_name" | "enabled" | "role_mode"
  | "allowed_role_ids" | "minimum_role_id" | "channel_mode"
  | "allowed_channel_ids" | "blocked_channel_ids"
>;

const commandPolicyInputSchema = z.strictObject({
  guild_id: z.string().regex(/^\d{17,20}$/),
  command_name: z.string().regex(/^[a-z0-9_-]{1,32}$/),
  enabled: z.boolean(),
  role_mode: z.enum(["specific", "minimum"]),
  allowed_role_ids: z.array(z.string().regex(/^\d{17,20}$/)),
  minimum_role_id: z.string().regex(/^\d{17,20}$/).nullable(),
  channel_mode: z.enum(["all", "allowlist"]),
  allowed_channel_ids: z.array(z.string().regex(/^\d{17,20}$/)),
  blocked_channel_ids: z.array(z.string().regex(/^\d{17,20}$/)),
}).superRefine((policy, ctx) => {
  if (policy.enabled && policy.role_mode === "specific" && policy.allowed_role_ids.length === 0) {
    ctx.addIssue({ code: "custom", message: "Defina ao menos um cargo autorizado.", path: ["allowed_role_ids"] });
  }
  if (policy.enabled && policy.role_mode === "minimum" && !policy.minimum_role_id) {
    ctx.addIssue({ code: "custom", message: "Informe o cargo mínimo.", path: ["minimum_role_id"] });
  }
  if (policy.enabled && policy.channel_mode === "allowlist" && policy.allowed_channel_ids.length === 0) {
    ctx.addIssue({ code: "custom", message: "Defina ao menos um canal autorizado.", path: ["allowed_channel_ids"] });
  }
});

/** Operação PRIVILEGIADA interna. O chamador deve validar a autorização antes. */
export async function saveCommandPolicy(policy: CommandPolicyInput): Promise<void> {
  const validated = commandPolicyInputSchema.parse(policy);
  const { error } = await supabase
    .from("guild_command_policies")
    .upsert(validated, { onConflict: "guild_id,command_name" });

  if (error) throw new Error("Não foi possível salvar a política do comando.");
}
