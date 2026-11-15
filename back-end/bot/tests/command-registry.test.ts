
import { describe, expect, it } from "vitest";
import { getCommand, getAllCommands, } from "../src/handlers/command.registry.js";

describe("Command Registry", () => {

  it("deve encontrar o comando ping", () => {
    const command = getCommand("ping");

    expect(command).toBeDefined();
    expect(command?.data.name).toBe("ping");
  });

  it("deve retornar undefined para comandos inexistentes", () => {
    const command = getCommand("comando-inexistente");

    expect(command).toBeUndefined();
  });

  it("deve listar os comandos registrados", () => {
    const commands = getAllCommands();

    expect(commands.length).toBeGreaterThan(0);

    expect(
      commands.some((command) => command.data.name === "ping")
    ).toBe(true);
  });

});
