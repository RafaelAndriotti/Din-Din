# 💰 Din-Din — Controle Financeiro Pessoal

Sistema de **Gestão e Controle Financeiro Pessoal** em arquitetura **MVC**, composto por API REST em **Node.js (>= 22) + Express 5 + PostgreSQL 16 (`pg` Pool)**, interface estilo **planilha financeira moderna** em **React 19 + Vite 8** e suíte automatizada com **Vitest + Supertest**.

---

## 🛠 Tecnologias Utilizadas

### Backend (`backend/`)
- **Node.js >= 22** (ES Modules — `"type": "module"`)
- **Express 5** — roteamento HTTP e propagação nativa de erros `async`
- **PostgreSQL 16 (`pg` Pool)** — SQL parametrizado, sem ORM
- **Zod 4** — validação de `params`, `query`, `body` e variáveis de ambiente (`.env`) no boot
- **Segurança:** JWT (`HS256`), hash de senhas com `scrypt` (`node:crypto`), `helmet` (CSP + HSTS), `express-rate-limit` e role de banco sem superusuário

### Frontend (`frontend/`)
- **React 19 + Vite 8**
- **CSS puro com tokens** (`index.css`, `App.css`) + fonte auto-hospedada `@fontsource-variable/manrope`
- **Lucide React** (ícones) + **Oxlint** (lint estático)

### Testes (`backend/tests/`)
- **Vitest 5** + **Supertest 7**

---

## 📂 Estrutura do Projeto (Arquitetura MVC)

```plaintext
controle-financeiro/
├── AGENTS.md                 # Guia central da equipe de agentes e regras de engenharia
├── CLAUDE.md                 # Contexto rápido e estado atual do projeto
├── DESIGN.md                 # Design System da interface estilo planilha moderna
├── PRODUCT.md                # Princípios de produto e contexto de uso
├── render.yaml               # Blueprint de deploy no Render (API + build estático React)
├── vitest.config.js          # Ambiente isolado da suíte de testes
├── backend/
│   ├── docker-compose.yml    # PostgreSQL 16 local (127.0.0.1:5434)
│   ├── server.js             # Entrypoint HTTP com encerramento gracioso
│   ├── src/
│   │   ├── app.js            # Express 5, Helmet (CSP), rate-limit, static e error handler
│   │   ├── config.js         # Validação rigorosa do .env no boot
│   │   ├── auth/             # scrypt (senha.js) e JWT HS256 (token.js)
│   │   ├── db/               # Pool pg (db.js), init.sql e migração de posse
│   │   ├── models/           # [M] Models MVC: SQL parametrizado e regras de domínio
│   │   │   ├── usuarioModel.js
│   │   │   ├── despesaModel.js
│   │   │   └── categoriaModel.js
│   │   ├── controllers/      # [C] Controllers HTTP enxutos
│   │   │   ├── authController.js
│   │   │   ├── despesasController.js
│   │   │   └── categoriasController.js
│   │   ├── routes/           # Definição dos endpoints (/auth, /despesas, /categorias)
│   │   ├── validators/       # Schemas Zod 4 (auth, despesas, categorias, id, paginação)
│   │   └── middleware/       # autenticar, validate, limites e tratamento central de erros
│   └── tests/                # Testes unitários (Models, Controllers, Validators) e HTTP (Supertest)
└── frontend/                 # [V] View SPA React estilo planilha moderna
    ├── index.html
    ├── vite.config.js        # Proxy dev para 127.0.0.1:3000 e CSP de build
    └── src/
        ├── App.jsx
        ├── index.css         # Tokens de cores, espaçamento e tipografia tabular
        ├── App.css           # Estilos da planilha, células-resumo, filtros e modais
        ├── components/       # Header, células-resumo, planilha, lançamento rápido e modais
        ├── hooks/            # useDialog, useTema, useDelayedFlag
        ├── services/api.js   # Cliente HTTP autenticado e fallback de desenvolvimento
        └── utils/            # Formatação monetária em centavos, meses e normalização
```

---

## 🚀 Instalação e Configuração

### Pré-requisitos
- **Node.js >= 22** e **npm**
- **Docker** e **Docker Compose** (ou PostgreSQL 16 local)

### Passo a passo

```bash
# 1. Instalar dependências do backend (raiz) e do frontend
npm install
npm --prefix frontend install

# 2. Criar .env e substituir TODOS os valores terminados em "_aqui"
cp .env.example .env

# 3. Subir o PostgreSQL local (escuta apenas em 127.0.0.1:5434)
docker compose -f backend/docker-compose.yml up -d

# 4. Aplicar o schema idempotente e criar a role sem superusuário da API
docker exec -i postgres-dev sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < backend/src/db/init.sql
```

### Scripts disponíveis (`package.json` raiz)

| Comando | Descrição |
|---|---|
| `npm run dev` | Inicia a API em modo desenvolvimento (`nodemon`) em `http://127.0.0.1:3000` |
| `npm start` | Inicia a API com Node puro (produção) |
| `npm run dev:frontend` | Inicia o servidor Vite em `http://localhost:5173` |
| `npm run build:frontend` | Gera o bundle estático do frontend em `frontend/dist` |
| `npm run build` | Instala deps do frontend e compila o bundle de produção (usado pelo Render) |
| `npm test` | Executa toda a suíte Vitest + Supertest |
| `npm run test:watch` | Executa o Vitest em modo watch |

---

## 📡 Documentação da API REST

### Autenticação (`/auth`)
- `POST /auth/registro` — `{ "email": "voce@exemplo.com", "senha": "minimo-8-caracteres" }` → `201 { token, usuario }` ou `409` se já existir.
- `POST /auth/login` — `{ "email": "voce@exemplo.com", "senha": "..." }` → `200 { token, usuario }` ou `401`.

Demais rotas exigem `Authorization: Bearer <token>`. Cada usuário enxerga e altera apenas os próprios registros (acesso cruzado responde `404`).

### Lançamentos / Despesas (`/despesas`)
- `GET /despesas?mes=2026-12&pagina=1&limite=50` — Lista entradas e saídas do usuário (filtradas opcionalmente por `AAAA-MM`).
- `GET /despesas/:id` — Busca um lançamento do usuário pelo ID.
- `POST /despesas` — Cria entrada ou saída. Compras no `CREDITO` com `parcelas > 1` geram automaticamente 1 linha por mês compartilhando o mesmo `compraId`, dividindo centavos sem perda.
- `PUT /despesas/:id` — Atualiza um lançamento existente.
- `DELETE /despesas/:id` — Remove o lançamento (se fizer parte de uma compra parcelada, remove todas as parcelas do mesmo `compraId`).

#### Exemplo de Payload (`POST /despesas` — Saída parcelada):
```json
{
  "tipo": "SAIDA",
  "descricao": "Notebook de Trabalho",
  "valor": 3600.00,
  "categoria": "Tecnologia",
  "metodoPagamento": "CREDITO",
  "parcelas": 10,
  "status": "PENDENTE",
  "mes": "2026-12"
}
```

#### Exemplo de Payload (`POST /despesas` — Entrada):
```json
{
  "tipo": "ENTRADA",
  "descricao": "Salário Mensal",
  "valor": 5200.00,
  "categoria": "Salário",
  "status": "PAGO",
  "mes": "2026-12"
}
```

### Categorias (`/categorias`)
- `GET /categorias?pagina=1&limite=50` | `GET /categorias/:id` | `POST /categorias` | `PUT /categorias/:id` | `DELETE /categorias/:id`

#### Exemplo de Payload (`POST /categorias`):
```json
{
  "nome": "Transporte",
  "descricao": "Combustível, transporte público e manutenção",
  "cor": "#3B82F6",
  "icone": "car",
  "limiteMensal": 450.00,
  "tipoCusto": "VARIAVEL",
  "ativo": true
}
```

---

## 🔐 Variáveis de Ambiente (`.env`)

| Variável | Padrão | Descrição |
|---|---|---|
| `POSTGRES_USER` | *(opcional em prod)* | Superusuário do contêiner local (usado só para aplicar `init.sql`) |
| `POSTGRES_PASSWORD` | *(opcional em prod)* | Senha do admin local (12+ caracteres) |
| `POSTGRES_DB` | — | Nome do banco PostgreSQL |
| `POSTGRES_HOST` | `127.0.0.1` | Host do PostgreSQL |
| `POSTGRES_PORT` | `5434` | Porta do PostgreSQL |
| `POSTGRES_SSL` | `false` | `true` para bancos gerenciados com TLS (ex.: Neon) |
| `APP_DB_USER` | — | Role da aplicação sem superusuário (obrigatoriamente diferente de `POSTGRES_USER`) |
| `APP_DB_PASSWORD` | — | Senha da role da API (12+ caracteres) |
| `JWT_SECRET` | — | Segredo `HS256` para assinar tokens (32+ caracteres) |
| `HOST` | `127.0.0.1` | Interface de escuta (`0.0.0.0` apenas atrás de proxy TLS como Render) |
| `PORT` | `3000` | Porta HTTP da API |
| `TRUST_PROXY` | `0` | Número de proxies confiáveis à frente da API (`1` no Render) |
| `AI_PROVIDER` | `gemini` | Provedor de IA para o bot Telegram (`gemini`, `openrouter` ou `offline`) |
| `GEMINI_API_KEY` | — | Chave da Gemini API (quando `AI_PROVIDER=gemini`) |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Modelo Gemini usado na extração |
| `OPENROUTER_API_KEY` | — | Chave do OpenRouter (quando `AI_PROVIDER=openrouter`) |
| `TELEGRAM_BOT_TOKEN` | — | Token do bot criado no `@BotFather` |
| `TELEGRAM_ALLOWED_CHAT_ID` | — | Lista de `chat_id` autorizados (fail-closed quando vazio) |
| `TELEGRAM_USER_EMAIL` | — | E-mail da conta no Din-Din onde o bot grava os lançamentos |
| `TELEGRAM_WEBHOOK_SECRET` | — | Segredo (16+ chars `[A-Za-z0-9_-]`) validado em `X-Telegram-Bot-Api-Secret-Token` |
| `TELEGRAM_WEBHOOK_URL` | `RENDER_EXTERNAL_URL` | URL pública base para registrar `/telegram/webhook` automaticamente no boot |

### 🤖 Bot do Telegram integrado (`POST /telegram/webhook`)
Quando `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` e `RENDER_EXTERNAL_URL` (ou `TELEGRAM_WEBHOOK_URL`) estão configurados, a API registra o webhook e o menu de comandos automaticamente no boot. Basta enviar frases em linguagem natural (ex.: *"gastei 48,50 no mercado no crédito em 3x"*) ou usar `/resumo`, `/ultimos`, `/desfazer`, `/excluir <id>` e `/exportar` para gravar e consultar diretamente a sua planilha do Din-Din.
