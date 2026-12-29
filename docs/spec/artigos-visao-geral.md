# Artigos e visão geral

> Parte da especificação do Zartic 360°. O [`SPEC.md`](../../SPEC.md) traz o que vale para todos os módulos: atores e escopos (§2), requisitos não funcionais (§4), auditoria (§6), modelo geral de dados (§7), convenções da API (§8.1 a §8.3), cache (§9) e o índice dos módulos.
>
> **Código:** `apps/api/src/modules/articles` e `overview`. **IDs:** RF-70 a RF-79 e RN-80 a RN-89.

## Requisitos funcionais

| ID | Requisito | Status |
|---|---|---|
| RF-70 | Artigos 360: listar e ler os artigos da organização, com leitura autorizada | ✅ |
| RF-71 | Visão geral: agregados da operação conforme as permissões de quem pede, sem devolver registros | ✅ |
| RF-72 | Criar artigo (`articles:edit`) | ✅ |
| RF-73 | Alterar, desativar e reativar artigo, com controle de revisão (`articles:edit`) | ✅ |
| RF-74 | Excluir artigo em definitivo (`articles:edit`) | ✅ |
| RF-75 | Anexar imagens e PDFs a um artigo, na criação ou na edição, e removê-los (`articles:edit`); vê-los na leitura (`articles:view`) | ✅ |

## Regras de negócio

| ID | Regra |
|---|---|
| RN-80 | O `id` do artigo é o endereço `/articles/<id>`: sai do título na criação (minúsculas, sem acento, com hífen, até 60 caracteres; repetido na organização ganha `-2`, `-3`…) e não muda depois, nem com título novo |
| RN-81 | Artigo desativado só existe para quem tem `articles:edit`. Para os demais, some da lista e responde `404` |
| RN-82 | Até 200 artigos por organização, contando os desativados. Acima disso, criar → `422` |
| RN-83 | Organização nova começa com os artigos de `content/articles.json`. Depois disso, o banco é a fonte: mudar o arquivo não altera artigo já gravado |
| RN-84 | Arquivo de artigo: PDF, PNG, JPEG ou WebP, reconhecido pelos primeiros bytes, até 10 MB, e até 10 por artigo. Quem pode ler o artigo pode abrir o arquivo (RN-81) |

As demais regras estão em Contratos e regras.

## Endpoints

| Método e caminho | Escopo | Observações |
|---|---|---|
| `GET /api/articles?status=` ✅ | `articles:view` | → `{ items: Article[] }` (RF-70). `status`: `active` (padrão), `inactive` ou `all`; os dois últimos exigem `articles:edit` (`403`) |
| `GET /api/articles/:id` ✅ | `articles:view` | → `Article`; `404` (RN-81) |
| `POST /api/articles` ✅ | `articles:edit` | `CreateArticleRequest` → `201 Article`; `422` (RN-82) |
| `PATCH /api/articles/:id` ✅ | `articles:edit` | `{ revision, ...campos, active? }` → `Article`; `404`, `409 REVISION_CONFLICT` |
| `DELETE /api/articles/:id` ✅ | `articles:edit` | `204`; `404` |
| `POST /api/articles/:id/files` ✅ | `articles:edit` | `multipart/form-data`, campo `file` → `201 ArticleFile`; `400`, `404`, `413`, `415`, `422`, `503` (RF-75) |
| `GET /api/articles/:id/files/:fileId` ✅ | `articles:view` | Stream do arquivo; `404`, `503` |
| `DELETE /api/articles/:id/files/:fileId` ✅ | `articles:edit` | `204`; `404` |
| `GET /api/overview` ✅ | `home:view` | Só agregados → `Overview` (RF-71) |

## Contratos e regras

`Overview` = `{ generatedAt, customers: { active }, operations: { period, tasks, tickets }, sync: { failed }, processes: { late } | null }`.

`Article` = `{ id, title, category, icon, color: "gold"|"mint"|null, minutes, summary, intro, sections: ({ title, text } | { title, items: string[] })[], files: ArticleFile[], active, revision, createdAt, updatedAt }`.

`ArticleFile` = `{ id, name, mime, sizeBytes, createdAt }`.

**Regras dos artigos (RF-70, RF-72 a RF-75, ADR-019):**
- **Lista:** na ordem de criação, sem paginação (RN-82).
- **Limites:** `title` ≤ 200, `category` ≤ 80, `summary` ≤ 300, `intro` ≤ 1000, `minutes` de 1 a 60, de 1 a 20 seções. Seção com `text` ≤ 2000 ou de 1 a 20 `items` ≤ 500 cada. Texto puro: a tela não interpreta HTML. Campo desconhecido, inclusive `id`, → `400`.
- **Criar:** sem `icon`, `book`; sem `color`, `null`; sem `active`, ativo.
- **Alterar:** só mudam os campos enviados, e `sections` substitui a lista inteira. `active: false` desativa e `active: true` reativa. Sem mudança real, nada é gravado, a `revision` não muda e não há auditoria.
- **Excluir:** definitivo, de artigo ativo ou desativado, sem corpo e sem `revision`. A auditoria não guarda a introdução nem as seções, então o texto não é recuperável por ela: para tirar do ar sem perder, desative.
- **Arquivos (RF-75, RN-84):** envio, download e nome seguem as regras dos anexos de Processos (`docs/spec/processos.md`), com o mesmo código (`shared/files.ts` e `infra/http/upload.ts`).
  - Ordem das recusas: `404` → vazio `400` → acima de 10 MB `413` → tipo `415` → artigo com 10 arquivos `422`. Até 30 envios por minuto por IP.
  - A chave é `articles/<org>/<artigo>/<fileId>`, só com IDs do servidor. O arquivo é gravado antes do registro; se o registro falhar, o arquivo é apagado.
  - Anexar e remover não mudam a `revision`. Excluir o artigo exclui os arquivos dele. Arquivo que não pôde ser apagado do disco fica no log (`article_file_object_delete_failed`).
  - Na tela, os arquivos escolhidos ou tirados só valem ao salvar. O texto é salvo primeiro; se um arquivo falhar, a janela continua aberta com o que falta, e salvar de novo não cria outro artigo.
  - Na leitura, as imagens aparecem no fim do texto e os PDFs são baixados: a CSP não permite abri-los dentro da página.
- **Tela (`/articles`):** com `articles:edit`, a lista ganha o filtro de situação (Ativos, Desativados, Todos) e "Novo artigo", e o artigo aberto ganha "Editar", "Desativar" ou "Reativar" e "Excluir", com confirmação. Numa seção em lista, cada linha é um passo. No `409`, "Recarregar" reaplica o rascunho sobre a versão atual. Fechar o formulário com texto não salvo pede confirmação.

**Regras da visão geral (B09):**
- **Visão geral (RF-71):** só para usuários (`home:view`). Só números, nunca registros, nomes ou ids:
  - `customers.active`: clientes com `active = true`;
  - `operations`: tarefas e chamados com `source_period` = competência atual (`period`, no fuso `AUVO_TIMEZONE`);
  - `sync.failed`: pares (recurso, competência) cuja última sincronização falhou (`sync_state.status = failed`);
  - `processes.late`: processos com ao menos uma etapa não "Concluída" e com prazo vencido (regra "Atrasado" da versão Sites). Prazo fora do formato ISO-8601 UTC gravado pela API (`toISOString()`) não conta e não derruba a consulta. `null` sem `processes:view`; os do setor "DP e RH" só entram com `peopleProcesses:view` (RN-47).
- **Consulta:** uma só, com uma contagem por indicador, todas filtradas pela organização. O `EXPLAIN` (teste de integração) confere que cada tabela é lida por um índice que começa por `organization_id` (`ix_customers__organization_id_name`/`uq_customers__organization_id_id`, `ix_operations__organization_id_source_period`/`uq_operations__…`, `pk_sync_state`, `ix_process_runs__organization_id_sector`/`uq_process_runs__…`), com a organização na condição do índice e sem varredura completa. Nenhum índice novo.
- **Cache:** `overview:v1:{orgId}` guarda os agregados da organização inteira por 60 s; cada resposta filtra pelos escopos de quem pede. `generatedAt` diz quando os números foram calculados. Processos atrasados mudam com o relógio e com as etapas (B07) sem invalidação: valem pelo TTL.

## Modelo de dados

| Tabela | Colunas principais | Restrições/índices |
|---|---|---|
| `articles` | `id`, `organization_id`, `slug` (o `id` da API), `title`, `category`, `icon`, `color?`, `minutes`, `summary`, `intro`, `sections` jsonb, `active`, `revision`, timestamps | `pk_articles`; `fk_articles__organization_id` (restrict); `uq_articles__organization_id_slug`; `uq_articles__organization_id_id`; `ck_articles__slug`; `ck_articles__color`; `ck_articles__minutes` |
| `article_files` | `id`, `organization_id`, `article_id`, `object_key`, `name`, `mime`, `size_bytes`, `uploaded_by?`, `created_at` | `pk_article_files`; `fk_article_files__organization_id`; `fk_article_files__organization_id_article_id` (cascade); `fk_article_files__organization_id_uploaded_by` (set null); `ck_article_files__size`; `ck_article_files__mime` |

A migration 0009 cria a tabela e copia os 8 artigos do arquivo para cada organização existente; a 0010 cria `article_files`. A visão geral não tem tabela própria: só lê `customers`, `operations`, `sync_state` e `process_runs`.

## Auditoria

| Ação | Quando |
|---|---|
| `article.created` | RF-72; `after` com título, categoria, ícone, cor, minutos, resumo e situação |
| `article.updated` | RF-73: só os campos que mudaram; introdução ou seções entram como `textChanged: true`, sem o texto |
| `article.activated` · `article.deactivated` | RF-73: mudança de `active` |
| `article.deleted` | RF-74; `before` com os mesmos campos da criação e o número de arquivos |
| `article.file_uploaded` · `article.file_deleted` | RF-75; `articleId`, `name`, `mime`, `sizeBytes`. `entityType` = `article_file` |

Nas demais, `entityType` = `article` e `entityId` = o `id` da API. A visão geral é só leitura e não audita.

## Cache

Os artigos não usam cache: cada leitura vai ao banco.

| Chave | Conteúdo | TTL | Invalidação |
|---|---|---|---|
| `overview:v1:{orgId}` | agregados da visão geral da organização, sem filtro por escopo (cada resposta filtra) | 60 s | Cadastro e importação de clientes; fim da sync, com sucesso ou falha. Processos: só o TTL |
