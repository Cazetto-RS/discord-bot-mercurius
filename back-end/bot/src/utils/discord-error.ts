// Extrai o código numérico de um erro da API do Discord (ex.: 10026 = banimento desconhecido).
export function discordErrorCode(error: unknown): number | undefined {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "number"
  ) {
    return error.code;
  }

  return undefined;
}
