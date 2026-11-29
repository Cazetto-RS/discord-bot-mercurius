import { describe, expect, it } from "vitest";

import {
  MAX_TIMEOUT_SECONDS,
  kickRequestSchema,
  timeoutRequestSchema,
} from "../src/validation/moderation.schema.js";
import { formatDuration } from "../src/validation/duration.js";
import {
  MODAL_ID_PREFIX,
  buildAuditReason,
  buildModalId,
  parseModalId,
} from "../src/modules/moderation/moderation-actions.js";

const userId = "123456789012345678";
const modId = "223456789012345678";

describe("Validação de kick e timeout", () => {
  it("aceita kick válido e rejeita campos extras", () => {
    expect(kickRequestSchema.safeParse({ targetUserId: userId, reason: "Spam" }).success).toBe(true);
    expect(
      kickRequestSchema.safeParse({ targetUserId: userId, reason: "Spam", durationSeconds: 60 }).success,
    ).toBe(false);
  });

  it("aceita timeout entre 1 minuto e 28 dias", () => {
    for (const durationSeconds of [60, 3600, MAX_TIMEOUT_SECONDS]) {
      expect(
        timeoutRequestSchema.safeParse({ targetUserId: userId, reason: "Flood", durationSeconds }).success,
      ).toBe(true);
    }
  });

  it("rejeita timeout sem duração, curto demais ou acima de 28 dias", () => {
    for (const durationSeconds of [null, 59, MAX_TIMEOUT_SECONDS + 1, 1.5]) {
      expect(
        timeoutRequestSchema.safeParse({ targetUserId: userId, reason: "Flood", durationSeconds }).success,
      ).toBe(false);
    }
  });
});

describe("formatDuration", () => {
  it("formata dias, horas e minutos", () => {
    expect(formatDuration(60)).toBe("1min");
    expect(formatDuration(3600)).toBe("1h");
    expect(formatDuration(90000)).toBe("1d 1h");
    expect(formatDuration(604800)).toBe("7d");
  });
});

describe("customId dos modais de moderação", () => {
  it("faz o round-trip com e sem duração", () => {
    expect(parseModalId(buildModalId("ban", modId, userId, null))).toEqual({
      action: "ban", requesterId: modId, targetId: userId, durationSeconds: null,
    });
    expect(parseModalId(buildModalId("timeout", modId, userId, 3600))).toEqual({
      action: "timeout", requesterId: modId, targetId: userId, durationSeconds: 3600,
    });
  });

  it("começa com o prefixo usado pelo roteador de interações", () => {
    expect(buildModalId("kick", modId, userId, null).startsWith(MODAL_ID_PREFIX)).toBe(true);
  });

  it("cabe no limite de 100 caracteres do Discord", () => {
    expect(buildModalId("timeout", modId, userId, MAX_TIMEOUT_SECONDS).length).toBeLessThanOrEqual(100);
  });

  it("rejeita formatos inválidos", () => {
    for (const id of [
      "ban:v1:1:2",
      "mod:v2:ban:1:2:0",
      "mod:v1:mute:1:2:0",
      "mod:v1:ban:1:2:abc",
      "mod:v1:ban:1:2:-5",
      "mod:v1:ban:1:2:0:extra",
      "mod:v1:ban::2:0",
    ]) {
      expect(parseModalId(id)).toBeNull();
    }
  });
});

describe("buildAuditReason", () => {
  it("nunca passa de 512 caracteres, mesmo com motivo no limite", () => {
    const reason = buildAuditReason("107f705b-9f24-47d4-a59b-52dbdd770b99", "a".repeat(512));

    expect(reason.length).toBe(512);
    expect(reason.startsWith("Mercurius caso 107f705b")).toBe(true);
  });
});
