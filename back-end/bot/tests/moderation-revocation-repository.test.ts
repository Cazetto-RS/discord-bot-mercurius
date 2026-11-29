import { beforeEach, describe, expect, it, vi } from "vitest";

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("../src/database/supabase.js", () => ({ supabase: { from } }));

import {
  MAX_REVOKE_ATTEMPTS,
  findExpiredTemporaryBans,
  markCaseRevoked,
  recordRevokeFailure,
} from "../src/modules/moderation/moderation.repository.js";

const guildId = "123456789012345678";
const target = "987654321098765432";
const caseId = "107f705b-9f24-47d4-a59b-52dbdd770b99";

// Query encadeável e "awaitable" que registra cada filtro aplicado.
function chain(result: { data?: unknown; error: unknown }) {
  const calls: Array<[string, unknown[]]> = [];
  const query: Record<string, unknown> = {};
  for (const method of ["select", "update", "eq", "is", "lt", "lte", "order", "limit"]) {
    query[method] = vi.fn((...args: unknown[]) => {
      calls.push([method, args]);
      return query;
    });
  }
  query.then = (resolve: (value: unknown) => unknown) => resolve(result);
  return { query, calls };
}

beforeEach(() => { from.mockReset(); });

describe("Repositório de banimentos temporários expirados", () => {
  it("busca só bans temporários bem-sucedidos, vencidos e não removidos", async () => {
    const { query, calls } = chain({
      data: [{ id: caseId, guild_id: guildId, target_user_id: target, revoke_attempts: 2 }],
      error: null,
    });
    from.mockReturnValue(query);

    const result = await findExpiredTemporaryBans();

    expect(from).toHaveBeenCalledWith("moderation_cases");
    expect(calls).toEqual(
      expect.arrayContaining([
        ["eq", ["action", "ban"]],
        ["eq", ["punishment_type", "temporary"]],
        ["eq", ["status", "success"]],
        ["is", ["revoked_at", null]],
        ["lt", ["revoke_attempts", MAX_REVOKE_ATTEMPTS]],
      ]),
    );
    expect(result).toEqual([{ id: caseId, guildId, targetUserId: target, revokeAttempts: 2 }]);
  });

  it("lança erro genérico quando a consulta falha", async () => {
    from.mockReturnValue(chain({ error: { message: "detalhe interno" } }).query);

    await expect(findExpiredTemporaryBans()).rejects.toThrow("Não foi possível consultar");
  });

  it("rejeita linhas fora do formato esperado", async () => {
    from.mockReturnValue(chain({ data: [{ id: "x" }], error: null }).query);

    await expect(findExpiredTemporaryBans()).rejects.toThrow();
  });

  it("marca como removido filtrando por servidor, caso e ainda não removido", async () => {
    const { query, calls } = chain({ error: null });
    from.mockReturnValue(query);

    await markCaseRevoked({ guildId, caseId });

    expect(calls).toEqual(
      expect.arrayContaining([
        ["eq", ["guild_id", guildId]],
        ["eq", ["id", caseId]],
        ["is", ["revoked_at", null]],
      ]),
    );
  });

  it("grava tentativas e código de erro da falha", async () => {
    const { query, calls } = chain({ error: null });
    from.mockReturnValue(query);

    await recordRevokeFailure({ guildId, caseId, attempts: 3, errorCode: "DISCORD_UNBAN_FAILED" });

    expect(calls[0]).toEqual([
      "update",
      [{ revoke_attempts: 3, revoke_error_code: "DISCORD_UNBAN_FAILED" }],
    ]);
  });

  it("rejeita IDs inválidos antes de consultar o banco", async () => {
    await expect(markCaseRevoked({ guildId: "abc", caseId })).rejects.toThrow();
    expect(from).not.toHaveBeenCalled();
  });
});
