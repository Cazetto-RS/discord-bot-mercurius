import { beforeEach, describe, expect, it, vi } from "vitest";

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("../src/database/supabase.js", () => ({ supabase: { from } }));

import { appendAuditEvent } from "../src/services/audit.service.js";
import { createModerationCase, finishModerationCase } from "../src/modules/moderation/moderation.repository.js";

const guildId = "123456789012345678";
const target = "987654321098765432";
const caseId = "107f705b-9f24-47d4-a59b-52dbdd770b99";

function insertMock(returnedId = caseId) {
  const single = vi.fn().mockResolvedValue({ data: { id: returnedId }, error: null });
  const select = vi.fn().mockReturnValue({ single });
  const insert = vi.fn().mockReturnValue({ select });
  from.mockReturnValue({ insert });
  return { insert, select };
}

beforeEach(() => { from.mockReset(); });

describe("Persistência de moderação e auditoria", () => {
  it("insere caso pending e retorna o ID", async () => {
    const { insert } = insertMock();
    const id = await createModerationCase({
      guildId, targetUserId: target, targetUsername: "exemplo", targetDisplayName: "Exemplo",
      targetAvatarUrl: null, moderatorId: guildId, moderatorUsername: "mod",
      action: "ban", punishmentType: "permanent", reason: "Spam recorrente",
      durationSeconds: null, expiresAt: null, source: "discord",
      sourceChannelId: guildId, interactionId: target,
    });
    expect(id).toBe(caseId);
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({
      guild_id: guildId, target_user_id: target, status: "pending", punishment_type: "permanent",
    }));
  });

  it("rejeita punição temporária sem expiração", async () => {
    await expect(createModerationCase({
      guildId, targetUserId: target, targetUsername: null, targetDisplayName: null,
      targetAvatarUrl: null, moderatorId: guildId, moderatorUsername: null,
      action: "ban", punishmentType: "temporary", reason: "Spam recorrente",
      durationSeconds: 3600, expiresAt: null, source: "discord",
      sourceChannelId: null, interactionId: null,
    })).rejects.toThrow();
    expect(from).not.toHaveBeenCalled();
  });

  it("finaliza somente caso pending do servidor informado", async () => {
    const filters: Array<[string, string]> = [];
    const query = {
      eq: vi.fn((col: string, value: string) => { filters.push([col, value]); return query; }),
      select: vi.fn(() => query),
      maybeSingle: vi.fn().mockResolvedValue({ data: { id: caseId }, error: null }),
    };
    const update = vi.fn().mockReturnValue(query);
    from.mockReturnValue({ update });
    await finishModerationCase({ guildId, caseId, result: "success" });
    expect(filters).toEqual([["guild_id", guildId], ["id", caseId], ["status", "pending"]]);
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ status: "success", error_code: null }));
  });

  it("falha quando caso não pertence ao servidor ou já foi concluído", async () => {
    const query = {
      eq: vi.fn(() => query), select: vi.fn(() => query),
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
    };
    from.mockReturnValue({ update: vi.fn().mockReturnValue(query) });
    await expect(finishModerationCase({ guildId, caseId, result: "failed" })).rejects.toThrow();
  });

  it("registra evento genérico de auditoria com guildId", async () => {
    const { insert } = insertMock();
    await appendAuditEvent({
      guildId, module: "moderation", eventType: "ban_requested", actorId: guildId,
      targetUserId: target, moderationCaseId: caseId, source: "discord",
      result: "pending", metadata: { type: "permanent" },
    });
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({
      guild_id: guildId, moderation_case_id: caseId, event_type: "ban_requested",
    }));
  });
});
