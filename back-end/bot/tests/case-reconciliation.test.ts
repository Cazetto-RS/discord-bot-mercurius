import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findStale: vi.fn(),
  finishCase: vi.fn(),
  audit: vi.fn(),
}));

vi.mock("../src/modules/moderation/moderation.repository.js", () => ({
  findStalePendingCases: mocks.findStale,
  finishModerationCase: mocks.finishCase,
}));
vi.mock("../src/services/audit.service.js", () => ({ appendAuditEvent: mocks.audit }));
vi.mock("../src/utils/logger.js", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { reconcileStaleCases } from "../src/modules/moderation/case-reconciliation.js";

const GUILD_ID = "100000000000000001";
const TARGET_ID = "100000000000000004";
const CASE_ID = "107f705b-9f24-47d4-a59b-52dbdd770b99";

const stale = (action: string, expiresAt: string | null = null) => ({
  id: CASE_ID, guildId: GUILD_ID, targetUserId: TARGET_ID, action, expiresAt,
});

function makeClient(options: { banned?: boolean; member?: object | null; banError?: unknown; hasGuild?: boolean } = {}) {
  const guild = {
    bans: {
      fetch: vi.fn(async () => {
        if (options.banError) throw options.banError;
        if (options.banned === false) throw Object.assign(new Error("Unknown Ban"), { code: 10026 });
        return {};
      }),
    },
    members: {
      fetch: vi.fn(async () => {
        if (options.member === null) throw Object.assign(new Error("Unknown Member"), { code: 10007 });
        return options.member;
      }),
    },
  };

  return { client: { guilds: { cache: new Map(options.hasGuild === false ? [] : [[GUILD_ID, guild]]) } } as never };
}

beforeEach(() => {
  mocks.findStale.mockReset().mockResolvedValue([]);
  mocks.finishCase.mockReset().mockResolvedValue(undefined);
  mocks.audit.mockReset().mockResolvedValue("audit-id");
});

describe("Reconciliação de casos pendentes", () => {
  it("não faz nada sem casos pendentes", async () => {
    expect(await reconcileStaleCases(makeClient().client)).toBe(0);
    expect(mocks.finishCase).not.toHaveBeenCalled();
  });

  it("fecha como success quando o ban está aplicado no Discord", async () => {
    mocks.findStale.mockResolvedValue([stale("ban")]);

    await reconcileStaleCases(makeClient({ banned: true }).client);

    expect(mocks.finishCase).toHaveBeenCalledWith({
      guildId: GUILD_ID, caseId: CASE_ID, result: "success", errorCode: null,
    });
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: "case_reconciled", actorId: "system", source: "system", result: "success" }),
    );
  });

  it("fecha como failed quando o ban nunca foi aplicado", async () => {
    mocks.findStale.mockResolvedValue([stale("ban")]);

    await reconcileStaleCases(makeClient({ banned: false }).client);

    expect(mocks.finishCase).toHaveBeenCalledWith(
      expect.objectContaining({ result: "failed", errorCode: "ORPHANED_NOT_APPLIED" }),
    );
  });

  it("unban pendente: sucesso quando o usuário não está mais banido", async () => {
    mocks.findStale.mockResolvedValue([stale("unban")]);

    await reconcileStaleCases(makeClient({ banned: false }).client);

    expect(mocks.finishCase).toHaveBeenCalledWith(expect.objectContaining({ result: "success" }));
  });

  it("timeout ativo vira success; sem timeout vira failed", async () => {
    mocks.findStale.mockResolvedValue([stale("timeout", new Date(Date.now() + 3_600_000).toISOString())]);
    await reconcileStaleCases(makeClient({ member: { isCommunicationDisabled: () => true } }).client);
    expect(mocks.finishCase).toHaveBeenLastCalledWith(expect.objectContaining({ result: "success" }));

    await reconcileStaleCases(makeClient({ member: { isCommunicationDisabled: () => false } }).client);
    expect(mocks.finishCase).toHaveBeenLastCalledWith(
      expect.objectContaining({ result: "failed", errorCode: "ORPHANED_NOT_APPLIED" }),
    );
  });

  it("timeout que já deveria ter expirado não é verificável", async () => {
    mocks.findStale.mockResolvedValue([stale("timeout", new Date(Date.now() - 60_000).toISOString())]);

    await reconcileStaleCases(makeClient({ member: { isCommunicationDisabled: () => false } }).client);

    expect(mocks.finishCase).toHaveBeenCalledWith(
      expect.objectContaining({ result: "failed", errorCode: "ORPHANED_UNVERIFIED" }),
    );
  });

  it("kick e warn não são verificáveis e ficam marcados para conferência", async () => {
    for (const action of ["kick", "warn"]) {
      mocks.finishCase.mockClear();
      mocks.findStale.mockResolvedValue([stale(action)]);

      await reconcileStaleCases(makeClient().client);

      expect(mocks.finishCase).toHaveBeenCalledWith(
        expect.objectContaining({ result: "failed", errorCode: "ORPHANED_UNVERIFIED" }),
      );
    }
  });

  it("não mexe no caso quando o servidor não está disponível", async () => {
    mocks.findStale.mockResolvedValue([stale("ban")]);

    await reconcileStaleCases(makeClient({ hasGuild: false }).client);

    expect(mocks.finishCase).not.toHaveBeenCalled();
  });

  it("não decide nada quando a verificação falha por erro inesperado", async () => {
    mocks.findStale.mockResolvedValue([stale("ban")]);

    await reconcileStaleCases(makeClient({ banError: new Error("Missing Access") }).client);

    expect(mocks.finishCase).not.toHaveBeenCalled();
  });
});
