# Design System: Din-Din — "Folha de Razão Moderna"

## Visão Geral

**Direção Visual:** **"Folha de Razão Moderna"** (adotado em 2026-12-09, substituindo o tema translúcido `"Vidro"`).

O Din-Din funciona como uma **planilha financeira moderna**: direta, densa na medida certa, rápida de preencher pelo teclado e legível em dois segundos, **sem** a aparência burocrática ou datada do Excel tradicional (sem cabeçalho verde `#217346`, sem coordenadas `A B C / 1 2 3`, sem barra de fórmulas `fx` e sem grades pretas pesadas).

A tela prioriza superfície sólida de papel neutro, divisórias sutis de `1px`, colunas explícitas com alinhamento numérico tabular (`tabular-nums`), lançamento rápido direto na primeira linha da tabela e células-resumo interativas no topo.

---

## Tokens de Cor (`frontend/src/index.css`)

| Token | Modo Claro (Papel Neutro) | Modo Escuro (Grafite) | Uso Semântico |
|---|---|---|---|
| `--scene` | `#F4F3EF` | `#131518` | Fundo da aplicação + `<meta name="theme-color">` |
| `--paper` | `#FFFFFF` | `#1A1D22` | Superfície da planilha, células-resumo, barra superior e modais |
| `--paper-field` | `#F8F7F4` | `#21252B` | `<thead>`, `<tfoot>`, linha de inserção rápida e campos |
| `--wash` | `#EFECE6` | `#282D35` | Hover de linhas e ações secundárias |
| `--row-alt` | `#FCFBF9` | `#1D2026` | Zebra ultrassutil para guiar leitura horizontal |
| `--ink` | `#181A1F` | `#F3F4F6` | Tinta principal e totais neutros (> 14:1) |
| `--ink-2` | `#525866` | `#A2AAB8` | Títulos de coluna, rótulos e metadados (>= 6.3:1) |
| `--ink-3` | `#666E7E` | `#848D9E` | Saídas já quitadas (>= 4.6:1 AA, **sem** `line-through`) |
| `--rule` | `#E5E3DC` | `#2A2F38` | Grade interna de células (`1px`) |
| `--rule-strong` | `#CFCBC2` | `#383E4A` | Contorno da planilha, cabeçalho e rodapé de somatórios |
| `--carbon` / `--stamp` | `#B43620` | `#FF8B73` | Valores pendentes ("falta pagar"), status `Pendente`, erro e excluir |
| `--pago` | `#0A6B53` | `#4FD1B5` | Entradas (`+ R$`), status `Pago`/`Recebido` e saldo positivo |
| `--focus` | `#0D5C4D` | `#75DAC0` | Anel `:focus-visible` (`2px solid`) |

---

## Tipografia e Regras Financeiras

- **Família única:** `Manrope Variable` (`@fontsource-variable/manrope`), auto-hospedada para respeitar a CSP de produção.
- **Regra Tabular:** Todo valor monetário, número de linha, parcela, contador e rodapé usa `font-variant-numeric: tabular-nums` (`.money`) e alinhamento à direita nas colunas de valor.
- **Aritmética Exata na Interface:** Todos os somatórios de resumo e `<tfoot>` acumulam centavos inteiros (`Math.round(valor * 100)`), impedindo resíduos IEEE-754 como `"-R$ 0,00"`.
- **Leitura Histórica Limpa:** Saídas pagas permanecem na planilha com tinta suave (`--ink-3`) e selo `Pago`, sem riscar (`line-through`) a descrição.

---

## Arquitetura da Interface

1. **Barra Superior Integrada (`Header.jsx`):**
   - Marca `Din-Din`, seletor de competência mensal (`< Mês de Ano >` + atalho `"Hoje"`) no centro e ações rápidas à direita (`Recarregar`, `Modo noturno`, `Novo lançamento`, `Sair`).
2. **Faixa de 5 Células-Resumo (`FaltaPagar.jsx`):**
   - Cinco células conectadas (`Falta pagar`, `Entradas`, `Saídas`, `Já pago`, `Saldo do mês`). As quatro primeiras funcionam como filtros rápidos clicáveis sobre a planilha abaixo.
3. **Quadro da Planilha (`ExpenseList.jsx` + `ExpenseFilters.jsx` + `QuickAddRow.jsx`):**
   - **Toolbar:** busca rápida (`/`), filtro segmentado de status (`Todos`, `Pendentes`, `Pagos`), filtro de tipo (`Entradas e saídas`, `Apenas saídas`, `Apenas entradas`) e filtro de categoria.
   - **Colunas da Grade:** `#`, `Descrição`, `Tipo`, `Categoria`, `Pagamento`, `Parcela`, `Status`, `Valor` e `Ações`, com ordenação direta clicando nos `<th scope="col">` (`aria-sort`).
   - **Linha Rápida Inline (`QuickAddRow`):** primeira linha fixa do `<tbody>` (`+`) permitindo digitar e salvar com `Enter` sem abrir modal.
   - **Status Bidirecional em 1 Clique:** o selo `StatusBadge` é um botão clicável que alterna `Pago` ⇄ `Pendente` (`Recebido` ⇄ `A receber`) com trava contra cliques concorrentes.
   - **Rodapé `<tfoot>`:** contagem de linhas visíveis, subtotais de entradas/saídas e total líquido alinhado sob a coluna `Valor`.
4. **Responsividade Mobile (`<= 760px`):**
   - Células-resumo organizadas em grade 2x2 + saldo em largura total; linhas compactas de livro-caixa com status clicável direto ao alcance do polegar; botão fixo inferior abrindo o formulário em **bottom sheet**.
