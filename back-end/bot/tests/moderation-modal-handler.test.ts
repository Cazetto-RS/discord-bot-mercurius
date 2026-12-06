import { PermissionFlagsBits } from "discord.js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  createCase: vi.fn(),
  finishCase: vi.fn(),
  audit: vi.fn(),
  log: vi.fn(),
}));

vi.mock("../src/authorization/discord-authorization.service.js", () => ({
  authorizeDiscordCommand: mocks.authorize,
}));
vi.mock("../src/modules/moderation/moderation.repository.js", () => ({
  createModerationCase: mocks.createCase,
  finishModerationCase: mocks.finishCase,
}));
vi.mock("../src/services/audit.service.js", () => ({ appendAuditEvent: mocks.audit }));
vi.mock("../src/modules/moderation/moderation-log.js", () => ({
  sendModerationLog: mocks.log,
}));
vi.mock("../src/utils/logger.js", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { buildModalId, type ModerationAction } from "../src/modules/moderation/moderation-actions.js";
import { handleModerationModal } from "../src/modules/moderation/moderation-modal-handler.js";

const GUILD_ID = "100000000000000001";
const OWNER_ID = "100000000000000002";
const MOD_ID = "100000000000000003";
const TARGET_ID = "100000000000000004";
const CHANNEL_ID = "100000000000000005";
const CASE_ID = "107f705b-9f24-47d4-a59b-52dbdd770b99";

function makeMember(id: string) {
  return {
    id,
    displayName: `membro-${id}`,
    user: { username: `user-${id}`, displayAvatarURL: () => "https://cdn.discordapp.com/avatar.png" },
    roles: { highest: { comparePositionTo: vi.fn().mockReturnValue(1) } },
    bannable: true,
    kickable: true,
    moderatable: true,
    kick: vi.fn().mockResolvedValue(undefined),
    timeout: vi.fn().mockResolvedValue(undefined),
  };
}

interface SetupOptions {
  action?: ModerationAction;
  durationSeconds?: number | null;
  reason?: string;
  confirmation?: string;
  userId?: string;
  requesterInId?: string;
  targetInServer?: boolean;
}

function setup(options: SetupOptions = {}) {
  const action = options.action ?? "ban";
  const userId = options.userId ?? MOD_ID;

  const target = makeMember(TARGET_ID);
  const moderator = makeMember(userId);
  const bot = { permissions: { has: vi.fn().mockReturnValue(true) } };

  const guild = {
    id: GUILD_ID,
    ownerId: OWNER_ID,
    members: {
      fetch: vi.fn(async (id: string) => {
        if (id !== TARGET_ID) return moderator;
        if (options.targetInServer === false) {
          throw Object.assign(new Error("Unknown Member"), { code: 10007 });
        }
        return target;
      }),
      fetchMe: vi.fn(async () => bot),
      ban: vi.fn().mockResolvedValue(undefined),
    },
  };

  const values: Record<string, string> = {
    reason: options.reason ?? "Spam recorrente",
    confirmation: options.confirmation ?? (action === "kick" ? "EXPULSAR" : "BANIR"),
  };

  const interaction = {
    customId: buildModalId(action, options.requesterInId ?? userId, TARGET_ID, options.durationSeconds ?? null),
    user: { id: userId, username: "moderador" },
    channelId: CHANNEL_ID,
    id: "100000000000000006",
    guild,
    client: {
      users: {
        fetch: vi.fn().mockResolvedValue({
          id: TARGET_ID,
          username: "ex-membro",
          globalName: "Ex Membro",
          displayAvatarURL: () => "https://cdn.discordapp.com/avatar.png",
        }),
      },
    },
    inCachedGuild: () => true,
    fields: { getTextInputValue: (name: string) => values[name] ?? "" },
    deferReply: vi.fn().mockResolvedValue(undefined),
    editReply: vi.fn().mockResolvedValue(undefined),
    reply: vi.fn().mockResolvedValue(undefined),
  };

  return { interaction, guild, target, moderator, bot };
}

function run(interaction: ReturnType<typeof setup>["interaction"]) {
  return handleModerationModal(interaction as never);
}

function lastReply(interaction: ReturnType<typeof setup>["interaction"]): string {
  return String(interaction.editReply.mock.calls.at(-1)?.[0]);
}

function auditTypes(): string[] {
  return mocks.audit.mock.calls.map(([event]) => event.eventType);
}

beforeEach(() => {
  mocks.authorize.mockReset().mockResolvedValue({ allowed: true, reason: "ALLOWED" });
  mocks.createCase.mockReset().mockResolvedValue(CASE_ID);
  mocks.finishCase.mockReset().mockResolvedValue(undefined);
  mocks.audit.mockReset().mockResolvedValue("audit-id");
  mocks.log.mockReset().mockResolvedValue(undefined);
});

describe("Moderação: validações antes da punição", () => {
  it("ignora formulário de outro usuário sem consultar nada", async () => {
    const { interaction, guild } = setup({ requesterInId: "100000000000000099" });

    await run(interaction);

    expect(interaction.reply).toHaveBeenCalled();
    expect(interaction.deferReply).not.toHaveBeenCalled();
    expect(mocks.authorize).not.toHaveBeenCalled();
    expect(guild.members.ban).not.toHaveBeenCalled();
  });

  it("nega quando a autorização falha e usa o nome do comando", async () => {
    mocks.authorize.mockResolvedValue({ allowed: false, reason: "ROLE_NOT_ALLOWED" });
    const { interaction, guild } = setup({ action: "kick" });

    await run(interaction);

    expect(mocks.authorize).toHaveBeenCalledWith(expect.objectContaining({ commandName: "kick" }));
    expect(lastReply(interaction)).toContain("ROLE_NOT_ALLOWED");
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "kick_denied",
        result: "denied",
        actorId: MOD_ID,
        metadata: { reason: "ROLE_NOT_ALLOWED" },
      }),
    );
    expect(mocks.createCase).not.toHaveBeenCalled();
    expect(guild.members.ban).not.toHaveBeenCalled();
  });

  it("cancela quando a palavra de confirmação está errada", async () => {
    const { interaction, guild } = setup({ confirmation: "ban" });

    await run(interaction);

    expect(lastReply(interaction)).toContain("confirmação incorreta");
    expect(mocks.createCase).not.toHaveBeenCalled();
    expect(guild.members.ban).not.toHaveBeenCalled();
  });

  it("rejeita duração de timeout acima de 28 dias vinda do customId", async () => {
    const { interaction, target } = setup({ action: "timeout", durationSeconds: 29 * 86400 });

    await run(interaction);

    expect(lastReply(interaction)).toContain("Dados inválidos");
    expect(mocks.createCase).not.toHaveBeenCalled();
    expect(target.timeout).not.toHaveBeenCalled();
  });

  it("nega moderador com cargo igual ou inferior ao do alvo", async () => {
    const { interaction, guild, moderator } = setup();
    moderator.roles.highest.comparePositionTo.mockReturnValue(0);

    await run(interaction);

    expect(lastReply(interaction)).toContain("igual ou superior");
    expect(mocks.createCase).not.toHaveBeenCalled();
    expect(guild.members.ban).not.toHaveBeenCalled();
  });

  it("permite ao dono do servidor ignorar a hierarquia de cargos", async () => {
    const { interaction, guild, moderator } = setup({ userId: OWNER_ID });
    moderator.roles.highest.comparePositionTo.mockReturnValue(0);

    await run(interaction);

    expect(guild.members.ban).toHaveBeenCalledTimes(1);
  });

  it("nega quando o bot não tem permissão", async () => {
    const { interaction, guild, bot } = setup();
    bot.permissions.has.mockReturnValue(false);

    await run(interaction);

    expect(lastReply(interaction)).toContain("não tem permissão");
    expect(mocks.createCase).not.toHaveBeenCalled();
    expect(guild.members.ban).not.toHaveBeenCalled();
  });

  it("nega quando a hierarquia do bot não permite (alvo não banível)", async () => {
    const { interaction, guild, target } = setup();
    target.bannable = false;

    await run(interaction);

    expect(mocks.createCase).not.toHaveBeenCalled();
    expect(guild.members.ban).not.toHaveBeenCalled();
  });

  it("nega quando não consegue buscar os membros", async () => {
    const { interaction, guild } = setup();
    guild.members.fetch.mockRejectedValue(new Error("Unknown Member"));

    await run(interaction);

    expect(lastReply(interaction)).toContain("Nenhuma punição aplicada");
    expect(guild.members.ban).not.toHaveBeenCalled();
  });
});

describe("Moderação: ban", () => {
  it("aplica ban permanente e registra caso e auditoria", async () => {
    const { interaction, guild } = setup();

    await run(interaction);

    expect(mocks.createCase).toHaveBeenCalledWith(
      expect.objectContaining({
        guildId: GUILD_ID,
        action: "ban",
        punishmentType: "permanent",
        durationSeconds: null,
        expiresAt: null,
      }),
    );
    expect(guild.members.ban).toHaveBeenCalledWith(TARGET_ID, {
      reason: expect.stringContaining(CASE_ID),
      deleteMessageSeconds: 0,
    });
    expect(mocks.finishCase).toHaveBeenCalledWith({ guildId: GUILD_ID, caseId: CASE_ID, result: "success" });
    expect(auditTypes()).toEqual(["ban_requested", "ban_succeeded"]);
    expect(lastReply(interaction)).toContain("Banimento permanente");
    expect(lastReply(interaction)).toContain(CASE_ID);
  });

  it("aplica ban temporário com duração e data de expiração", async () => {
    const { interaction, guild } = setup({ durationSeconds: 7 * 86400 });

    await run(interaction);

    expect(mocks.createCase).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "ban",
        punishmentType: "temporary",
        durationSeconds: 604800,
        expiresAt: expect.any(String),
      }),
    );
    expect(guild.members.ban).toHaveBeenCalledTimes(1);
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: "ban_requested", metadata: { durationSeconds: 604800 } }),
    );
    expect(lastReply(interaction)).toContain("7d");
  });

  it("limita o motivo enviado ao Discord a 512 caracteres", async () => {
    const { interaction, guild } = setup({ reason: "a".repeat(512) });

    await run(interaction);

    const sent = guild.members.ban.mock.calls[0]?.[1] as { reason: string };
    expect(sent.reason.length).toBeLessThanOrEqual(512);
  });

  it("não bane quando a auditoria inicial falha e encerra o caso como failed", async () => {
    mocks.audit.mockRejectedValueOnce(new Error("supabase fora"));
    const { interaction, guild } = setup();

    await run(interaction);

    expect(guild.members.ban).not.toHaveBeenCalled();
    expect(mocks.finishCase).toHaveBeenCalledWith({
      guildId: GUILD_ID, caseId: CASE_ID, result: "failed", errorCode: "AUDIT_FAILED",
    });
    expect(lastReply(interaction)).toContain("Nenhuma punição foi aplicada");
  });

  it("não cria caso órfão quando o próprio registro do caso falha", async () => {
    mocks.createCase.mockRejectedValueOnce(new Error("supabase fora"));
    const { interaction, guild } = setup();

    await run(interaction);

    expect(guild.members.ban).not.toHaveBeenCalled();
    expect(mocks.finishCase).not.toHaveBeenCalled();
  });

  it("marca o caso como failed quando o Discord recusa o ban", async () => {
    const { interaction, guild } = setup();
    guild.members.ban.mockRejectedValue(new Error("Missing Permissions"));

    await run(interaction);

    expect(mocks.finishCase).toHaveBeenCalledWith({
      guildId: GUILD_ID, caseId: CASE_ID, result: "failed", errorCode: "DISCORD_BAN_FAILED",
    });
    expect(auditTypes()).toEqual(["ban_requested", "ban_failed"]);
    expect(lastReply(interaction)).toContain("não confirmou");
    expect(lastReply(interaction)).toContain(CASE_ID);
  });

  it("avisa para não repetir quando o ban foi aplicado mas a auditoria final falhou", async () => {
    mocks.audit.mockResolvedValueOnce("ok").mockRejectedValueOnce(new Error("supabase fora"));
    const { interaction, guild } = setup();

    await run(interaction);

    expect(guild.members.ban).toHaveBeenCalledTimes(1);
    expect(lastReply(interaction)).toContain("NÃO repita");
  });
});

describe("Moderação: alvo fora do servidor e logs", () => {
  it("bane quem já saiu do servidor, sem checar hierarquia", async () => {
    const { interaction, guild } = setup({ targetInServer: false });

    await run(interaction);

    expect(guild.members.ban).toHaveBeenCalledWith(TARGET_ID, expect.objectContaining({ deleteMessageSeconds: 0 }));
    expect(mocks.createCase).toHaveBeenCalledWith(
      expect.objectContaining({ targetUsername: "ex-membro", targetDisplayName: "Ex Membro" }),
    );
  });

  it("recusa o ban quando o usuário não existe no Discord", async () => {
    const { interaction, guild } = setup({ targetInServer: false });
    interaction.client.users.fetch.mockRejectedValue(new Error("Unknown User"));

    await run(interaction);

    expect(lastReply(interaction)).toContain("não encontrado");
    expect(guild.members.ban).not.toHaveBeenCalled();
    expect(mocks.createCase).not.toHaveBeenCalled();
  });

  it("recusa kick e timeout quando o alvo não está no servidor", async () => {
    for (const action of ["kick", "timeout"] as const) {
      const { interaction } = setup({ action, durationSeconds: action === "timeout" ? 600 : null, targetInServer: false });

      await run(interaction);

      expect(lastReply(interaction)).toContain("não está mais no servidor");
    }
    expect(mocks.createCase).not.toHaveBeenCalled();
  });

  it("publica no canal de logs só depois do sucesso", async () => {
    const { interaction } = setup({ durationSeconds: 3600 });

    await run(interaction);

    expect(mocks.log).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: "ban", caseId: CASE_ID, targetId: TARGET_ID, actorId: MOD_ID, durationSeconds: 3600 }),
    );
  });

  it("não publica log quando o Discord recusa a ação", async () => {
    const { interaction, guild } = setup();
    guild.members.ban.mockRejectedValue(new Error("Missing Permissions"));

    await run(interaction);

    expect(mocks.log).not.toHaveBeenCalled();
  });
});

describe("Moderação: kick", () => {
  it("expulsa o membro sem duração", async () => {
    const { interaction, target } = setup({ action: "kick" });

    await run(interaction);

    expect(target.kick).toHaveBeenCalledWith(expect.stringContaining(CASE_ID));
    expect(mocks.createCase).toHaveBeenCalledWith(
      expect.objectContaining({ action: "kick", punishmentType: null, durationSeconds: null, expiresAt: null }),
    );
    expect(auditTypes()).toEqual(["kick_requested", "kick_succeeded"]);
  });

  it("não expulsa quando o membro não é expulsável", async () => {
    const { interaction, target } = setup({ action: "kick" });
    target.kickable = false;

    await run(interaction);

    expect(target.kick).not.toHaveBeenCalled();
    expect(mocks.createCase).not.toHaveBeenCalled();
  });

  it("registra falha com o código do kick", async () => {
    const { interaction, target } = setup({ action: "kick" });
    target.kick.mockRejectedValue(new Error("Missing Permissions"));

    await run(interaction);

    expect(mocks.finishCase).toHaveBeenCalledWith(
      expect.objectContaining({ result: "failed", errorCode: "DISCORD_KICK_FAILED" }),
    );
  });
});

describe("Moderação: timeout", () => {
  it("aplica timeout em milissegundos e exige a permissão ModerateMembers", async () => {
    const { interaction, target, bot } = setup({ action: "timeout", durationSeconds: 3600 });

    await run(interaction);

    expect(bot.permissions.has).toHaveBeenCalledWith(PermissionFlagsBits.ModerateMembers);
    expect(target.timeout).toHaveBeenCalledWith(3_600_000, expect.stringContaining(CASE_ID));
    expect(mocks.createCase).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "timeout", punishmentType: "temporary", durationSeconds: 3600, expiresAt: expect.any(String),
      }),
    );
    expect(lastReply(interaction)).toContain("timeout por 1h");
  });

  it("não exige palavra de confirmação", async () => {
    const { interaction, target } = setup({ action: "timeout", durationSeconds: 600, confirmation: "" });

    await run(interaction);

    expect(target.timeout).toHaveBeenCalledTimes(1);
  });

  it("não aplica timeout quando o membro não é moderável", async () => {
    const { interaction, target } = setup({ action: "timeout", durationSeconds: 600 });
    target.moderatable = false;

    await run(interaction);

    expect(target.timeout).not.toHaveBeenCalled();
    expect(mocks.createCase).not.toHaveBeenCalled();
  });
});
