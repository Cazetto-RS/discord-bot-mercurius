import { ChannelType } from "discord.js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getLogChannelId: vi.fn(), error: vi.fn() }));

vi.mock("../src/modules/moderation/moderation-settings.repository.js", () => ({
  getLogChannelId: mocks.getLogChannelId,
}));
vi.mock("../src/utils/logger.js", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: mocks.error },
}));

import { sendModerationLog } from "../src/modules/moderation/moderation-log.js";

const CASE_ID = "107f705b-9f24-47d4-a59b-52dbdd770b99";
const entry = {
  action: "ban", caseId: CASE_ID, targetId: "100000000000000004", actorId: "100000000000000003",
  reason: "Spam", durationSeconds: 3600,
};

function makeGuild(channel: unknown) {
  return { id: "100000000000000001", channels: { fetch: vi.fn().mockResolvedValue(channel) } };
}

beforeEach(() => {
  mocks.getLogChannelId.mockReset().mockResolvedValue("100000000000000009");
  mocks.error.mockReset();
});

describe("Log de moderação", () => {
  it("não faz nada quando não há canal configurado", async () => {
    mocks.getLogChannelId.mockResolvedValue(null);
    const guild = makeGuild(null);

    await sendModerationLog(guild as never, entry);

    expect(guild.channels.fetch).not.toHaveBeenCalled();
  });

  it("publica um embed sem permitir menções", async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    const guild = makeGuild({ type: ChannelType.GuildText, send });

    await sendModerationLog(guild as never, entry);

    const payload = send.mock.calls[0]?.[0];
    expect(payload.allowedMentions).toEqual({ parse: [] });
    const embed = payload.embeds[0].toJSON();
    expect(embed.title).toContain("Banimento");
    expect(embed.title).toContain(CASE_ID.slice(0, 8));
    expect(embed.fields.map((field: { name: string }) => field.name)).toEqual(
      expect.arrayContaining(["Alvo", "Responsável", "Duração", "Motivo"]),
    );
  });

  it("mostra 'Sistema' para ações automáticas", async () => {
    const send = vi.fn().mockResolvedValue(undefined);

    await sendModerationLog(
      makeGuild({ type: ChannelType.GuildText, send }) as never,
      { action: "ban_expired", caseId: CASE_ID, targetId: "100000000000000004", actorId: "system" },
    );

    const embed = send.mock.calls[0]?.[0].embeds[0].toJSON();
    expect(embed.fields.find((field: { name: string }) => field.name === "Responsável").value).toBe("Sistema");
  });

  it("ignora canais que não são de texto", async () => {
    const send = vi.fn();

    await sendModerationLog(makeGuild({ type: ChannelType.GuildVoice, send }) as never, entry);

    expect(send).not.toHaveBeenCalled();
  });

  it("nunca lança, mesmo se o envio ou a consulta falharem", async () => {
    const send = vi.fn().mockRejectedValue(new Error("Missing Permissions"));
    await expect(
      sendModerationLog(makeGuild({ type: ChannelType.GuildText, send }) as never, entry),
    ).resolves.toBeUndefined();

    mocks.getLogChannelId.mockRejectedValue(new Error("supabase fora"));
    await expect(sendModerationLog(makeGuild(null) as never, entry)).resolves.toBeUndefined();
    expect(mocks.error).toHaveBeenCalledTimes(2);
  });
});
