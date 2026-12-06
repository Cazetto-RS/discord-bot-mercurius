import { describe, expect, it, vi } from "vitest";

// O registry importa os comandos, que chegam ao cliente Supabase; sem este mock
// o teste exigiria um .env real só para importar o módulo.
vi.mock("../src/database/supabase.js", () => ({ supabase: {} }));

import { getCommand, getAllCommands } from "../src/handlers/command.registry.js";

describe("Command Registry", () => {
  it("deve encontrar o comando ping", () => {
    const command = getCommand("ping");

    expect(command).toBeDefined();
    expect(command?.data.name).toBe("ping");
  });

  it("deve retornar undefined para comandos inexistentes", () => {
    expect(getCommand("comando-inexistente")).toBeUndefined();
  });

  it("deve listar os comandos registrados", () => {
    const commands = getAllCommands();

    expect(commands.length).toBeGreaterThan(0);
    expect(commands.some((command) => command.data.name === "ping")).toBe(true);
  });

  it("deve registrar os comandos de moderação e suas configurações", () => {
    const names = getAllCommands().map((command) => command.data.name);

    expect(names).toEqual(
      expect.arrayContaining([
        "ban",
        "kick",
        "timeout",
        "configurar-ban",
        "configurar-kick",
        "configurar-timeout",
        "configurar-warn",
        "configurar-logs",
        "unban",
        "untimeout",
        "warn",
        "historico",
      ]),
    );
  });

  it("não deve ter nomes duplicados", () => {
    const names = getAllCommands().map((command) => command.data.name);

    expect(new Set(names).size).toBe(names.length);
  });
});
