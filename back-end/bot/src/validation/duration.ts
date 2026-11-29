export type DurationUnit = "m" | "h" | "d" | "w";

const SECONDS_PER_UNIT: Record<DurationUnit, number> = {
    m: 60,
    h: 3600,
    d: 86400,
    w: 604800,
};

// Converte uma duração textual em segundos. Exemplo: 30m -> 1800s, 12h -> 43200s... Retorna null quando o valor é inválido

export function parseDuration(
    input: string
): number | null {
    const match = /^([1-9]\d*)(m|h|d|w)$/
        .exec(input.trim().toLowerCase());

    if (!match) {
        return null;
    }

    const amount = Number(match[1]);
    const unit = match[2] as DurationUnit;

    const seconds = amount *  SECONDS_PER_UNIT[unit];

    if (!Number.isSafeInteger(seconds)) {
        return null;
    }

    return seconds;
}

// Formata segundos em texto curto. Exemplo: 90000 -> "1d 1h"
export function formatDuration(seconds: number): string {
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor((seconds % 86400) / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);

    const parts = [
        days > 0 ? `${days}d` : "",
        hours > 0 ? `${hours}h` : "",
        minutes > 0 ? `${minutes}min` : "",
    ].filter(Boolean);

    return parts.length > 0 ? parts.join(" ") : `${seconds}s`;
}
