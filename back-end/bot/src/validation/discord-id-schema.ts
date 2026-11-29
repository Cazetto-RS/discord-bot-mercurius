import {z} from "zod";

// Identificador Discord (Snowflake). Mantido como string para evitar perda de precisão com números JS

export const discordIdSchema = z
    .string()
    .regex(
        /^[0-9]{17,20}$/,
        "ID do Discord inválido."
    );