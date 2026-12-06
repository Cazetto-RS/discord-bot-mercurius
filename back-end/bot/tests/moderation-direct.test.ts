import { PermissionFlagsBits } from "discord.js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  createCase: vi.fn(),
  finishCase: vi.fn(),
  markRevoked: vi.fn(),
  audit: vi.fn(),
  log: vi.fn(),
}));

vi.mock("../src/authorization/discord-authorization.service.js", () => ({
  authorizeDiscordCommand: mocks.authorize,
}));
vi.mock("../src/modules/moderation/moderation.repository.js", () => ({
  createModerationCase: mocks.createCase,
  finishModerationCase: mocks.finishCase,
  markActiveBansRevoked: mocks.markRevoked,
}));
vi.mock("../src/services/audit.service.js", () => ({ appendAuditEvent: mocks.audit }));
vi.mock("../src/modules/moderation/moderation-log.js", () => ({ sendModerationLog: mocks.log }));
vi.mock("../src/utils/logger.js", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import type { DirectAction } from "../src/modules/moderation/moderation-actions.js";
import { runDirectCommand } from "../src/modules/moderation/moderation-direct.js";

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
    moderatable: true,
    isCommunicationDisabled: vi.fn().mockReturnValue(true),
    timeout: vi.fn().mockResolvedValue(undefined),
    send: vi.fn().mockResolvedValue(undefined),
  };
}

function setup(options: { reason?: string; targetId?: string; targetInServer?: boolean } = {}) {
  const targetId = options.targetId ?? TARGET_ID;
  const target = makeMember(targetId);
  const moderator = makeMember(MOD_ID);
  const bot = { permissions: { has: vi.fn().mockReturnValue(true) } };

  const guild = {
    id: GUILD_ID,
    name: "Servidor de Teste",
    ownerId: OWNER_ID,
    members: {
      fetch: vi.fn(async (id: string) => {
        if (id !== targetId) return moderator;
        if (options.targetInServer === false) {
          throw Object.assign(new Error("Unknown Member"), { code: 10007 });
        }
        return target;
      }),
      fetchMe: vi.fn(async () => bot),
      unban: vi.fn().mockResolvedValue(undefined),
    },
    bans: { fetch: vi.fn().mockResolvedValue({}) },
  };

  const interaction = {
    user: { id: MOD_ID, username: "moderador" },
    channelId: CHANNEL_ID,
    id: "100000000000000006",
    guild,
    client: {
      users: {
        fetch: vi.fn().mockResolvedValue({
          id: targetId, username: "alvo", globalName: "Alvo", displayAvatarURL: () => "https://cdn.discordapp.com/a.png",
        }),
      },
    },
    inCachedGuild: () => true,
    options: {
      getUser: vi.fn().mockReturnValue({ id: targetId }),
      getString: vi.fn().mockReturnValue(options.reason ?? "Motivo de teste"),
    },
    deferReply: vi.fn().mockResolvedValue(undefined),
    editReply: vi.fn().mockResolvedValue(undefined),
    reply: vi.fn().mockResolvedValue(undefined),
  };

  return { interaction, guild, target, moderator, bot };
}

const run = (action: DirectAction, interaction: ReturnType<typeof setup>["interaction"]) =>
  runDirectCommand(interaction as never, action);

const lastReply = (interaction: ReturnType<typeof setup>["interaction"]) =>
  String(interaction.editReply.mock.calls.at(-1)?.[0]);

beforeEach(() => {
  mocks.authorize.mockReset().mockResolvedValue({ allowed: true, reason: "ALLOWED" });
  mocks.createCase.mockReset().mockResolvedValue(CASE_ID);
  mocks.finishCase.mockReset().mockResolvedValue(undefined);
  mocks.markRevoked.mockReset().mockResolvedValue(undefined);
  mocks.audit.mockReset().mockResolvedValue("audit-id");
  mocks.log.mockReset().mockResolvedValue(undefined);
});

describe("Autorização dos comandos diretos", () => {
  it("usa a política do comando relacionado: /unban -> ban, /untimeout -> timeout, /warn -> warn", async () => {
    for (const [action, policy] of [["unban", "ban"], ["untimeout", "timeout"], ["warn", "warn"]] as const) {
      mocks.authorize.mockClear();
      const { interaction } = setup();

      await run(action, interaction);

      expect(mocks.authorize).toHaveBeenCalledWith(expect.objectContaining({ commandName: policy }));
    }
  });

  it("nega, audita a tentativa e não consulta mais nada", async () => {
    mocks.authorize.mockResolvedValue({ allowed: false, reason: "CHANNEL_NOT_ALLOWED" });
    const { interaction, guild } = setup();

    await run("warn", interaction);

    expect(interaction.reply).toHaveBeenCalled();
    expect(interaction.deferReply).not.toHaveBeenCalled();
    expect(guild.members.fetchMe).not.toHaveBeenCalled();
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: "warn_denied", result: "denied", targetUserId: TARGET_ID }),
    );
  });

  it("rejeita motivo curto demais", async () => {
    const { interaction } = setup({ reason: "ab" });

    await run("warn", interaction);

    expect(lastReply(interaction)).toContain("Motivo inválido");
    expect(mocks.createCase).not.toHaveBeenCalled();
  });

  it("não permite agir sobre si mesmo nem sobre o dono", async () => {
    for (const targetId of [MOD_ID, OWNER_ID]) {
      const { interaction } = setup({ targetId });

      await run("warn", interaction);

      expect(lastReply(interaction)).toContain("não pode ser alvo");
    }
    expect(mocks.createCase).not.toHaveBeenCalled();
  });
});

describe("/unban", () => {
  it("desbana, registra o caso e cancela a expiração automática", async () => {
    const { interaction, guild } = setup({ targetInServer: false });

    await run("unban", interaction);

    expect(guild.members.unban).toHaveBeenCalledWith(TARGET_ID, expect.stringContaining(CASE_ID));
    expect(mocks.createCase).toHaveBeenCalledWith(
      expect.objectContaining({ action: "unban", punishmentType: null, durationSeconds: null, expiresAt: null }),
    );
    expect(mocks.markRevoked).toHaveBeenCalledWith({ guildId: GUILD_ID, targetUserId: TARGET_ID });
    expect(mocks.log).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "unban" }));
    expect(lastReply(interaction)).toContain("foi desbanido");
  });

  it("avisa quando o usuário não está banido (10026)", async () => {
    const { interaction, guild } = setup();
    guild.bans.fetch.mockRejectedValue(Object.assign(new Error("Unknown Ban"), { code: 10026 }));

    await run("unban", interaction);

    expect(lastReply(interaction)).toContain("não está banido");
    expect(mocks.createCase).not.toHaveBeenCalled();
  });

  it("não afirma 'não banido' quando a consulta falha por outro motivo", async () => {
    const { interaction, guild } = setup();
    guild.bans.fetch.mockRejectedValue(new Error("Missing Access"));

    await run("unban", interaction);

    expect(lastReply(interaction)).toContain("Não foi possível consultar");
  });

  it("exige a permissão Banir Membros do bot", async () => {
    const { interaction, bot } = setup();
    bot.permissions.has.mockReturnValue(false);

    await run("unban", interaction);

    expect(bot.permissions.has).toHaveBeenCalledWith(PermissionFlagsBits.BanMembers);
    expect(mocks.createCase).not.toHaveBeenCalled();
  });

  it("conclui o desban mesmo se cancelar a expiração falhar", async () => {
    mocks.markRevoked.mockRejectedValue(new Error("supabase fora"));
    const { interaction } = setup();

    await run("unban", interaction);

    expect(lastReply(interaction)).toContain("foi desbanido");
  });
});

describe("/untimeout", () => {
  it("remove o timeout passando null", async () => {
    const { interaction, target } = setup();

    await run("untimeout", interaction);

    expect(target.timeout).toHaveBeenCalledWith(null, expect.stringContaining(CASE_ID));
    expect(mocks.createCase).toHaveBeenCalledWith(expect.objectContaining({ action: "untimeout" }));
    expect(lastReply(interaction)).toContain("timeout");
  });

  it("avisa quando o membro não está em timeout", async () => {
    const { interaction, target } = setup();
    target.isCommunicationDisabled.mockReturnValue(false);

    await run("untimeout", interaction);

    expect(lastReply(interaction)).toContain("não está em timeout");
    expect(mocks.createCase).not.toHaveBeenCalled();
  });

  it("respeita a hierarquia do moderador", async () => {
    const { interaction, target, moderator } = setup();
    moderator.roles.highest.comparePositionTo.mockReturnValue(0);

    await run("untimeout", interaction);

    expect(lastReply(interaction)).toContain("igual ou superior");
    expect(target.timeout).not.toHaveBeenCalled();
  });

  it("exige que o membro seja moderável pelo bot", async () => {
    const { interaction, target } = setup();
    target.moderatable = false;

    await run("untimeout", interaction);

    expect(target.timeout).not.toHaveBeenCalled();
    expect(mocks.createCase).not.toHaveBeenCalled();
  });
});

describe("/warn", () => {
  it("registra o aviso como caso bem-sucedido e envia DM", async () => {
    const { interaction, target } = setup();

    await run("warn", interaction);

    expect(target.send).toHaveBeenCalledWith(expect.stringContaining("Motivo de teste"));
    expect(mocks.createCase).toHaveBeenCalledWith(
      expect.objectContaining({ action: "warn", punishmentType: null, reason: "Motivo de teste" }),
    );
    expect(mocks.finishCase).toHaveBeenCalledWith({ guildId: GUILD_ID, caseId: CASE_ID, result: "success" });
    expect(lastReply(interaction)).toContain("recebeu um aviso");
  });

  it("registra o aviso mesmo com a DM fechada", async () => {
    const { interaction, target } = setup();
    target.send.mockRejectedValue(new Error("Cannot send messages to this user"));

    await run("warn", interaction);

    expect(mocks.finishCase).toHaveBeenCalledWith(expect.objectContaining({ result: "success" }));
    expect(lastReply(interaction)).toContain("recebeu um aviso");
  });

  it("recusa quando o alvo não está no servidor", async () => {
    const { interaction } = setup({ targetInServer: false });

    await run("warn", interaction);

    expect(lastReply(interaction)).toContain("não está no servidor");
    expect(mocks.createCase).not.toHaveBeenCalled();
  });

  it("não deixa avisar um membro com cargo igual ou superior", async () => {
    const { interaction, moderator } = setup();
    moderator.roles.highest.comparePositionTo.mockReturnValue(-1);

    await run("warn", interaction);

    expect(mocks.createCase).not.toHaveBeenCalled();
  });
});
