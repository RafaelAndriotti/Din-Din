---
name: orquestrar-equipe-dindin
description: Use esta skill quando o usuário pedir para acionar a equipe de agentes do Din-Din, fazer mudanças multidisciplinares (backend MVC + frontend planilha + QA + design) ou trabalhar com branches separadas por contexto.
---

# Orquestração da Equipe Din-Din

Procedimento padrão para coordenar os 9 especialistas definidos em `.agents/agents/`.

## Fluxo de Execução

1. **Planejamento e Branches Temáticas:**
   - Nunca misture refatoração de backend, redesign visual e documentação/agentes na mesma branch.
   - Crie branches específicas a partir de `main` (ex.: `feat/equipe-agentes`, `refactor/arquitetura-mvc-backend`, `feat/design-planilha-frontend`, `fix/...`).
2. **Fase 1 — Diagnóstico Paralelo (Leitura):**
   - Acione em paralelo `revisor-de-codigo`, `cacador-de-bugs`, `dba-seguranca` e `ui-ux` usando `define_subagent` / `invoke_subagent` (ou `research`) passando os prompts de `.agents/agents/<agente>.md`.
3. **Fase 2 — Implementação por Domínio:**
   - **Backend MVC:** todo SQL e regra de domínio vive em `backend/src/models/`; `controllers/` permanecem enxutos; `validators/` garantem o contrato de entrada.
   - **Frontend Planilha:** siga `DESIGN.md` — layout tabular limpo, lançamento rápido inline, clique direto no status, cabeçalhos ordenáveis e rodapé de somatórios.
4. **Fase 3 — Gate de QA Obrigatório:**
   - Rode `npm test` (Vitest + Supertest).
   - Rode `npm --prefix frontend run lint` (`oxlint`).
   - Rode `npm --prefix frontend run build` (Vite production bundle).
   - Confirme `git status` limpo em cada branch temática.
