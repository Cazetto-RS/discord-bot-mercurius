import { z } from "zod";
import { discordIdSchema } from "./discord-id-schema.js";

export const MIN_DURATION_SECONDS = 60;

// Limite do Discord para timeout: 28 dias.
export const MAX_TIMEOUT_SECONDS = 28 * 24 * 60 * 60;

const reasonSchema = z.string().trim().min(3).max(512);

export const kickRequestSchema = z.strictObject({
  targetUserId: discordIdSchema,
  reason: reasonSchema,
});

export const timeoutRequestSchema = z.strictObject({
  targetUserId: discordIdSchema,
  reason: reasonSchema,
  durationSeconds: z
    .number()
    .int()
    .min(MIN_DURATION_SECONDS)
    .max(MAX_TIMEOUT_SECONDS),
});
