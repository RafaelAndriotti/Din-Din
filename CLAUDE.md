# CLAUDE.md — Controle Financeiro (Din-Din)

Contexto técnico do projeto compartilhado entre ferramentas de IA (veja também `AGENTS.md` e `.agents/`).

## O que é

Controle financeiro pessoal com API REST em arquitetura **MVC** (Node.js >= 22 + Express 5 + PostgreSQL 16) e SPA React 19 + Vite 8 com interface estilo **planilha moderna**.

## Stack e Layout Real

- **Raiz:** monorepo simples (`"type": "module"`). `package.json` concentra dependências do backend e scripts unificados.
- **`backend/server.js`:** carrega `dotenv/config`, sobe `src/app.js` em `HOST:PORT` (`127.0.0.1:3000` por padrão) e encerra conexões graciosamente em `SIGINT`/`SIGTERM`.
- **`backend/src/` (MVC):**
  - `models/` — `usuarioModel.js`, `despesaModel.js` (inclui `dividirEmParcelas` em centavos inteiros) e `categoriaModel.js`. Único ponto de acesso ao `pool` do `pg`.
  - `controllers/` — `authController.js`, `despesasController.js`, `categoriasController.js` (orquestração HTTP pura sobre `req.validacao` e `req.usuarioId`).
  - `routes/` — `/auth` público com rate-limit estrito; `/despesas` e `/categorias` protegidos por `autenticar`.
  - `validators/` — Schemas Zod 4 (`authValidator.js`, `despesasValidator.js`, `categoriasValidator.js`, `idSchema.js`, `paginacaoSchema.js`).
  - `middleware/` — `autenticar.js`, `validate.js`, `limites.js`, `erros.js`.
  - `auth/` — `senha.js` (`scrypt` + `timingSafeEqual`) e `token.js` (JWT `HS256`, 1h).
  - `db/` — `db.js` (`pg` Pool com role sem superusuário), `init.sql` (idempotente com `CHECK` constraints alinhadas ao Zod) e `migracao-001-dono-dos-dados.sql`.
- **`backend/tests/`:** Vitest + Supertest cobrindo Models, Controllers, Validators, Rotas e Segurança.
- **`frontend/`:** React 19 + Vite 8 (porta `5173`, proxy para `127.0.0.1:3000`), CSS puro com tokens, `Manrope Variable`, `lucide-react` e `oxlint`.
- **Equipe de Agentes:** `.agents/agents/` + `.agents/skills/` (nativo Antigravity) e `.claude/agents/` sincronizados (`orquestrador`, `revisor-de-codigo`, `qa`, `cacador-de-bugs`, `backend`, `frontend`, `designer`, `ui-ux`, `dba-seguranca`).

## Convenções Essenciais

- Código, tabelas/colunas e mensagens em português (`snake_case` no Postgres, `camelCase` no JSON da API).
- Toda query filtra por `usuario_id = req.usuarioId` (vindo do token JWT, nunca do body). Acesso a registro alheio retorna `404`.
- Trabalho organizado em **branches temáticas por conteúdo** a partir de `main` (`feat/...`, `refactor/...`, `fix/...`), pois pushes na `main` disparam deploy automático no Render (`render.yaml`).
- Antes de concluir qualquer entrega: `npm test`, `npm --prefix frontend run lint` e `npm --prefix frontend run build`.

## Estado Atual (2026-12-09)

- **Concluído:**
  - Autenticação JWT + `scrypt`, isolamento por dono (`usuario_id`), rate-limit, `helmet` com CSP alinhada ao Vite, `.env` validado no boot e `express.json({ limit: '16kb' })`.
  - Lançamentos mensais (`?mes=AAAA-MM`) com entradas, saídas e compras parceladas (`compra_id`, divisão exata de centavos e bloqueio de parcelas de `R$ 0,00`).
  - Refatoração completa do backend para **MVC** com camada `backend/src/models/` e cobertura unitária/integração expandida.
  - Equipe completa de 9 agentes configurada em `.agents/` e `.claude/agents/`.
  - Redesign do frontend para **planilha financeira moderna** ("Folha de Razão Moderna").
