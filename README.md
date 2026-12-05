# symb

Sua biblioteca pessoal de ideias: salve qualquer coisa interessante da web (links, trechos, imagens, notas), reencontre depois e descubra conexões entre elas. Uso pessoal, um único usuário, **sem limite de itens**.

> Status: **etapas (a) a (f) concluídas**: banco de dados, API, app web, extensão do Chrome salvando páginas, destaques e imagens (com cópia no Storage), busca de texto e ideias relacionadas / busca por sentido com um modelo local gratuito.

<p>
  <img src="docs/screenshots/02a-library-mixed.png" alt="Biblioteca" width="49%">
  <img src="docs/screenshots/03-detail.png" alt="Detalhe de um item" width="49%">
</p>

| Etapa | O quê | Status |
|---|---|---|
| (a) | Backend + modelo de dados | ✅ |
| (b) | App web básico (login, grid, detalhe, coleções/tags, exportar) | ✅ |
| (c) | Extensão do Chrome salvando links | ✅ |
| (d) | Highlights e imagens | ✅ |
| (e) | Busca de texto | ✅ |
| (f) | Embeddings, relacionados, busca semântica e shuffle | ✅ |

## Estrutura

```
symb/
├── apps/
│   ├── extension/           Extensão do Chrome (Manifest V3, WXT + React)
│   │   ├── src/entrypoints/ popup, opções, service worker, extrator injetado na página
│   │   ├── src/lib/         extração do artigo, API, fila offline, configurações
│   │   ├── test/            testes do extrator (com páginas de exemplo)
│   │   └── e2e/             testes com a extensão carregada num Chromium
│   └── web/                 Next.js (App Router): API + interface
│       ├── src/app/(app)/   Páginas com login (biblioteca, item, coleções, tags, shuffle, configurações)
│       ├── src/app/login/   Login por link mágico
│       ├── src/app/api/     Route Handlers (a API)
│       ├── src/components/  Componentes de interface
│       ├── src/server/      Acesso ao banco (itens, coleções, tags, tokens, exportação)
│       ├── src/lib/         Conexão, autenticação, helpers
│       ├── src/proxy.ts     Renova a sessão e protege as páginas
│       ├── scripts/         Scripts de linha de comando (criar token)
│       ├── test/            Testes de integração da API
│       └── e2e/             Testes de ponta a ponta (Playwright)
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

Se a sua máquina for modesta, dá para pular os serviços que o symb não usa:

```bash
npx supabase start -x realtime,edge-runtime,logflare,vector,supavisor,imgproxy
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
| `NEXT_PUBLIC_SUPABASE_URL` | `API URL` (local: `http://127.0.0.1:54321`) | Login |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `anon key` / `Publishable key` | Login |
| `SUPABASE_SERVICE_ROLE_KEY` | `service_role key` / `Secret key` | Guardar e ler as cópias das imagens no Storage; scripts administrativos. **Nunca exponha no navegador** |
| `DATABASE_URL` | `DB URL` (local: `postgresql://postgres:postgres@127.0.0.1:54322/postgres`) | Acesso ao banco pelo servidor |
| `OWNER_EMAIL` | Seu e-mail | Único e-mail que pode entrar no app |
| `SITE_URL` | Opcional (ex.: `https://symb.vercel.app`) | Endereço usado no link do e-mail de login. Sem ela, usa o endereço da requisição |
| `TEST_DATABASE_URL` | Opcional | Banco dos testes (padrão: o Supabase local) |
| `MEDIA_ALLOW_PRIVATE_HOSTS` | Opcional (`1`) | Em produção, o servidor recusa baixar imagens de endereços internos (localhost, rede privada). `1` desliga essa trava; não use no deploy |

Rode o app:

```bash
pnpm dev
```

Abra **http://localhost:3000** (use `localhost`, não `127.0.0.1`: é o endereço liberado para o retorno do login).

### Entrar

1. Na tela de login, digite o e-mail que está em `OWNER_EMAIL` e clique em **Receber link de acesso**.
2. No Supabase local, nenhum e-mail sai de verdade: eles caem no **Mailpit**, em http://127.0.0.1:54324. Abra a mensagem e clique no link.
3. Use o mesmo navegador em que pediu o link (o login usa um código guardado nele).

Qualquer outro e-mail recebe a mesma mensagem de "confira seu e-mail", mas nenhum link é enviado.

### O que dá para fazer nesta etapa

| Onde | O quê |
|---|---|
| **Biblioteca** (`/`) | Grid de cards com scroll infinito; filtros por tipo; clique numa tag para filtrar por ela |
| **+ Nota** (ou tecla **N**) | Escrever uma nota com título, link e tags opcionais |
| **Item** (`/items/:id`) | Ler o artigo salvo (HTML limpo), editar título e nota (salvam sozinhos), tags, coleções, ver destaques da página, apagar. Um destaque mostra o parágrafo de onde veio, com o trecho marcado, e o link para a página de origem |
| **Coleções** | Criar, abrir, renomear, descrever, apagar (os itens continuam) |
| **Tags** | Renomear, juntar várias em uma, apagar |
| **Busca** (`/search`, tecla **/** ou **⌘/Ctrl+K**) | Resultados enquanto você digita, por relevância, com os termos marcados e o trecho do artigo onde aparecem. Combina com os filtros de tipo e tag. Veja [Busca](#busca) |
| **Ideias relacionadas** (no item) | Até 6 itens de sentido parecido, de outras fontes, e o link **Embaralhar a partir daqui**. Veja [Ideias relacionadas](#ideias-relacionadas-e-busca-por-sentido) |
| **Busca por sentido** (`/search`, aba **Sentido**) | Acha itens pelo assunto, mesmo sem as palavras exatas |
| **Shuffle** | Seis itens ao acaso; **espaço** embaralha de novo. Vindo de um item (`/shuffle?from=`), embaralha entre os parecidos com ele |
| **Configurações** | Criar e revogar tokens da extensão, ver o progresso da indexação de ideias (pausar neste navegador, reindexar), exportar tudo (JSON ou Markdown), sair |

O app segue o tema claro/escuro do sistema.

### Testar a API com `curl`

Para mexer na API sem a interface, crie um token em **Configurações** ou pela linha de comando. Se o seu usuário ainda não existir no Supabase Auth, o script o cria usando a `SUPABASE_SERVICE_ROLE_KEY`:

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

Há dois tipos: testes de API (rápidos, sem navegador) e testes de ponta a ponta (navegador de verdade).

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

### Testes de ponta a ponta (navegador)

Eles fazem o fluxo inteiro num Chromium de verdade:
- login por link mágico, lendo o e-mail no Mailpit;
- criação de nota pelo atalho;
- token;
- scroll infinito;
- edição no detalhe;
- coleções, tags e shuffle;
- exportação e saída.

Usam um usuário próprio (`e2e@symb.test`), cujos dados são apagados no começo, e sobem o app na porta 3100. Assim não mexem na sua biblioteca nem no `pnpm dev`.

Precisam do Supabase local completo (`npx supabase start`) e do `apps/web/.env.local` preenchido. Primeiro gere o build:

```bash
pnpm --filter @symb/web build
```

Depois rode os testes:

```bash
pnpm --filter @symb/web e2e
```

Se o Playwright reclamar que não encontra o navegador, instale-o uma vez:

```bash
pnpm --filter @symb/web exec playwright install chromium
```

## API

Todas as rotas aceitam `Authorization: Bearer symb_...` (token pessoal) **ou** a sessão de login do app. Erros seguem sempre o formato `{"error": {"code", "message", "details?"}}`.

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/me` | Quem é você e quantos itens tem (a extensão usa para testar a conexão) |
| GET | `/api/items?limit=&cursor=&type=&collection=&tag=` | Lista, do mais novo ao mais antigo. Paginação por `nextCursor` |
| POST | `/api/items` | Cria um item (veja os tipos abaixo). `201` = novo, `200` + `deduped: true` = URL já existia |
| GET | `/api/items/lookup?url=` | "Esta página já está salva?" + quantos destaques ela tem |
| GET | `/api/search?q=&type=&collection=&tag=&limit=&cursor=` | Busca de texto, por relevância. Cada item traz `snippet` (trecho do artigo); a primeira página traz `total`; `approximate: true` quando não houve resultado exato e vieram parecidos |
| GET | `/api/shuffle?n=12&type=&collection=&tag=&from=` | Itens aleatórios. Com `from=<id>`, sorteia entre os 30 mais parecidos com esse item |
| GET | `/api/items/:id/related?limit=` | Ideias relacionadas: `{status: ready\|pending\|unavailable, items}` (cada item com `similarity`) |
| POST | `/api/search/semantic` | Busca por sentido: `{q}` (provedor OpenAI) ou `{embedding: [384 números]}` (provedor local, calculado no navegador), + filtros, `limit`, `cursor` |
| GET / POST | `/api/embeddings` | Situação da indexação (provedor, modelo, contagens) / grava vetores calculados no navegador `{model, items: [{id, updatedAt, embedding}]}` |
| GET | `/api/embeddings/pending?limit=` | Próximos itens a indexar, com o texto a usar |
| POST | `/api/embeddings/reset` | Põe tudo na fila de novo |
| POST | `/api/jobs/embeddings` | Provedor OpenAI: indexa um lote no servidor |
| GET | `/api/cron` | Tarefa diária (Vercel Cron, com `CRON_SECRET`): imagens que falharam + indexação no servidor |
| GET | `/api/export?format=json\|markdown` | Exporta tudo, em streaming (ver abaixo) |
| GET | `/api/media/<user_id>/<arquivo>` | Serve uma imagem guardada no Storage (só para você) |
| POST | `/api/jobs/media` | Tenta de novo copiar as imagens que falharam (até 3 tentativas por item) |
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
{ "type": "image", "imageUrl": "https://...", "alt?": "", "pageUrl?": "", "pageTitle?": "" }
{ "type": "image", "imageData": "data:image/png;base64,...", "alt?": "" }  // imagem que só existe na página
{ "type": "note", "note": "texto", "title?": "", "url?": "" }
```

Um highlight cria (ou reaproveita) automaticamente o card `link` da página de origem e fica ligado a ele. Uma imagem fica ligada à página de origem se ela já estiver salva.

### Imagens

Imagens salvas (e as capas dos links) são **copiadas para o Supabase Storage**, no bucket privado `media`, para não sumirem se o site original cair ou mudar:

- a cópia acontece logo depois de responder, sem atrasar o salvamento;
- os arquivos são nomeados pelo hash do conteúdo (`<user_id>/<sha256>.<ext>`), então a mesma imagem salva duas vezes ocupa espaço uma vez só;
- se a cópia falhar (site fora do ar, bloqueio), o motivo fica em `metadata.mediaError`, a imagem original continua sendo mostrada, e `POST /api/jobs/media` tenta de novo;
- ao apagar um item, a cópia é apagada se nenhum outro item a usa;
- limite de 20 MB por imagem; formatos JPEG, PNG, GIF, WebP, AVIF e SVG.

O app mostra sempre a cópia quando ela existe. A rota `/api/media/...` só entrega arquivos do próprio usuário. SVGs são servidos de um jeito que impede que rodem scripts.

No `PATCH`, um campo ausente não é alterado; um campo com `""` ou `null` é apagado.

### Exportação

- **JSON**: um arquivo com tudo, inclusive o HTML completo dos artigos. É a cópia "reimportável".
- **Markdown**: um `.zip` com `itens/` (um `.md` por item, com front-matter YAML), `colecoes/` (um `.md` por coleção, com links `[[...]]` para os itens) e `midia/` (as cópias das imagens, referenciadas pelos itens). Abre direto como cofre do Obsidian.

A exportação também aceita token. Dá para agendar um backup automático, por exemplo com cron. Troque `symb_...` pelo seu token e `seu-app.vercel.app` pelo endereço do seu app:

```bash
curl -H "Authorization: Bearer symb_..." "https://seu-app.vercel.app/api/export?format=json" -o "symb-$(date +%F).json"
```

## Busca

A busca procura em títulos, tags, destaques, notas, descrições, texto alternativo das imagens, site, autor e no texto completo dos artigos salvos.

| Você digita | Encontra |
|---|---|
| `atenção foco` | itens com as duas palavras, em qualquer ordem |
| `aten` | palavras que começam assim (a partir de 3 letras): atenção, atento… |
| `"jardim lento"` | a frase exata |
| `jardim -japonês` | sem a palavra excluída |
| `foco ou atenção` (ou `OR`) | qualquer uma das duas |

- **Acentos e maiúsculas não importam:** `atencao` acha "Atenção".
- **Relevância:** título, tags, destaques e notas pesam mais que a descrição, que pesa mais que o texto do artigo. O termo no título do próprio item dá um bônus. Quando uma busca tem mais de 2.000 resultados, o cálculo completo ficaria lento; aí vêm primeiro os que têm o termo no título, tags, destaques, notas ou descrição, e depois os que só o têm no texto, os mais novos antes.
- **Erros de digitação:** sem nenhum resultado exato, aparecem itens parecidos pelo título, destaque, nota ou tags (`jardims` acha "Jardins").
- Por baixo: `tsvector` do Postgres (configuração `simple` + `unaccent`, para funcionar bem com qualquer idioma) com índice GIN, e `pg_trgm` para os parecidos. Com 20 mil artigos, as buscas levam de alguns ms a ~0,2 s.

<p>
  <img src="docs/screenshots/07a-search-results.png" alt="Resultados de busca" width="74%">
  <img src="docs/screenshots/07b-search-mobile.png" alt="Busca no celular" width="24%">
</p>

## Ideias relacionadas e busca por sentido

Cada item vira um vetor de 384 números que representa o sentido do texto (título, destaque, nota, descrição e começo do artigo). Itens com vetores próximos falam de coisas parecidas, mesmo com palavras diferentes, inclusive entre português e inglês. O Postgres guarda os vetores (`pgvector`, índice HNSW) e responde em milissegundos.

**Provedor padrão: modelo local, gratuito e sem chave.** O modelo [`multilingual-e5-small`](https://huggingface.co/Xenova/multilingual-e5-small) roda **no seu navegador** (WebAssembly, num Web Worker, sem travar a página):

- na primeira vez, o navegador baixa o modelo (**~120 MB**, do Hugging Face) e guarda em cache; das próximas vezes, abre na hora;
- enquanto o app está aberto, um indexador discreto (aviso no canto inferior esquerdo) calcula os vetores dos itens novos ou editados e manda para o servidor. Itens salvos pela extensão entram na fila e são indexados na próxima vez que você abrir o app;
- em Configurações → Ideias relacionadas dá para ver o progresso, pausar a indexação neste navegador (por exemplo, no celular) e reindexar tudo;
- conexões com "economia de dados" ligada não baixam o modelo, a menos que você ative a indexação ali.

Para servir o modelo de outro lugar (um espelho próprio, por exemplo), defina `EMBEDDINGS_MODEL_HOST` com a URL base no formato do Hugging Face. O runtime de WebAssembly (`onnxruntime-web`) é copiado para `public/ort/` no `pnpm dev`/`pnpm build`; não depende de CDN.

**Provedor opcional: OpenAI.** Com `EMBEDDINGS_PROVIDER=openai` e `OPENAI_API_KEY`, os vetores são calculados no servidor (`text-embedding-3-small`, 384 dimensões), pela tarefa diária e por `POST /api/jobs/embeddings`. Não baixa nada no navegador, e a busca por sentido funciona em qualquer aparelho. Custa centavos para milhares de itens. Trocar de provedor põe tudo na fila de novo, porque vetores de modelos diferentes não se comparam.

**Ideias relacionadas** mostra só itens acima de uma similaridade mínima (0,8 no modelo local, 0,3 na OpenAI), para não sugerir coisas sem relação. Ajuste com `EMBEDDINGS_RELATED_MIN` se achar que vem pouco ou demais. Destaques da mesma página e a própria página ficam de fora: a ideia é achar conexões entre fontes diferentes.

<p><img src="docs/screenshots/08a-related-ideas.png" alt="Ideias relacionadas no detalhe de um item" width="74%"></p>

## Modelo de dados

O schema completo está em `supabase/migrations/20261205000000_init.sql`:

- `items`: tudo o que é salvo. Tem coluna `search_tsv` (busca de texto sem acentos, pesos por campo; inclui os nomes das tags, copiados em `tag_names` por gatilhos) e `embedding vector(384)` com `embedding_status`/`embedding_model` (fila da indexação; editar o texto de um item o põe na fila de novo).
- `collections` + `item_collections`: quadros que você monta.
- `tags` + `item_tags`: rótulos rápidos, sem diferenciar maiúsculas.
- `api_tokens`: tokens da extensão (só o hash SHA-256 é guardado).
- **RLS** em todas as tabelas: cada linha só é visível para o dono. O servidor acessa o banco por conexão direta e sempre filtra por `user_id`; a RLS é uma segunda barreira.

Não há limite de quantidade de itens. Os tamanhos máximos por campo (ex.: 5 MB de HTML por artigo) só evitam requisições absurdas.

## Extensão do Chrome

### Instalar em modo desenvolvedor

1. Gere a extensão:

   ```bash
   pnpm --filter @symb/extension build
   ```

2. No Chrome, abra `chrome://extensions` e ative o **Modo do desenvolvedor** (canto superior direito).
3. Clique em **Carregar sem compactação** e escolha a pasta `apps/extension/.output/chrome-mv3`.
4. A página de opções abre sozinha. Informe:
   - **Endereço do app**: `http://localhost:3000` (local) ou a URL do seu deploy;
   - **Token pessoal**: crie em **Configurações → Extensão do navegador**, no app.

   Clique em **Salvar e testar**. Se o endereço não for `localhost`, o Chrome pede permissão para a extensão falar com aquele domínio (só com ele).
5. Fixe o ícone na barra (ícone de quebra-cabeça → alfinete) para ter o botão sempre à mão.

Depois de mudar o código, rode o build de novo e clique em ↻ no card da extensão em `chrome://extensions`. Para desenvolver com recarga automática, use `pnpm --filter @symb/extension dev`: ele abre um Chrome separado com a extensão.

Funciona também em Edge, Brave, Arc e outros navegadores baseados no Chromium.

### Como usar

| Ação | O que acontece |
|---|---|
| Clicar no ícone (ou **Alt+Shift+S**) | Abre o popup com título, site e tempo de leitura. Você adiciona nota, tags (com sugestões das que já existem) e coleções (dá para criar uma nova ali mesmo). **⌘/Ctrl+Enter** salva |
| Página que já está na biblioteca | O popup avisa "Já salvo em…" e traz nota, tags e coleções atuais. **Atualizar** grava o formulário como está (inclusive removendo tags) |
| Selecionar um trecho e clicar no ícone | O popup entra no modo **destaque**: mostra o trecho e salva com nota, tags e coleções próprias. "Salvar a página inteira em vez do trecho" volta ao modo página |
| Selecionar um trecho → clique direito → *Salvar destaque no symb* | Salva o trecho com o parágrafo em volta (contexto), ligado à página de origem, que é salva junto com o texto completo (ou completada, se já existia). Um cartão no canto da página permite acrescentar nota e tags, **Desfazer** ou abrir no symb. Some sozinho em 6 s se você não mexer nele; **Esc** fecha (guardando o que já foi digitado) |
| Clique direito numa imagem → *Salvar imagem no symb* | Salva a imagem com o texto alternativo ou a legenda, ligada à página. O mesmo cartão aparece. Imagens que só existem na página (`data:`/`blob:`) vão com o conteúdo, até ~4 MB |
| Clique direito na página → *Salvar esta página no symb* | Salva direto, sem abrir nada; o ícone mostra ✓ |
| Clique direito num link → *Salvar link no symb* | Salva o endereço do link sem abrir a página |
| Sem conexão com o app | O salvamento (de páginas, destaques ou imagens) fica numa fila e é reenviado sozinho a cada minuto. O número no ícone mostra quantos estão pendentes; as opções mostram a lista e o botão **Enviar agora** |

<p>
  <img src="docs/screenshots/ext-popup-highlight.png" alt="Popup no modo destaque" width="32%">
  <img src="docs/screenshots/ext-overlay-highlight.png" alt="Cartão depois de salvar um destaque pelo menu" width="66%">
</p>

Para mudar o atalho, use `chrome://extensions/shortcuts`.

### Como a extração funciona

- A extensão lê a página **já aberta no seu navegador**. Por isso pega o texto completo de posts do Substack para assinantes que você pode ler (um servidor buscando a URL só veria o paywall).
- **Metadados:** vêm das tags `og:*` e `twitter:*`, do JSON-LD (autor, data de publicação, editora) e da URL canônica. A canônica é ignorada quando aponta para a página inicial.
- **Texto principal:** extraído com o Mozilla Readability, o mesmo do modo leitura do Firefox.
- **No Substack:** antes da extração, são removidos convites para assinar, botões, rodapé e comentários. Isso vale também para domínios próprios; o Substack é reconhecido pela CDN dele.
- **Páginas que não são artigo** (lojas, buscas, apps): só o link e os metadados são salvos.
- **Artigos gigantes:** o HTML é descartado acima de ~3 MB e fica só o texto. Isso mantém a requisição abaixo do limite da Vercel.
- **Segurança:** o servidor limpa o HTML de novo ao gravar.
- **Destaques:** o contexto é o parágrafo (ou item de lista, citação...) onde está o trecho, com até ~320 caracteres de cada lado, cortado em limite de palavra. Os 64 caracteres antes e depois ficam em `metadata.prefix`/`suffix`, para reencontrar o trecho na página no futuro. Seleções dentro de iframes também funcionam.

### Permissões

| Permissão | Para quê |
|---|---|
| `activeTab` + `scripting` | Ler a aba atual **só quando você pede** (clique, atalho ou menu). A extensão não lê nenhuma página por conta própria |
| `contextMenus` | Itens do clique direito (página, trecho, imagem, link) |
| `storage` | Endereço do app, token (só neste navegador, não sincroniza) e fila offline |
| `alarms` | Reenviar a fila a cada minuto |
| `localhost` | Falar com o app em desenvolvimento |
| Domínio do seu app | Pedido nas opções, só para o endereço que você informar |

### Testes da extensão

Os testes do extrator, da captura de trechos e dos dados enviados rodam no `pnpm test` (páginas de exemplo em `apps/extension/test/fixtures`).

Os testes de ponta a ponta carregam a extensão num Chromium de verdade e salvam páginas, destaques e imagens no app (porta 3101). Como o Chromium de teste não abre menus de contexto nativos, os testes chamam direto a função que trata o clique no menu. Precisam do Supabase local. Primeiro gere os dois builds:

```bash
pnpm --filter @symb/web build
```

```bash
pnpm --filter @symb/extension build
```

Depois rode os testes:

```bash
pnpm --filter @symb/extension e2e
```

## Deploy (Supabase + Vercel)

1. **Supabase**: crie um projeto em supabase.com e aplique o schema. Primeiro ligue a CLI ao projeto:

   ```bash
   npx supabase link
   ```

   Depois envie o schema:

   ```bash
   npx supabase db push
   ```

   A migração também cria o bucket privado `media`, onde ficam as cópias das imagens.

2. **Vercel**: importe o repositório, com **Root Directory = `apps/web`**. Configure:
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY`, de Project Settings → API;
   - `DATABASE_URL`: a string do **Transaction pooler** (porta 6543), em Connect → Connection string;
   - `OWNER_EMAIL`: o seu e-mail;
   - `SITE_URL`: a URL final do app, por exemplo `https://symb.vercel.app`;
   - `CRON_SECRET`: um texto aleatório longo (por exemplo, `openssl rand -hex 32`). A Vercel o usa para chamar a tarefa diária definida em `apps/web/vercel.json` (`/api/cron`, às 6h17 UTC), que tenta de novo as imagens que falharam e, com o provedor OpenAI, indexa os itens pendentes;
   - opcional: `EMBEDDINGS_PROVIDER=openai` e `OPENAI_API_KEY` (veja [Ideias relacionadas](#ideias-relacionadas-e-busca-por-sentido)).
3. **Supabase → Authentication → URL Configuration**:
   - em **Site URL**, coloque a URL do app;
   - em **Redirect URLs**, acrescente `https://SEU-APP/auth/callback`.
4. Entre uma vez no app (isso cria o seu usuário).
5. Em **Authentication → Sign In / Providers**, desligue **Allow new users to sign up**. O app já recusa qualquer outro e-mail; isto fecha também a porta da API do Supabase.
6. **Opcional:** o e-mail padrão do Supabase tem limite baixo de envios por hora. Para não esbarrar nele, configure um SMTP próprio (Resend, Postmark etc.) em Authentication → Emails → SMTP Settings.
