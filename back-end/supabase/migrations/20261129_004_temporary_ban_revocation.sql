-- MERCURIUS - MIGRATION 004
-- Controle da remoção automática de banimentos temporários.
-- Execute uma única vez. Kick e timeout não precisam de mudanças: as constraints
-- da migration 003 já aceitam action 'kick' e 'timeout' (temporary exige duração).
BEGIN;

ALTER TABLE public.moderation_cases
    ADD COLUMN revoked_at TIMESTAMPTZ,
    ADD COLUMN revoke_attempts INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN revoke_error_code TEXT;

-- Substitui o índice anterior: agora só interessam os bans ainda não removidos.
DROP INDEX IF EXISTS public.idx_moderation_expiration;

CREATE INDEX idx_moderation_pending_unban ON public.moderation_cases (expires_at)
    WHERE action = 'ban' AND punishment_type = 'temporary'
      AND status = 'success' AND revoked_at IS NULL;

COMMIT;
