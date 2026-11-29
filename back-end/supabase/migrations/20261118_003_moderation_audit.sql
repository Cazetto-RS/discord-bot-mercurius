-- MERCURIUS - MIGRATION 003
-- Execute apenas se as tabelas ainda nao existirem.
-- Este arquivo espelha a migration apresentada na etapa anterior.
BEGIN;
CREATE TABLE public.moderation_cases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    guild_id TEXT NOT NULL REFERENCES public.guilds(id),
    target_user_id TEXT NOT NULL,
    target_username TEXT,
    target_display_name TEXT,
    target_avatar_url TEXT,
    moderator_id TEXT NOT NULL,
    moderator_username TEXT,
    action TEXT NOT NULL,
    punishment_type TEXT,
    reason TEXT NOT NULL,
    duration_seconds BIGINT,
    expires_at TIMESTAMPTZ,
    source TEXT NOT NULL DEFAULT 'discord',
    source_channel_id TEXT,
    interaction_id TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    error_code TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    executed_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT moderation_action_check CHECK (action IN ('ban','unban','kick','timeout','untimeout','warn')),
    CONSTRAINT moderation_type_check CHECK (punishment_type IS NULL OR punishment_type IN ('permanent','temporary')),
    CONSTRAINT moderation_duration_check CHECK (
      (punishment_type IS DISTINCT FROM 'temporary' AND duration_seconds IS NULL AND expires_at IS NULL)
      OR (punishment_type = 'temporary' AND duration_seconds > 0 AND expires_at IS NOT NULL)
    ),
    CONSTRAINT moderation_ban_type_check CHECK (action <> 'ban' OR punishment_type IN ('permanent','temporary')),
    CONSTRAINT moderation_status_check CHECK (status IN ('pending','success','failed')),
    CONSTRAINT moderation_reason_check CHECK (LENGTH(TRIM(reason)) BETWEEN 3 AND 512),
    CONSTRAINT moderation_ids_check CHECK (target_user_id ~ '^[0-9]{17,20}$' AND moderator_id ~ '^[0-9]{17,20}$'),
    CONSTRAINT moderation_execution_check CHECK (
      (status = 'pending' AND executed_at IS NULL)
      OR (status = 'success' AND executed_at IS NOT NULL)
      OR status = 'failed'
    )
);
CREATE UNIQUE INDEX idx_moderation_interaction ON public.moderation_cases (guild_id,interaction_id) WHERE interaction_id IS NOT NULL;
CREATE INDEX idx_moderation_target ON public.moderation_cases (guild_id,target_user_id,created_at DESC);
CREATE INDEX idx_moderation_guild ON public.moderation_cases (guild_id,created_at DESC);
CREATE INDEX idx_moderation_expiration ON public.moderation_cases(expires_at) WHERE status='success' AND punishment_type='temporary';

CREATE TABLE public.audit_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    guild_id TEXT NOT NULL REFERENCES public.guilds(id),
    module TEXT NOT NULL,
    event_type TEXT NOT NULL,
    actor_id TEXT NOT NULL,
    target_user_id TEXT,
    moderation_case_id UUID REFERENCES public.moderation_cases(id),
    source TEXT NOT NULL,
    result TEXT NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT audit_result_check CHECK (result IN ('pending','success','failed','denied')),
    CONSTRAINT audit_source_check CHECK (source IN ('discord','dashboard','system')),
    CONSTRAINT audit_module_check CHECK (LENGTH(TRIM(module))>0 AND LENGTH(TRIM(event_type))>0),
    CONSTRAINT audit_actor_check CHECK (LENGTH(TRIM(actor_id))>0)
);
CREATE INDEX idx_audit_guild_date ON public.audit_events (guild_id,created_at DESC);
CREATE INDEX idx_audit_actor ON public.audit_events (guild_id,actor_id,created_at DESC);
CREATE INDEX idx_audit_case ON public.audit_events(moderation_case_id) WHERE moderation_case_id IS NOT NULL;
CREATE TRIGGER trg_moderation_updated_at BEFORE UPDATE ON public.moderation_cases FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
ALTER TABLE public.moderation_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.moderation_cases FROM PUBLIC,anon,authenticated;
REVOKE ALL ON TABLE public.audit_events FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE public.moderation_cases TO service_role;
GRANT SELECT,INSERT ON TABLE public.audit_events TO service_role;
COMMIT;
