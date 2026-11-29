CREATE TABLE public.guilds (
    id TEXT PRIMARY KEY,

    name TEXT NOT NULL,

    icon_url TEXT,

    is_active BOOLEAN NOT NULL DEFAULT TRUE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT guilds_id_not_empty
        CHECK (LENGTH(TRIM(id)) > 0),

    CONSTRAINT guilds_name_not_empty
        CHECK (LENGTH(TRIM(name)) > 0)
);

ALTER TABLE public.guilds
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.guilds
FROM anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLE public.guilds TO service_role;


-- MERCURIUS - MIGRATION 002
-- Configuração reutilizável de comandos e moderação

BEGIN;

-- Atualiza automaticamente a data de modificação.
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

-- Regras de autorização para comandos.
CREATE TABLE public.guild_command_policies (
    guild_id TEXT NOT NULL
        REFERENCES public.guilds(id),

    command_name TEXT NOT NULL,

    enabled BOOLEAN NOT NULL DEFAULT FALSE,

    role_mode TEXT NOT NULL DEFAULT 'specific',

    allowed_role_ids TEXT[] NOT NULL DEFAULT '{}',

    minimum_role_id TEXT,

    channel_mode TEXT NOT NULL DEFAULT 'allowlist',

    allowed_channel_ids TEXT[] NOT NULL DEFAULT '{}',

    blocked_channel_ids TEXT[] NOT NULL DEFAULT '{}',

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    PRIMARY KEY (guild_id, command_name),

    CONSTRAINT valid_role_mode
        CHECK (role_mode IN ('specific', 'minimum')),

    CONSTRAINT valid_channel_mode
        CHECK (channel_mode IN ('all', 'allowlist')),

    CONSTRAINT valid_command_name
        CHECK (command_name ~ '^[a-z0-9_-]{1,32}$'),

    CONSTRAINT valid_enabled_roles
        CHECK (
            NOT enabled
            OR (
                role_mode = 'specific'
                AND cardinality(allowed_role_ids) > 0
            )
            OR (
                role_mode = 'minimum'
                AND minimum_role_id IS NOT NULL
                AND LENGTH(TRIM(minimum_role_id)) > 0
            )
        ),

    CONSTRAINT valid_enabled_channels
        CHECK (
            NOT enabled
            OR channel_mode = 'all'
            OR cardinality(allowed_channel_ids) > 0
        )
);

-- Configurações gerais da moderação.
CREATE TABLE public.guild_moderation_settings (
    guild_id TEXT PRIMARY KEY
        REFERENCES public.guilds(id),

    log_channel_id TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Atualização automática de timestamps.
CREATE TRIGGER trg_command_policies_updated_at
BEFORE UPDATE ON public.guild_command_policies
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_moderation_settings_updated_at
BEFORE UPDATE ON public.guild_moderation_settings
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

-- Segurança: Row Level Security.
ALTER TABLE public.guild_command_policies
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.guild_moderation_settings
ENABLE ROW LEVEL SECURITY;

-- Bloqueia acesso direto dos papéis comuns.
REVOKE ALL ON TABLE public.guild_command_policies
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON TABLE public.guild_moderation_settings
FROM PUBLIC, anon, authenticated;

-- Acesso exclusivo do backend administrativo.
GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLE public.guild_command_policies
TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLE public.guild_moderation_settings
TO service_role;

COMMIT;
