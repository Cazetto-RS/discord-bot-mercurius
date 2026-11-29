import {supabase} from "../database/supabase.js";
import {logger} from "../utils/logger.js";

async function testeDatabase(): Promise<void> {
    logger.info("Iniciando teste de conexão com o Supabase...");

    const {data, error} = await supabase
        .from("guilds")
        .select("id, name")
        .limit(1);

    if (error) {
        logger.error(
            "Falha ao consultar a tabela guilds",
            error
        );

        process.exitCode = 1;
        return;
    }

    logger.info("Consulta ao supabase realizada com sucesso!");
    logger.info(`Registros encontrados: ${data.length}`);
}

try {
    await testeDatabase();
} catch (error) {
    logger.error("Erro inesperado no teste do SupaBase", error);
    process.exitCode = 1;
}