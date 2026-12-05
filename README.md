# symb

Sua biblioteca pessoal de ideias: salve qualquer coisa interessante da web (links, trechos, imagens, notas), reencontre depois e descubra conexões entre elas. Uso pessoal, um único usuário, **sem limite de itens**.

> Status: **etapa (a) concluída**: banco de dados + API. A interface web chega na etapa (b).

| Etapa | O quê | Status |
|---|---|---|
| (a) | Backend + modelo de dados | ✅ |
| (b) | App web básico (login, grid, detalhe, coleções/tags, exportar) | ⏳ |
| (c) | Extensão do Chrome salvando links | ⏳ |
| (d) | Highlights e imagens | ⏳ |
| (e) | Busca de texto | ⏳ |
| (f) | Embeddings, relacionados, busca semântica e shuffle | ⏳ |

## Estrutura

```
symb/
├── apps/
│   └── web/                 Next.js (App Router): API + interface
│       ├── src/app/api/     Route Handlers (a API)
│       ├── src/server/      Acesso ao banco (itens, coleções, tags, tokens)
│       ├── src/lib/         Conexão, autenticação, helpers HTTP
│       ├── scripts/         Scripts de linha de comando (criar token)
│       └── test/            Testes de integração da API
├── packages/
│   └── shared/              Tipos e validação (zod) usados pelo app e pela extensão
├── supabase/
│   ├── config.jsonc         Configuração do Supabase local
│   ├── migrations/          Schema do banco (SQL)
│   └── tests/auth-shim.sql  Só para testar num Postgres comum, sem Supabase
└── scripts/test-db.sh       Postgres descartável para testes (alternativa ao Docker)
```

## Pré-requisitos

- **Node.js 20+** e **pnpm 10** (`corepack enable` instala o pnpm).
- **Docker** (Docker Desktop, OrbStack ou similar) para rodar o Supabase local.
- A **Supabase CLI** é usada via `npx supabase ...`, então não precisa instalar nada. Se preferir, instale com `brew install supabase/tap/supabase` e use `supabase ...` direto.

## Setup local

```bash
pnpm install
```

Suba o Supabase local (na primeira vez ele baixa as imagens Docker, o que leva alguns minutos):

```bash
npx supabase start
```

As migrations de `supabase/migrations` são aplicadas automaticamente. No fim, o comando mostra URLs e chaves. Para vê-las de novo:

```bash
npx supabase status
```

Crie o arquivo de variáveis do app:

```bash
cp apps/web/.env.example apps/web/.env.local
```

Preencha `apps/web/.env.local` com os valores do `supabase status`:

| Variável | De onde vem | Para quê |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `API URL` (local: `http://127.0.0.1:54321`) | Login (etapa b) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `anon key` / `Publishable key` | Login (etapa b) |
| `SUPABASE_SERVICE_ROLE_KEY` | `service_role key` / `Secret key` | Scripts administrativos; **nunca exponha no navegador** |
| `DATABASE_URL` | `DB URL` (local: `postgresql://postgres:postgres@127.0.0.1:54322/postgres`) | Acesso ao banco pelo servidor |
| `OWNER_EMAIL` | Seu e-mail | Único e-mail que pode entrar no app |
| `TEST_DATABASE_URL` | Opcional | Banco dos testes (padrão: o Supabase local) |

Rode o app:

```bash
pnpm dev
```

O app fica em http://localhost:3000. Nesta etapa a página inicial é só um aviso; o que funciona é a API.

### Testar a API com `curl`

Crie um token pessoal. Se o seu usuário ainda não existir no Supabase Auth, o script o cria usando a `SUPABASE_SERVICE_ROLE_KEY`:

```bash
pnpm token:create -- "Meu token de teste"
```

Guarde o token (`symb_...`) que aparece; ele não é mostrado de novo. Depois:

```bash
export SYMB_TOKEN=symb_...
```

```bash
curl -s localhost:3000/api/me -H "Authorization: Bearer $SYMB_TOKEN"
```

```bash
curl -s -X POST localhost:3000/api/items \
  -H "Authorization: Bearer $SYMB_TOKEN" -H "Content-Type: application/json" \
  -d '{"type":"link","url":"https://exemplo.substack.com/p/um-ensaio?r=abc","title":"Um ensaio","note":"Reler com calma","tags":["leitura"]}'
```

```bash
curl -s "localhost:3000/api/items?limit=10" -H "Authorization: Bearer $SYMB_TOKEN"
```

Salvar a mesma URL de novo (mesmo com `?utm_...` ou `?r=...` diferentes) atualiza o item existente e responde `"deduped": true`.

Para inspecionar o banco, use o **Supabase Studio** local em http://127.0.0.1:54323.

## Testes

```bash
pnpm test
```

Isso roda:
- os testes unitários de `packages/shared` (normalização de URL, validação);
- os testes de integração da API em `apps/web/test`. Eles criam usuários descartáveis no banco **local** e apagam tudo no fim. Por segurança, recusam rodar contra um banco que não seja `localhost`.

Por padrão, os testes usam o Supabase local, que precisa estar rodando (`npx supabase start` ou só o banco com `npx supabase db start`). Se você tem Postgres 16+ com pgvector instalado na máquina e não quer usar Docker, há uma alternativa:

```bash
export TEST_DATABASE_URL=$(pnpm -s db:test:setup)
```

```bash
pnpm test
```

## API (etapa a)

Todas as rotas aceitam `Authorization: Bearer symb_...` (token pessoal) **ou** a sessão de login do app (etapa b). Erros seguem sempre o formato `{"error": {"code", "message", "details?"}}`.

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/me` | Quem é você e quantos itens tem (a extensão usa para testar a conexão) |
| GET | `/api/items?limit=&cursor=&type=&collection=&tag=` | Lista, do mais novo ao mais antigo. Paginação por `nextCursor` |
| POST | `/api/items` | Cria um item (veja os tipos abaixo). `201` = novo, `200` + `deduped: true` = URL já existia |
| GET | `/api/items/lookup?url=` | "Esta página já está salva?" + quantos destaques ela tem |
| GET | `/api/items/:id` | Detalhe completo (conteúdo, item pai, destaques filhos) |
| PATCH | `/api/items/:id` | Edita `title`, `description`, `note`; `tags` e `collectionIds` **substituem** o conjunto |
| DELETE | `/api/items/:id` | Apaga |
| GET / POST | `/api/collections` | Lista / cria coleção (`name`, `description`) |
| GET / PATCH / DELETE | `/api/collections/:id` | Detalhe / edita (`name`, `description`, `coverItemId`) / apaga (os itens continuam) |
| GET | `/api/tags` | Tags com contagem de itens |
| PATCH / DELETE | `/api/tags/:id` | Renomeia / apaga |
| POST | `/api/tags/merge` | `{sourceIds, targetId}`: junta tags |
| GET / POST | `/api/tokens` | Lista / cria token. **Só com login no app**, não com token |
| DELETE | `/api/tokens/:id` | Revoga token. **Só com login no app** |

Corpo de `POST /api/items` por tipo (`tags` = nomes; `collectionIds` = ids; `note` opcional em todos):

```jsonc
{ "type": "link", "url": "...", "title?": "", "description?": "", "siteName?": "", "author?": "",
  "publishedAt?": "ISO-8601", "coverImageUrl?": "", "contentHtml?": "", "contentText?": "" }
{ "type": "highlight", "url": "página de origem", "text": "trecho", "context?": "", "pageTitle?": "" }
{ "type": "image", "imageUrl": "...", "alt?": "", "pageUrl?": "", "pageTitle?": "" }
{ "type": "note", "note": "texto", "title?": "", "url?": "" }
```

Um highlight cria (ou reaproveita) automaticamente o card `link` da página de origem e fica ligado a ele.

## Modelo de dados

O schema completo está em `supabase/migrations/20261205000000_init.sql`:

- `items`: tudo o que é salvo. Tem coluna `search_tsv` (busca de texto sem acentos, pesos por campo) e `embedding vector(1536)` (etapa f).
- `collections` + `item_collections`: quadros que você monta.
- `tags` + `item_tags`: rótulos rápidos, sem diferenciar maiúsculas.
- `api_tokens`: tokens da extensão (só o hash SHA-256 é guardado).
- **RLS** em todas as tabelas: cada linha só é visível para o dono. O servidor acessa o banco por conexão direta e sempre filtra por `user_id`; a RLS é uma segunda barreira.

Não há limite de quantidade de itens. Os tamanhos máximos por campo (ex.: 5 MB de HTML por artigo) só evitam requisições absurdas.

## Extensão do Chrome (modo desenvolvedor)

*(A extensão chega na etapa (c); o passo a passo abaixo fica valendo a partir dela.)*

1. Gere a extensão com `pnpm --filter @symb/extension build`.
2. No Chrome, abra `chrome://extensions` e ative o **Modo do desenvolvedor** (canto superior direito).
3. Clique em **Carregar sem compactação** e escolha a pasta `apps/extension/.output/chrome-mv3`.
4. Nas opções da extensão, informe a URL do app e um token pessoal.

## Deploy (resumo; detalhado na etapa b)

1. Crie um projeto em supabase.com e aplique as migrations. Para isso, primeiro ligue a CLI ao projeto:

   ```bash
   npx supabase link
   ```

   Depois envie o schema:

   ```bash
   npx supabase db push
   ```

2. Na Vercel, importe o repositório com **Root Directory = `apps/web`** e configure as variáveis acima. Em `DATABASE_URL`, use a string do **Transaction pooler** (porta 6543).
3. No Supabase (Authentication → Settings), desative novos cadastros depois de criar seu usuário.
