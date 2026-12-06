import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  find: vi.fn(),
  markRevoked: vi.fn(),
  recordFailure: vi.fn(),
  audit: vi.fn(),
  log: vi.fn(),
}));

vi.mock("../src/modules/moderation/moderation.repository.js", () => ({
  MAX_REVOKE_ATTEMPTS: 20,
  findExpiredTemporaryBans: mocks.find,
  markCaseRevoked: mocks.markRevoked,
  recordRevokeFailure: mocks.recordFailure,
}));
vi.mock("../src/services/audit.service.js", () => ({ appendAuditEvent: mocks.audit }));
vi.mock("../src/modules/moderation/moderation-log.js", () => ({ sendModerationLog: mocks.log }));
vi.mock("../src/utils/logger.js", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { processExpiredBans } from "../src/modules/moderation/expiration-scheduler.js";

const GUILD_ID = "100000000000000001";
const TARGET_ID = "100000000000000004";
const CASE_ID = "107f705b-9f24-47d4-a59b-52dbdd770b99";

const expired = (revokeAttempts = 0) => ({
  id: CASE_ID, guildId: GUILD_ID, targetUserId: TARGET_ID, revokeAttempts,
});

function makeClient(unban = vi.fn().mockResolvedValue(undefined), hasGuild = true) {
  const guilds = new Map(hasGuild ? [[GUILD_ID, { members: { unban } }]] : []);
  return { client: { guilds: { cache: guilds } } as never, unban };
}

beforeEach(() => {
  mocks.find.mockReset().mockResolvedValue([]);
  mocks.markRevoked.mockReset().mockResolvedValue(undefined);
  mocks.recordFailure.mockReset().mockResolvedValue(undefined);
  mocks.audit.mockReset().mockResolvedValue("audit-id");
  mocks.log.mockReset().mockResolvedValue(undefined);
});

describe("Remoção automática de banimentos temporários", () => {
  it("não faz nada quando não há banimentos vencidos", async () => {
    const { client, unban } = makeClient();

    expect(await processExpiredBans(client)).toBe(0);
    expect(unban).not.toHaveBeenCalled();
  });

  it("remove o banimento, marca o caso e audita como sistema", async () => {
    mocks.find.mockResolvedValue([expired()]);
    const { client, unban } = makeClient();

    expect(await processExpiredBans(client)).toBe(1);

    expect(unban).toHaveBeenCalledWith(TARGET_ID, expect.stringContaining(CASE_ID));
    expect(mocks.markRevoked).toHaveBeenCalledWith({ guildId: GUILD_ID, caseId: CASE_ID });
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "ban_expired", actorId: "system", source: "system", result: "success",
        moderationCaseId: CASE_ID,
      }),
    );
  });

  it("publica o banimento expirado no canal de logs", async () => {
    mocks.find.mockResolvedValue([expired()]);
    const { client } = makeClient();

    await processExpiredBans(client);

    expect(mocks.log).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: "ban_expired", caseId: CASE_ID, actorId: "system" }),
    );
  });

  it("considera sucesso quando o usuário já tinha sido desbanido (10026)", async () => {
    mocks.find.mockResolvedValue([expired()]);
    const { client } = makeClient(
      vi.fn().mockRejectedValue(Object.assign(new Error("Unknown Ban"), { code: 10026 })),
    );

    await processExpiredBans(client);

    expect(mocks.markRevoked).toHaveBeenCalledTimes(1);
    expect(mocks.recordFailure).not.toHaveBeenCalled();
  });

  it("registra a falha e tenta de novo depois quando o Discord recusa", async () => {
    mocks.find.mockResolvedValue([expired(2)]);
    const { client } = makeClient(vi.fn().mockRejectedValue(new Error("Missing Permissions")));

    await processExpiredBans(client);

    expect(mocks.markRevoked).not.toHaveBeenCalled();
    expect(mocks.recordFailure).toHaveBeenCalledWith({
      guildId: GUILD_ID, caseId: CASE_ID, attempts: 3, errorCode: "DISCORD_UNBAN_FAILED",
    });
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("audita a falha apenas na última tentativa", async () => {
    mocks.find.mockResolvedValue([expired(19)]);
    const { client } = makeClient(vi.fn().mockRejectedValue(new Error("Missing Permissions")));

    await processExpiredBans(client);

    expect(mocks.audit).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: "ban_expire_failed", result: "failed", actorId: "system" }),
    );
  });

  it("registra GUILD_UNAVAILABLE quando o servidor não está no cache", async () => {
    mocks.find.mockResolvedValue([expired()]);
    const { client, unban } = makeClient(undefined, false);

    await processExpiredBans(client);

    expect(unban).not.toHaveBeenCalled();
    expect(mocks.recordFailure).toHaveBeenCalledWith(
      expect.objectContaining({ errorCode: "GUILD_UNAVAILABLE", attempts: 1 }),
    );
  });

  it("não interrompe os demais casos quando um falha", async () => {
    const second = { ...expired(), id: "207f705b-9f24-47d4-a59b-52dbdd770b99" };
    mocks.find.mockResolvedValue([expired(), second]);
    const unban = vi.fn()
      .mockRejectedValueOnce(new Error("Missing Permissions"))
      .mockResolvedValueOnce(undefined);
    const { client } = makeClient(unban);

    expect(await processExpiredBans(client)).toBe(2);
    expect(mocks.markRevoked).toHaveBeenCalledWith({ guildId: GUILD_ID, caseId: second.id });
  });
});
