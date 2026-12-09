# AGENTS.md — Din-Din (Controle Financeiro)

Guia central da equipe de agentes e convenções de engenharia do repositório.

## Visão Geral do Produto e Stack

- **Produto:** Controle financeiro pessoal com entradas, saídas, parcelamento mensal e experiência visual de **planilha moderna** (rápida, tabular, limpa e sem visual datado de Excel).
- **Backend (`backend/`):** Node.js (>= 22, ESM) + Express 5 + PostgreSQL 16 (`pg` Pool, sem ORM) + Zod 4 + JWT (`HS256`) + `scrypt` + `helmet` + `express-rate-limit`.
- **Frontend (`frontend/`):** React 19 + Vite + CSS puro com tokens (`index.css`, `App.css`) + `@fontsource-variable/manrope` + `lucide-react` + `oxlint`.
- **Testes (`backend/tests/`):** Vitest + Supertest.

## Arquitetura MVC

- **Model (`backend/src/models/`):** Concentra queries SQL parametrizadas (`$1, $2`), projeções de colunas, regras de domínio (`dividirEmParcelas`, vínculo de `compra_id`, isolamento por `usuario_id`) sem acoplamento com `req`/`res`.
- **View (`frontend/src/` + serialização JSON):** SPA React organizada como planilha financeira (resumo de células no topo, linha de lançamento rápido inline, grade tabular ordenável com rodapé de totais e modais acessíveis).
- **Controller (`backend/src/controllers/`):** Orquestradores HTTP enxutos — leem dados validados de `req.validacao` e `req.usuarioId`, acionam os Models e retornam status HTTP semânticos (`200`, `201`, `204`, `400`, `401`, `404`, `409`). Erros inesperados sobem ao `middleware/erros.js` (Express 5).

## Equipe de Agentes do Projeto (`.agents/agents/`)

| Agente | Responsabilidade Principal | Escopo de Escrita |
|---|---|---|
| `orquestrador` | Decompõe demandas, escolhe branches temáticas, aciona especialistas em paralelo e consolida entregas | Coordenação e relatórios |
| `revisor-de-codigo` | Audita aderência ao MVC, contratos API/Front, legibilidade, OWASP e regressões | Somente leitura / relatórios |
| `qa` | Planeja e executa suítes Vitest, Supertest, Oxlint e build de produção; cria testes de borda | `backend/tests/**` e relatórios |
| `cacador-de-bugs` | Investiga falhas lógicas (centavos, datas, concorrência, ciclo React) e operacionais ponta a ponta | Somente leitura / relatórios |
| `backend` | Evolui Models, Controllers, Routes, Validators e Middlewares respeitando MVC e segurança | `backend/**` |
| `frontend` | Implementa componentes React, estado otimista seguro, planilha interativa e integração HTTP | `frontend/**` |
| `designer` | Define tokens visuais, tipografia tabular, contraste WCAG AA e sistema de design em `DESIGN.md` | `DESIGN.md`, `frontend/src/*.css` |
| `ui-ux` | Otimiza ergonomia de planilha, lançamento em poucos segundos, navegação por teclado e responsividade | Relatórios e ajustes de UX |
| `dba-seguranca` | Audita schema PostgreSQL (`init.sql`), índices, privilégios de role, JWT, scrypt, rate-limit e CSP | `backend/src/db/**`, docs de segurança |

## Regras Inegociáveis do Repositório

1. **Isolamento por dono (Anti-IDOR):** Toda consulta ou mutação de `despesas` e `categorias` filtra obrigatoriamente por `usuario_id = req.usuarioId` (vindo do JWT, jamais do `body`). Registros de terceiros retornam `404`.
2. **SQL seguro e dinheiro exato:** Queries 100% parametrizadas; valores monetários em `NUMERIC(10, 2)` no banco e aritmética de centavos inteiros ao dividir parcelas.
3. **Branches por contexto:** Cada frente de trabalho deve ser construída em uma branch temática própria (`feat/...`, `refactor/...`, `fix/...`, `chore/...`) a partir da `main`, já que pushes na `main` disparam deploy automático no Render.
4. **Qualidade antes de concluir:** Sempre validar `npm test`, `npm --prefix frontend run lint` e `npm --prefix frontend run build`.
