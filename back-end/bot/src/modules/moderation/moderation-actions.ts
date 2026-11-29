import { PermissionFlagsBits, type GuildMember } from "discord.js";

export type ModerationAction = "ban" | "kick" | "timeout";

export interface ModerationActionConfig {
  // Usado nas mensagens ao moderador.
  label: string;
  modalTitle: string;
  // Palavra que o moderador precisa digitar; null = sem confirmação extra.
  confirmationWord: string | null;
  botPermission: bigint;
  canPunish(target: GuildMember): boolean;
}

export const MODERATION_ACTIONS: Record<ModerationAction, ModerationActionConfig> = {
  ban: {
    label: "banimento",
    modalTitle: "Confirmar banimento",
    confirmationWord: "BANIR",
    botPermission: PermissionFlagsBits.BanMembers,
    canPunish: (target) => target.bannable,
  },
  kick: {
    label: "expulsão",
    modalTitle: "Confirmar expulsão",
    confirmationWord: "EXPULSAR",
    botPermission: PermissionFlagsBits.KickMembers,
    canPunish: (target) => target.kickable,
  },
  timeout: {
    label: "timeout",
    modalTitle: "Confirmar timeout",
    confirmationWord: null,
    botPermission: PermissionFlagsBits.ModerateMembers,
    canPunish: (target) => target.moderatable,
  },
};

/** Prefixo de todos os modais de moderação. */
export const MODAL_ID_PREFIX = "mod:v1:";

export interface ParsedModalId {
  action: ModerationAction;
  requesterId: string;
  targetId: string;
  // null = sem duração (ban permanente ou kick).
  durationSeconds: number | null;
}

// Formato: mod:v1:<ação>:<moderador>:<alvo>:<segundos, 0 = sem duração>
export function buildModalId(
  action: ModerationAction,
  requesterId: string,
  targetId: string,
  durationSeconds: number | null,
): string {
  return `${MODAL_ID_PREFIX}${action}:${requesterId}:${targetId}:${durationSeconds ?? 0}`;
}

export function parseModalId(customId: string): ParsedModalId | null {
  const [prefix, version, action, requesterId, targetId, duration, ...rest] =
    customId.split(":");

  if (prefix !== "mod" || version !== "v1" || rest.length > 0) return null;
  if (action !== "ban" && action !== "kick" && action !== "timeout") return null;
  if (!requesterId || !targetId || !duration || !/^\d+$/.test(duration)) return null;

  const seconds = Number(duration);

  return {
    action,
    requesterId,
    targetId,
    durationSeconds: seconds === 0 ? null : seconds,
  };
}

// O Discord limita o motivo do audit log a 512 caracteres.
export function buildAuditReason(caseId: string, reason: string): string {
  return `Mercurius caso ${caseId} | ${reason}`.slice(0, 512);
}
