
import { z } from "zod";
import { supabase } from "../database/supabase.js";
import type { CommandPolicy } from "./command-policy.js";

const commandPolicySchema = z.strictObject({
  guild_id: z.string().min(1),
  command_name: z.string().min(1),
  enabled: z.boolean(),

  role_mode: z.enum(["specific", "minimum"]),
  allowed_role_ids: z.array(z.string()),
  minimum_role_id: z.string().nullable(),

  channel_mode: z.enum(["all", "allowlist"]),
  allowed_channel_ids: z.array(z.string()),
  blocked_channel_ids: z.array(z.string()),
});

export type PolicyLookupResult =
  | { status: "found"; policy: CommandPolicy }
  | { status: "not_found" }
  | { status: "error"; reason: "DATABASE_ERROR" | "INVALID_POLICY" };

// Busca a política de um comando em um servidor. A consulta sempre utiliza guild_id E command_name

export async function findCommandPolicy(
  guildId: string,
  commandName: string
): Promise<PolicyLookupResult> {
  try {
    const { data, error } = await supabase
      .from("guild_command_policies")
      .select(
        [
          "guild_id",
          "command_name",
          "enabled",
          "role_mode",
          "allowed_role_ids",
          "minimum_role_id",
          "channel_mode",
          "allowed_channel_ids",
          "blocked_channel_ids",
        ].join(",")
      )
      .eq("guild_id", guildId)
      .eq("command_name", commandName)
      .maybeSingle();

    if (error) {
      return {
        status: "error",
        reason: "DATABASE_ERROR",
      };
    }

    if (!data) {
      return { status: "not_found" };
    }

    const parsed = commandPolicySchema.safeParse(data);

    if (!parsed.success) {
      return {
        status: "error",
        reason: "INVALID_POLICY",
      };
    }

    if (
      parsed.data.guild_id !== guildId ||
      parsed.data.command_name !== commandName
    ) {
      return {
        status: "error",
        reason: "INVALID_POLICY",
      };
    }

    return {
      status: "found",
      policy: parsed.data,
    };
  } catch {
    return {
      status: "error",
      reason: "DATABASE_ERROR",
    };
  }
}
