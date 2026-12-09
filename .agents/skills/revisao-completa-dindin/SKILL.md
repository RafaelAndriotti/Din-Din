---
name: revisao-completa-dindin
description: Use esta skill quando o usuário pedir uma revisão completa de código, auditoria de arquitetura MVC, caça a bugs ou validação de qualidade no projeto Din-Din.
---

# Revisão Completa — Arquitetura MVC, Bugs, Segurança e UX

## Roteiro de Auditoria

1. **Camada Model (`backend/src/models/`):**
   - Verificar se existe algum `pool.query` vazando fora de `models/`.
   - Conferir se todo `SELECT`, `UPDATE` e `DELETE` filtra por `usuario_id`.
   - Conferir aritmética de centavos inteiros em `dividirEmParcelas`.
2. **Camada Controller & Middleware (`backend/src/controllers/`, `middleware/`):**
   - Confirmar leitura exclusiva de `req.validacao` (nunca `req.body`/`req.query`/`req.params` crus).
   - Confirmar status HTTP semânticos (`200`, `201`, `204`, `400`, `401`, `404`, `409`, `429`, `500` sem stack trace).
3. **Banco de Dados (`backend/src/db/init.sql`):**
   - Conferir alinhamento entre `CHECK` constraints do Postgres e enums do Zod (`ENTRADA`/`SAIDA`, `PAGO`/`PENDENTE`, `FIXO`/`VARIAVEL`).
4. **Frontend Planilha (`frontend/src/`):**
   - Conferir proteção contra race conditions (troca rápida de mês, duplo clique em status, exclusão pendente ao sair da conta).
   - Conferir acessibilidade de tabela (`scope="col"`, `aria-sort`, `tabular-nums`, contraste AA nos modos claro e escuro).
5. **Verificação Executável:**
   - Executar `npm test`, `npm --prefix frontend run lint` e `npm --prefix frontend run build`.
