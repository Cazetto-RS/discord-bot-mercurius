import { z } from "zod";
import { discordIdSchema } from "./discord-id-schema.js";

export const MAX_TEMP_BAN_SECONDS = 365 * 24 * 60 * 60;

// Dados informados ao solicitar um banimento. Informações de auditoria, como moderador, servidor e data, serão obtidas pelo backend.

export const banRequestSchema = z
    .discriminatedUnion("type", [
        z.strictObject({
            targetUserId: discordIdSchema,
            reason: z.string().trim().min(3).max(512),
            type: z.literal("permanent"),
            durationSeconds: z.null(),
        }),

        z.strictObject({
            targetUserId: discordIdSchema,
            reason: z.string().trim().min(3).max(512),
            type: z.literal("temporary"),
            durationSeconds: z
                .number()
                .int()
                .min(60)
                .max(MAX_TEMP_BAN_SECONDS),
        }),
    ]);

export type BanRequest = z.infer<typeof banRequestSchema>;