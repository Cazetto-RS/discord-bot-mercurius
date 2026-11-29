import { createClient } from "@supabase/supabase-js";
import {env} from "../config/env.js";

// Cliente adm do Supabase, utilizado exclusivamente pelo backen do Mercurius. Nunca importar este arquivo no frontend

export const supabase = createClient(
    env.SUPABASE_URL,
    env.SUPABASE_SECRET_KEY,
    {
        auth: {
            autoRefreshToken: false,
            persistSession: false,
            detectSessionInUrl: false,
        },
    }
);