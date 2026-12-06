import { beforeEach, describe, expect, it, vi } from "vitest";

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("../src/database/supabase.js", () => ({ supabase: { from } }));

import {
  findStalePendingCases,
  listUserCases,
  markActiveBansRevoked,
} from "../src/modules/moderation/moderation.repository.js";
import {
  getLogChannelId,
  saveLogChannel,
} from "../src/modules/moderation/moderation-settings.repository.js";

const guildId = "123456789012345678";
const userId = "987654321098765432";
const channelId = "111111111111111111";
const caseId = "107f705b-9f24-47d4-a59b-52dbdd770b99";

function chain(result: { data?: unknown; error: unknown }) {
  const calls: Array<[string, unknown[]]> = [];
  const query: Record<string, unknown> = {};
  for (const method of ["select", "update", "upsert", "eq", "is", "lt", "order", "limit", "maybeSingle"]) {
    query[method] = vi.fn((...args: unknown[]) => {
      calls.push([method, args]);
      return query;
    });
  }
  query.then = (resolve: (value: unknown) => unknown) => resolve(result);
  return { query, calls };
}

beforeEach(() => { from.mockReset(); });

describe("Consultas de casos", () => {
  it("busca casos pending mais antigos que o limite, do mais velho ao mais novo", async () => {
    const { query, calls } = chain({
      data: [{ id: caseId, guild_id: guildId, target_user_id: userId, action: "ban", expires_at: null }],
      error: null,
    });
    from.mockReturnValue(query);

    const result = await findStalePendingCases(10);

    expect(calls).toEqual(expect.arrayContaining([
      ["eq", ["status", "pending"]],
      ["order", ["created_at", { ascending: true }]],
    ]));
    expect(calls.some(([method, args]) => method === "lt" && args[0] === "created_at")).toBe(true);
    expect(result).toEqual([{ id: caseId, guildId, targetUserId: userId, action: "ban", expiresAt: null }]);
  });

  it("lista o histórico filtrando por servidor e usuário, do mais recente", async () => {
    const { query, calls } = chain({
      data: [{ id: caseId, action: "warn", status: "success", reason: "Spam", moderator_id: userId, created_at: "2026-11-29T10:00:00Z" }],
      error: null,
    });
    from.mockReturnValue(query);

    const result = await listUserCases(guildId, userId, 5);

    expect(calls).toEqual(expect.arrayContaining([
      ["eq", ["guild_id", guildId]],
      ["eq", ["target_user_id", userId]],
      ["order", ["created_at", { ascending: false }]],
      ["limit", [5]],
    ]));
    expect(result[0]).toMatchObject({ action: "warn", moderatorId: userId, reason: "Spam" });
  });

  it("não consulta o banco com IDs inválidos", async () => {
    await expect(listUserCases("abc", userId)).rejects.toThrow();
    expect(from).not.toHaveBeenCalled();
  });

  it("cancela a expiração só dos bans temporários bem-sucedidos e ainda ativos", async () => {
    const { query, calls } = chain({ error: null });
    from.mockReturnValue(query);

    await markActiveBansRevoked({ guildId, targetUserId: userId });

    expect(calls).toEqual(expect.arrayContaining([
      ["eq", ["guild_id", guildId]],
      ["eq", ["target_user_id", userId]],
      ["eq", ["action", "ban"]],
      ["eq", ["punishment_type", "temporary"]],
      ["eq", ["status", "success"]],
      ["is", ["revoked_at", null]],
    ]));
  });

  it("propaga erro genérico, sem detalhes do banco", async () => {
    from.mockReturnValue(chain({ error: { message: "detalhe interno" } }).query);

    await expect(listUserCases(guildId, userId)).rejects.toThrow("Não foi possível consultar o histórico.");
  });
});

describe("Configuração do canal de logs", () => {
  it("lê o canal configurado ou null", async () => {
    from.mockReturnValue(chain({ data: { log_channel_id: channelId }, error: null }).query);
    expect(await getLogChannelId(guildId)).toBe(channelId);

    from.mockReturnValue(chain({ data: null, error: null }).query);
    expect(await getLogChannelId(guildId)).toBeNull();
  });

  it("grava por upsert usando o servidor como chave", async () => {
    const { query, calls } = chain({ error: null });
    from.mockReturnValue(query);

    await saveLogChannel(guildId, channelId);

    expect(calls[0]).toEqual([
      "upsert",
      [{ guild_id: guildId, log_channel_id: channelId }, { onConflict: "guild_id" }],
    ]);
  });

  it("rejeita IDs inválidos antes de gravar", async () => {
    await expect(saveLogChannel(guildId, "canal-qualquer")).rejects.toThrow();
    expect(from).not.toHaveBeenCalled();
  });
});
