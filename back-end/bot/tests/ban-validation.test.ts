
import { describe, expect, it } from "vitest";

import { banRequestSchema } from
  "../src/validation/ban.schema.js";

import { parseDuration } from
  "../src/validation/duration.js";

const validUserId = "123456789012345678";

describe("Validação de banimentos", () => {
  it("aceita um banimento permanente", () => {
    const result = banRequestSchema.safeParse({
      targetUserId: validUserId,
      reason: "Violação das regras",
      type: "permanent",
      durationSeconds: null,
    });

    expect(result.success).toBe(true);
  });

  it("aceita um banimento temporário", () => {
    const result = banRequestSchema.safeParse({
      targetUserId: validUserId,
      reason: "Spam recorrente",
      type: "temporary",
      durationSeconds: 604800,
    });

    expect(result.success).toBe(true);
  });

  it("rejeita ID inválido", () => {
    const result = banRequestSchema.safeParse({
      targetUserId: "123",
      reason: "Spam recorrente",
      type: "permanent",
      durationSeconds: null,
    });

    expect(result.success).toBe(false);
  });

  it("rejeita motivo vazio", () => {
    const result = banRequestSchema.safeParse({
      targetUserId: validUserId,
      reason: "   ",
      type: "permanent",
      durationSeconds: null,
    });

    expect(result.success).toBe(false);
  });

  it("rejeita ban temporário sem duração", () => {
    const result = banRequestSchema.safeParse({
      targetUserId: validUserId,
      reason: "Spam recorrente",
      type: "temporary",
      durationSeconds: null,
    });

    expect(result.success).toBe(false);
  });

  it("rejeita duração em ban permanente", () => {
    const result = banRequestSchema.safeParse({
      targetUserId: validUserId,
      reason: "Spam recorrente",
      type: "permanent",
      durationSeconds: 3600,
    });

    expect(result.success).toBe(false);
  });

  it("rejeita campos adicionais", () => {
    const result = banRequestSchema.safeParse({
      targetUserId: validUserId,
      reason: "Spam recorrente",
      type: "permanent",
      durationSeconds: null,
      moderatorId: validUserId,
    });

    expect(result.success).toBe(false);
  });

  it("interpreta durações corretamente", () => {
    expect(parseDuration("30m")).toBe(1800);
    expect(parseDuration("12h")).toBe(43200);
    expect(parseDuration("7d")).toBe(604800);
    expect(parseDuration("2w")).toBe(1209600);
  });

  it("rejeita duração malformada", () => {
    expect(parseDuration("7x")).toBeNull();
    expect(parseDuration("-1d")).toBeNull();
    expect(parseDuration("0h")).toBeNull();
    expect(parseDuration("1.5d")).toBeNull();
  });

  it("rejeita duração acima do limite", () => {
    const result = banRequestSchema.safeParse({
      targetUserId: validUserId,
      reason: "Violação recorrente",
      type: "temporary",
      durationSeconds: 400 * 86400,
    });

    expect(result.success).toBe(false);
  });
});
