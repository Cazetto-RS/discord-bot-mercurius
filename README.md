# Mercurius — Bot de administração para Discord

> **Status:** protótipo em desenvolvimento. O bot conecta ao Discord e ao Supabase em servidor de testes e já executa **ban (permanente ou temporário), unban, kick, timeout, untimeout e warn** com casos, auditoria, histórico e canal de logs. O dashboard **não** está implementado.
>
> **Pacote do bot:** `@mercurius/bot` · **Node.js:** 22 LTS recomendado · **pnpm:** 10 · **Linguagem:** TypeScript

O **Mercurius** é uma plataforma planejada para administração de comunidades Discord. A aplicação atual é um bot em Node.js/discord.js que cadastra servidores no Supabase, permite ao proprietário configurar quem pode usar cada comando de moderação e executa punições com registro de caso e auditoria. A arquitetura prioriza serviços reutilizáveis, rastreabilidade e separação dos dados por servidor (`guild_id`).

## 1. O que está pronto

| Recurso | Situação |
| --- | --- |
| Conexão ao Discord Gateway e eventos de reconexão | Implementado |
| `/ping` | Implementado |
| Registro central de comandos, tratamento de erros e logs | Implementado |
| Sincronização de servidores na inicialização e cadastro/desativação no Supabase | Implementado |
| Políticas por servidor em `guild_command_policies` (cargo mínimo + canal permitido) | Implementado |
| `/configurar-ban`, `/configurar-kick`, `/configurar-timeout`, `/configurar-warn` | Implementado; acesso restrito ao proprietário |
| `/configurar-logs canal` | Implementado; define onde os registros de moderação são publicados |
| `/ban usuario [duracao]` | Implementado; sem duração = permanente, com duração (ex.: `7d`) = temporário. Funciona também para quem já saiu do servidor |
| `/unban usuario motivo` | Implementado; cancela a expiração automática de bans temporários do usuário |
| `/kick usuario` | Implementado |
| `/timeout usuario duracao` | Implementado; de 1 minuto a 28 dias (limite do Discord) |
| `/untimeout usuario motivo` | Implementado |
| `/warn usuario motivo` | Implementado; registra o caso e tenta avisar por DM (DM fechada não impede o aviso) |
| `/historico usuario` | Implementado; últimos 10 casos do usuário no servidor (resposta privada) |
| Remoção automática de bans temporários vencidos | Implementado; verifica a cada minuto e na inicialização do bot |
| Reconciliação de casos `pending` órfãos | Implementado; casos parados há mais de 10 minutos são verificados no Discord e fechados |
| Auditoria de tentativas negadas e de mudanças de política/canal de logs | Implementado (`*_denied`, `policy_updated`, `log_channel_updated`) |
| Casos de moderação (`moderation_cases`) e auditoria (`audit_events`) | Implementado |
| Encerramento limpo (Ctrl+C/SIGTERM) e tratamento de erros globais | Implementado |
| Painel web e os módulos de staff, tempo em voz, tickets, autorole, antispam, social e VIP | **Não implementados** |

### Qual política cada comando usa

Cada comando consulta a política (cargo mínimo + canal) configurada pelo dono. Os comandos reversos e de consulta reaproveitam a do comando relacionado:

| Comando | Política usada |
| --- | --- |
| `/ban`, `/unban` | `/configurar-ban` |
| `/kick` | `/configurar-kick` |
| `/timeout`, `/untimeout` | `/configurar-timeout` |
| `/warn`, `/historico` | `/configurar-warn` |

Os oito módulos do escopo são: gestão de staff, moderação, tempo em voz, tickets, autorole, proteção antispam/antiraid, redes sociais internas e VIP. **Apenas a moderação básica foi iniciada; os demais são metas.**

### Como funciona uma punição

1. O moderador executa `/ban`, `/kick` ou `/timeout`. O bot consulta a política do comando no servidor (cargo mínimo e canal). Sem política ou com erro na consulta, **nega** (*fail closed*).
2. Um modal pede o motivo (e, para ban e kick, a palavra de confirmação `BANIR` / `EXPULSAR`).
3. Ao enviar o modal, a autorização é **revalidada**, bem como a hierarquia de cargos do moderador, a permissão do bot e se o alvo é punível.
4. O caso é gravado como `pending` **antes** da punição, junto com o evento de auditoria `<ação>_requested`.
5. O bot chama o Discord. O sucesso só é anunciado depois da confirmação; o caso passa a `success` ou `failed` e a auditoria é atualizada.
6. Se o caso for um sucesso, o resultado também é publicado no canal de logs (quando configurado). Tentativas negadas viram eventos `<comando>_denied` na auditoria.
7. Para ban temporário, `expires_at` é gravado no caso e o agendador remove o banimento quando vence (evento `ban_expired`, autor `system`). Se o usuário já tiver sido desbanido manualmente, o caso é apenas marcado como removido. Após 20 tentativas falhas o bot desiste e registra `ban_expire_failed`.

O timeout usa o recurso nativo do Discord, que expira sozinho; o bot só registra o caso.

`/unban`, `/untimeout` e `/warn` seguem o mesmo fluxo (política, hierarquia, caso, auditoria), mas sem modal: o motivo é uma opção do comando.

**Casos órfãos:** se o bot cair entre o registro e a ação, o caso fica `pending`. A cada minuto o bot verifica os casos parados há mais de 10 minutos: ban/unban e timeout/untimeout são conferidos no Discord e fechados como `success` ou `failed` (`ORPHANED_NOT_APPLIED`); kick, warn e timeouts já vencidos não são verificáveis e viram `failed` com `ORPHANED_UNVERIFIED` para conferência manual. Cada fechamento gera o evento `case_reconciled`.

## 2. Tecnologias e arquitetura

- **Bot:** Node.js + TypeScript + `discord.js` (Gateway via conexão de saída).
- **Validação:** Zod e tipos TypeScript.
- **Banco:** PostgreSQL no Supabase, acessado somente por código de backend com chave administrativa.
- **Testes:** Vitest.
- **Dashboard planejado:** Next.js/React, com API autenticada e autorização por servidor (a tecnologia da API ainda será consolidada).
- **Monorepo:** pnpm workspaces; pacote atual `@mercurius/bot`.

Fluxo atual: `Discord → comando/handler → serviço/repositório → Supabase`.

**Isolamento:** o `guild_id` deve participar de **todas** as operações que consultem ou alterem dados de um servidor. O papel `service_role` pode contornar RLS; portanto, a autorização no backend é obrigatória e ainda necessita testes de segurança antes da produção.

## 3. Estrutura relevante

```text
discord-bot-bloom/
├── back-end/
│   ├── bot/
│   │   ├── src/
│   │   │   ├── authorization/   # políticas, repositório, writer e decisões
│   │   │   ├── commands/        # ping, ban, kick, timeout e configurar-*
│   │   │   ├── config/          # variáveis de ambiente
│   │   │   ├── database/        # cliente Supabase
│   │   │   ├── events/          # Gateway, ready, guild, interações
│   │   │   ├── handlers/        # command.registry.ts
│   │   │   ├── modules/
│   │   │   │   └── moderation/  # ações, modal, repositório de casos e agendador de expiração
│   │   │   ├── services/        # guild-service.ts, audit.service.ts
│   │   │   ├── types/           # MercuriusCommand
│   │   │   ├── utils/           # logger e erros do Discord
│   │   │   ├── validation/      # ban, kick/timeout, IDs e durações
│   │   │   └── deploy-commands.ts
│   │   └── tests/              # Vitest
│   └── supabase/migrations/     # SQL registrado no repositório
├── front-end/                   # reservado para o dashboard
├── docs/
├── .env.example
├── pnpm-workspace.yaml
└── README.md
```

O nome da pasta e alguns caminhos históricos ainda usam `bloom`; o nome da interface e o **pacote pnpm real** são Mercurius. **Utilize `@mercurius/bot` nos filtros do pnpm**, não `@bloom/bot`.

## 4. Instalação no Windows

### Pré-requisitos

1. Instale Git, **Node.js 22 LTS** e VS Code.
2. Instale `pnpm@10` e confira as versões:

```powershell
node --version
npm install -g pnpm@10
pnpm --version
git --version
```

Se o Windows bloquear `pnpm.exe` por política de segurança, **não desabilite a proteção**. Em um ambiente onde você tenha autorização para alterar a instalação global, a substituição da instalação antiga funcionou anteriormente:

```powershell
npm uninstall -g pnpm
npm install -g pnpm@10
```

Em computadores gerenciados, procure o administrador responsável se o bloqueio persistir.

### Dependências e configuração

Abra o terminal **na raiz do repositório**:

```powershell
pnpm install --frozen-lockfile
Copy-Item .env.example .env
```

No arquivo `.env` da raiz, configure:

```dotenv
DISCORD_TOKEN=token_privado_do_bot
DISCORD_CLIENT_ID=id_da_aplicacao
DISCORD_GUILD_ID=id_do_servidor_de_testes
SUPABASE_URL=https://seu-projeto.supabase.co
SUPABASE_SECRET_KEY=chave_secreta_apenas_do_backend
```

- `DISCORD_TOKEN`: token do aplicativo bot; **nunca publique**.
- `DISCORD_CLIENT_ID`: Application ID no Discord Developer Portal.
- `DISCORD_GUILD_ID` (**opcional**): ID do servidor de testes. Preenchido, os slash commands são registrados só nele (aparecem na hora). Vazio, são registrados **globalmente** em todos os servidores onde o bot estiver (pode levar alguns minutos).
- `SUPABASE_URL`: URL HTTPS do projeto, **não** a connection string PostgreSQL.
- `SUPABASE_SECRET_KEY`: chave administrativa do Supabase, **nunca no frontend**.
- O `.env` real não deve ser enviado em ZIPs, repositórios nem capturas de tela.

### Permissões do bot no servidor

Para as punições funcionarem, o cargo do bot precisa ter as permissões **Banir Membros** (`/ban`), **Expulsar Membros** (`/kick`) e **Gerenciar Membros / Moderate Members** (`/timeout`) e estar **acima**, na hierarquia, dos cargos que vai punir.

### SQL / banco de dados

As migrations ficam em `back-end/supabase/migrations/` e, nesta fase, são aplicadas **manualmente** no SQL Editor do Supabase, **na ordem**, uma única vez cada (não são idempotentes; repetir `CREATE TABLE` ou `ADD COLUMN` falhará):

| Arquivo | Conteúdo |
| --- | --- |
| `database.sql` | Migrations 001 e 002: `guilds`, `guild_command_policies`, `guild_moderation_settings` |
| `20261118_003_moderation_audit.sql` | `moderation_cases` e `audit_events` |
| `20261129_004_temporary_ban_revocation.sql` | Colunas `revoked_at`, `revoke_attempts`, `revoke_error_code` e índice da remoção de bans temporários |

Antes de automatizar migrations pelo CLI do Supabase, é preciso reconciliar o histórico do que já foi executado.

| Tabela | Papel |
| --- | --- |
| `guilds` | Servidores Discord e status de instalação |
| `guild_command_policies` | Cargo mínimo/específico, canais permitidos e bloqueados por comando e por servidor |
| `guild_moderation_settings` | Canal de logs (a publicação automática ainda não existe) |
| `moderation_cases` | Um registro por punição: alvo, moderador, motivo, duração, status e remoção |
| `audit_events` | Eventos de auditoria append-only (apenas `SELECT` e `INSERT` para o `service_role`) |

## 5. Executar e validar

```powershell
# Tipos: deve terminar sem erros
pnpm typecheck

# Testes unitários (não precisam do .env nem alteram o banco)
pnpm test

# Testar a conectividade de leitura do Supabase
pnpm db:test

# Registrar os comandos no servidor de testes
pnpm deploy:commands

# Iniciar o bot localmente
pnpm dev:bot
```

**Importante:** `deploy:commands` registra a **lista completa** de comandos do Registry via `PUT`, no servidor de `DISCORD_GUILD_ID` ou globalmente se ele estiver vazio. Comandos registrados manualmente no mesmo escopo e ausentes do Registry serão substituídos. Ao migrar de teste para produção, apague os comandos do servidor de testes para não ficarem duplicados com os globais.

### Configurar quem pode punir

Com a conta **proprietária do servidor** (não basta ser administrador), execute uma vez cada comando que for usar:

```text
/configurar-ban      cargo:<cargo mínimo> canal:<canal de texto>
/configurar-kick     cargo:<cargo mínimo> canal:<canal de texto>
/configurar-timeout  cargo:<cargo mínimo> canal:<canal de texto>
/configurar-warn     cargo:<cargo mínimo> canal:<canal de texto>
/configurar-logs     canal:<canal de texto dos registros>
```

O `/configurar-logs` confere se o bot consegue ver, enviar mensagens e inserir links no canal antes de salvar.

A resposta é privada e informa o cargo e o canal registrados. Executar de novo atualiza a política (`upsert` por `guild_id` + `command_name`). Contas que não são a dona são recusadas. Conferência no Supabase:

```sql
SELECT guild_id, command_name, enabled, role_mode,
       minimum_role_id, channel_mode, allowed_channel_ids
FROM public.guild_command_policies
WHERE command_name IN ('ban', 'kick', 'timeout', 'warn');
```

### Teste manual das punições

Use **somente** um servidor de testes e contas de teste.

1. `/ping` deve responder `Pong! Mercurius está online.`
2. Em um canal permitido, com um cargo igual ou acima do mínimo: `/timeout usuario:<conta de teste> duracao:2m`, preencha o motivo e confira o timeout aplicado.
3. `/kick usuario:<conta de teste>`: digite `EXPULSAR` e confirme que o membro saiu.
4. `/ban usuario:<conta de teste> duracao:2m`: digite `BANIR`. Em até ~1 minuto após vencer, o bot deve desbanir sozinho. Confira `revoked_at` preenchido em `moderation_cases` e o evento `ban_expired` em `audit_events`.
5. `/warn usuario:<conta de teste> motivo:teste` e depois `/historico usuario:<conta de teste>`: o aviso deve aparecer na lista.
6. Com a conta de teste em timeout, `/untimeout` deve remover; com ela banida, `/unban` deve desbanir e, se o ban era temporário, o caso fica com `revoked_at` preenchido.
7. `/ban` em um ID de quem **já saiu** do servidor deve funcionar.
8. Tente os comandos em outro canal ou sem o cargo: devem ser negados com um código (`CHANNEL_NOT_ALLOWED`, `ROLE_NOT_ALLOWED`...) e gerar um evento `*_denied` em `audit_events`.
9. Com `/configurar-logs` definido, cada punição bem-sucedida deve aparecer como embed no canal.

### Testes de código

```powershell
pnpm --filter @mercurius/bot typecheck
pnpm --filter @mercurius/bot test
pnpm --filter @mercurius/bot build
```

Não use `pnpm --filter @bloom/bot ...`: esse era o nome anterior do pacote. Os testes de moderação usam mocks e **não modificam o banco real**.

## 6. Padrões de desenvolvimento

- Criar serviços e validações reutilizáveis, **sem abstrair comportamentos que só existem uma vez**.
- Manter os comandos Discord como camada de entrada; regras e persistência ficam em serviços/repositórios.
- Não confiar em IDs de moderador/cargos enviados por um futuro frontend; obter a identidade de sessões autenticadas e revalidar permissões atuais.
- Negar operações quando a política não existe, está inválida ou ocorre falha na consulta (*fail closed*).
- Revalidar autorização no momento da confirmação de modais e antes de punir um alvo.
- Não executar punição antes de verificar hierarquia e permissão do bot; não anunciar sucesso antes da confirmação do Discord.
- Registrar operações sensíveis no banco **antes** de executá-las e atualizar o resultado depois.
- Criar testes de segregação entre servidores e de tentativas indevidas de acesso antes do piloto.

## 7. Problemas conhecidos e próximos passos

| Tema | Estado / próximo passo |
| --- | --- |
| Ban, kick e timeout com casos e auditoria | Implementado; **falta teste real** em servidor de testes após cada mudança |
| Remoção de ban temporário | Implementada com tentativas e recuperação após reinício; o evento `ban_expire_failed` é gravado quando o bot desiste, mas ainda não há alerta ativo (ex.: aviso no canal de logs) |
| Casos `pending` órfãos | Implementada a reconciliação; casos de kick/warn ficam `ORPHANED_UNVERIFIED` e exigem conferência manual |
| Punições automáticas por acúmulo de avisos | **Pendente** (ex.: timeout no 3º `/warn`) |
| Remoção/anulação de um aviso | **Pendente** |
| Paginação do `/historico` | **Pendente**: mostra só os 10 mais recentes |
| Bot reiniciando a cada deploy | `ban_expired` e reconciliação dependem do bot ligado; avalie hospedagem 24/7 |
| Dashboard e HTTP API | **Pendentes**; devem reutilizar contratos e serviços |
| Hospedagem 24/7 | **Pendente**; o bot depende do computador local, então bans temporários só expiram com o bot ligado |

Se o `.env` já tiver sido compartilhado fora de ambientes confiáveis (por exemplo, dentro de um ZIP), revogue/rotacione os segredos no Discord Developer Portal e no Supabase.

## 8. Git e distribuição

Antes de cada commit:

```powershell
git status
git diff --check
```

Confira que `.env`, `node_modules/`, `dist/`, tokens e arquivos privados não estão incluídos. A remoção de um segredo de uma versão futura **não apaga** exposições anteriores do histórico Git. O ZIP distribuído deve conter código-fonte, SQL e documentação, não dependências instaladas ou segredos.

## 9. Licença

Licença ainda não definida. Não existe concessão pública de direitos de uso, modificação ou redistribuição.
