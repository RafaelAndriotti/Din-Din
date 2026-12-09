# Relatório de Revisão Completa — Din-Din (2026-12-09)

Auditoria consolidada pela equipe de agentes (`.agents/agents/`: **Revisor MVC**, **DBA/AppSec**, **Caçador de Bugs**, **QA**, **Designer** e **UI/UX**).

---

## 1. Diagnóstico de Arquitetura (MVC)

- **Situação encontrada:** O backend possuía `routes/`, `controllers/`, `validators/`, `middleware/`, `auth/` e `db/`, mas **não possuía a camada `models/` (`M` do MVC)**.
- **Acoplamento identificado:** `AuthController`, `DespesasController` e `CategoriasController` importavam `pool` (`pg`) diretamente, misturando SQL parametrizado, projeções de colunas (`COLUNAS`), regras de domínio (`dividirEmParcelas`, vínculo de `compra_id` em compras parceladas) e controle HTTP (`req`, `res`, status codes).
- **Correção arquitetural (`refactor/arquitetura-mvc-backend`):**
  - Extração de `backend/src/models/usuarioModel.js`, `backend/src/models/despesaModel.js` e `backend/src/models/categoriaModel.js`.
  - Controllers reduzidos a orquestradores HTTP puros (`req.validacao` + `req.usuarioId` -> `Model` -> status HTTP + JSON).

---

## 2. Bugs Reais e Falhas Operacionais Identificados

### Críticos
1. **Perda silenciosa de exclusão otimista ("Desfazer") no Logout (`frontend/src/App.jsx:55-59, 284-299`):** Clicar em "Excluir" e em seguida em "Sair" apagava o token JWT antes de desmontar `<Painel />` e limpava o timer do `Toast` sem executar `DELETE /despesas/:id`.
2. **Edição de lançamento à vista para parcelado sem divisão (`frontend/src/components/ExpenseModal.jsx:188-192`, `backend/src/controllers/despesasController.js:78-104`):** Alterar `1x` para `3x` num `PUT` exibia `"Valor total da compra (3x de R$ 1.000,00)"`, mas gravava o valor cheio num único mês sem criar as demais parcelas.
3. **Parcelas de `R$ 0,00` quando `centavos < parcelas` (`despesasValidator.js:32-39`, `despesasController.js:11-16`):** Compras como `R$ 0,01` em `2x` geravam uma 2ª parcela com `valor = 0.00`, que depois ficava impossível de quitar ou editar (`PUT` rejeitava `0.00` com `400`).

### Altos
4. **Inconsistência visual na troca de mês (`frontend/src/App.jsx:134-145, 357`):** Falha de rede ao trocar de mês mantinha lançamentos do mês anterior sob o título do mês novo; sair de um mês vazio não exibia estado de carregamento; desfazer exclusão durante carregamento misturava itens de meses diferentes.
5. **Sobrescrita de `pendingDelete` em ações rápidas (`frontend/src/App.jsx:108-115, 128-131`):** Fila única em `toastRef` perdia o rastreamento de exclusões ainda em voo e `handleDelete` não removia parcelas irmãs com mesmo `compraId` visíveis na lista.
6. **Cliques concorrentes em `handleTogglePaid` e fechamento de modal durante envio (`App.jsx:220`, `ExpenseModal.jsx:262, 353-363`, `Login.jsx:23`):** Ausência de lock por `item.id` no toggle de status, fechamento por `Esc`/overlay permitido durante `submitting` e falta de trava síncrona `useRef` no submit.
7. **Conflito de tamanho de categoria (`categoriasValidator.js:9` vs `despesasValidator.js:15`):** `/categorias` permitia nomes de até 50 caracteres, mas `/despesas` rejeitava acima de 20 caracteres.

### Médios e Baixos
8. **Erros `400` mudos em campos ocultos do modal (`ExpenseModal.jsx:299-310`):** Erros de validação vindos do servidor em `mes` ou campos ocultos de parcela não exibiam `generalError`.
9. **Soma IEEE-754 gerando `"-R$ 0,00"` (`FaltaPagar.jsx:33, 66`, `ExpenseList.jsx:109`):** `0.30 - (0.10 + 0.20)` resultava em `-5.55e-17`, exibindo saldo negativo falso.
10. **Requisições redundantes e hardening (`App.jsx:33`, `app.js:17-21`, `init.sql:42-59`, `README.md`, `CLAUDE.md`):** `GET /categorias` repetido a cada troca de mês; `express.json()` sem `limit` curto; CSP do `helmet` mais permissiva que a do Vite; `init.sql` sem `CHECK` constraints de `valor > 0`, `parcelas`, `status` e `tipo_custo`; `README.md` e `CLAUDE.md` defasados.

---

## 3. Diretrizes de Redesign — Planilha Moderna (`feat/design-planilha-frontend`)

- Substituição do tema translúcido `"Vidro"` (`backdrop-filter`, gradientes de cena e carrossel de canhotos `.coupons`) pelo sistema **"Folha de Razão Moderna"**:
  - Superfícies sólidas de alto contraste (papel neutro claro `#F4F3EF`/`#FFFFFF` e grafite escuro `#131518`/`#1A1D22`).
  - Faixa superior de **5 células-resumo conectadas** (`Falta pagar`, `Entradas`, `Saídas`, `Já pago`, `Saldo do mês`).
  - **Linha de lançamento rápido inline** (`QuickAddRow`) alinhada às colunas da tabela (`Enter` salva e prepara o próximo lançamento sem abrir modal).
  - Grade tabular com **8 colunas explícitas** (`Descrição`, `Tipo`, `Categoria`, `Pagamento`, `Parcela`, `Status` clicável nos dois sentidos, `Valor` tabular, `Ações`), ordenação clicando nos `<th scope="col">` e rodapé `<tfoot>` com somatórios automáticos.
