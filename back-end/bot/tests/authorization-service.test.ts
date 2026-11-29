
import { describe, expect, it } from "vitest";

import { evaluateCommandPolicy } from
  "../src/authorization/authorization-service.js";

import type { CommandPolicy } from
  "../src/authorization/command-policy.js";

const policy: CommandPolicy = {
  guild_id: "guild-1",
  command_name: "ban",
  enabled: true,

  role_mode: "specific",
  allowed_role_ids: ["staff-role"],
  minimum_role_id: null,

  channel_mode: "allowlist",
  allowed_channel_ids: ["staff-channel"],
  blocked_channel_ids: ["general-channel"],
};

const authorizedContext = {
  channelId: "staff-channel",
  memberRoleIds: ["staff-role"],
  meetsMinimumRole: false,
};

describe("Command Authorization", () => {
  it("nega comandos sem política", () => {
    const result = evaluateCommandPolicy(
      null,
      authorizedContext
    );

    expect(result.allowed).toBe(false);
    expect(result.reason).toBe("POLICY_NOT_FOUND");
  });

  it("nega comandos desativados", () => {
    const result = evaluateCommandPolicy(
      { ...policy, enabled: false },
      authorizedContext
    );

    expect(result.reason).toBe("COMMAND_DISABLED");
  });

  it("nega usuários sem cargo autorizado", () => {
    const result = evaluateCommandPolicy(
      policy,
      {
        ...authorizedContext,
        memberRoleIds: ["member-role"],
      }
    );

    expect(result.reason).toBe("ROLE_NOT_ALLOWED");
  });

  it("nega canais fora da lista", () => {
    const result = evaluateCommandPolicy(
      policy,
      {
        ...authorizedContext,
        channelId: "another-channel",
      }
    );

    expect(result.reason).toBe("CHANNEL_NOT_ALLOWED");
  });

  it("nega canais explicitamente bloqueados", () => {
    const result = evaluateCommandPolicy(
      {
        ...policy,
        channel_mode: "all",
      },
      {
        ...authorizedContext,
        channelId: "general-channel",
      }
    );

    expect(result.reason).toBe("CHANNEL_BLOCKED");
  });

  it("autoriza quando todas as condições são atendidas", () => {
    const result = evaluateCommandPolicy(
      policy,
      authorizedContext
    );

    expect(result).toEqual({
      allowed: true,
      reason: "ALLOWED",
    });
  });

  it("autoriza por cargo mínimo quando validado", () => {
    const result = evaluateCommandPolicy(
      {
        ...policy,
        role_mode: "minimum",
        minimum_role_id: "supervisor-role",
      },
      {
        ...authorizedContext,
        memberRoleIds: [],
        meetsMinimumRole: true,
      }
    );

    expect(result.allowed).toBe(true);
  });

  it("nega cargo abaixo do mínimo", () => {
    const result = evaluateCommandPolicy(
      {
        ...policy,
        role_mode: "minimum",
        minimum_role_id: "supervisor-role",
      },
      {
        ...authorizedContext,
        meetsMinimumRole: false,
      }
    );

    expect(result.reason).toBe("ROLE_NOT_ALLOWED");
  });
});

describe("Políticas inválidas (nega por padrão)", () => {
  it("nega cargo específico com lista vazia", () => {
    const result = evaluateCommandPolicy(
      { ...policy, allowed_role_ids: [] },
      authorizedContext,
    );
    expect(result).toEqual({ allowed: false, reason: "INVALID_POLICY" });
  });

  it("nega canal allowlist com lista vazia", () => {
    const result = evaluateCommandPolicy(
      { ...policy, allowed_channel_ids: [] },
      authorizedContext,
    );
    expect(result).toEqual({ allowed: false, reason: "INVALID_POLICY" });
  });

  it("nega cargo mínimo sem ID configurado", () => {
    const result = evaluateCommandPolicy(
      { ...policy, role_mode: "minimum", minimum_role_id: null },
      { ...authorizedContext, meetsMinimumRole: true },
    );
    expect(result).toEqual({ allowed: false, reason: "INVALID_POLICY" });
  });
});
