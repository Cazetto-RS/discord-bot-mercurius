# Alterações — etapa 2 da moderação

NENHUMA migration nova: o banco já aceita as ações unban, untimeout e warn.

## Como aplicar
1. Copie o conteúdo desta pasta para a raiz do repositório (mantendo os caminhos), sobrescrevendo.
2. Na raiz: pnpm typecheck && pnpm test
3. pnpm deploy:commands   (novos: /unban /untimeout /warn /historico /configurar-warn /configurar-logs)
4. No Discord, o dono do servidor executa /configurar-warn e /configurar-logs.
   /unban usa a política do /ban, /untimeout a do /timeout, /historico a do /warn.
5. DISCORD_GUILD_ID no .env agora é OPCIONAL: vazio = comandos globais.
