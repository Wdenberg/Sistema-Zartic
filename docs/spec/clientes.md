# Clientes

> Parte da especificação do Zartic 360°. O [`SPEC.md`](../../SPEC.md) traz o que vale para todos os módulos: atores e escopos (§2), requisitos não funcionais (§4), auditoria (§6), modelo geral de dados (§7), convenções da API (§8.1 a §8.3), cache (§9) e o índice dos módulos.
>
> **Código:** `apps/api/src/modules/customers`. **IDs:** RF-20 a RF-29; RN-20 e RN-21, e as novas em RN-60 a RN-69.

## Requisitos funcionais

| ID | Requisito | Status |
|---|---|---|
| RF-20 | Listar clientes com busca por nome, documento, cidade ou ID de origem, filtro `active` e paginação | ✅ |
| RF-21 | Cadastrar cliente manual | ✅ |
| RF-22 | Importar de 1 a 1000 clientes por CSV ou Auvo, com atualização (upsert) por `source`+`sourceId` | ✅ |
| RF-23 | Pré-visualizar os clientes do Auvo antes de importar (somente leitura) | ✅ |

O RF-23 é atendido pela rota `POST /api/integrations/auvo/customers-preview`, especificada em [Auvo e atendimentos](auvo-atendimentos.md).

## Regras de negócio

| ID | Regra |
|---|---|
| RN-20 | Importação: 1 a 1000 clientes; todo cliente precisa de nome; `csv` e `auvo` exigem `sourceId`; IDs repetidos no lote rejeitam o lote inteiro |
| RN-21 | Upsert por (`organization_id`, `source`, `source_id`). CNPJ igual **não** mescla unidades |

## Endpoints

| Método e caminho | Escopo | Observações |
|---|---|---|
| `GET /api/customers` ✅ | `customers:view` ∨ `reports:view` | `?q&active&limit&cursor` → `{ items: Customer[], nextCursor }` |
| `POST /api/customers` ✅ | `customers:edit` | Cadastro manual → 201 `Customer` |
| `POST /api/customers/import` ✅ | `customers:edit` | `{ source: "csv"\|"auvo", customers: [...] }` (RN-20/21) → 200 `{ created, updated, total }` |

## Contratos e regras

`Customer` = `{ id, source: "manual"|"csv"|"auvo", sourceId, name, document, active, address, city, contact, email, phone, attributes, revision, createdAt, updatedAt }`. Campos de texto sem valor vêm `null`; `document` sem valor vem `""`.
**Regras de clientes (B03):**
- **Campos e limites** (os mesmos da versão Sites):
  - `name` até 250 caracteres, `document` até 30, `sourceId` até 80; `address`, `city`, `contact`, `email` e `phone` até 250 cada;
  - `attributes` guarda o que não tem coluna própria (ex.: `externalId` do Auvo): até 20 chaves (≤ 60 caracteres), valores de texto até 250.
  - Os textos são aparados, e texto vazio fica sem valor. Texto acima do limite → `400` com o campo em `details.fields`; a versão Sites cortava em silêncio. `email` e `phone` são texto livre: o Auvo junta vários valores com ", ". `active` ausente = ativo. Campo desconhecido → `400`.
- **Listagem (RF-20):**
  - ordenada por `(name, id)`; `limit` 1–100 (padrão 50); `nextCursor` opaco; cursor adulterado → `400`;
  - `q` (até 120 caracteres), decidido pelo mantenedor em 2026-12-23 (D8): busca parte do nome ou da cidade, sem diferenciar maiúsculas nem acentos ("sao jose" acha "São José"), parte do documento, ou o `sourceId` **igual** a `q` (o ID do Auvo ou o do CSV). `%`, `_` e `\` são literais. O contato fica de fora, por ser nome de pessoa. A mesma busca serve à escolha de cliente em Atendimentos e Relatórios;
  - com 3 dígitos ou mais, `q` também compara só os dígitos do documento ("12345678" acha "12.345.678/0001-90");
  - `active=true|false` filtra. Quem tem só `reports:view` vê a lista completa, como na versão Sites.
- **Cadastro manual (RF-21):** `source = manual`, sem `sourceId` e sem unicidade. Dois cadastros iguais são dois clientes. Auditoria `customer.created`, com `after` = nome, documento, `active` e origem.
- **Importação (RF-22, RN-20/21):**
  - Contagem, nome e `sourceId` são validados no schema, com as mensagens da versão Sites em `details.fields`: "Informe de 1 a 1000 clientes por importação.", "Todo cliente precisa ter nome.", "A importação exige um ID por cliente.".
  - `sourceId` repetido no lote → `400` com a mensagem "A importação contém IDs repetidos. Corrija antes de salvar." e `details` = `{ duplicates: [...] (até 50), duplicateCount }`. Nada é gravado.
  - Upsert por (`organization_id`, `source`, `source_id`), em blocos de até 500 linhas, numa única transação (tudo ou nada). O mesmo `sourceId` em `csv` e em `auvo` gera clientes distintos, e documento igual não mescla.
  - A reimportação substitui nome, documento, `active`, contato e endereço. `attributes` só muda quando o item traz o campo: presente (mesmo `{}`), substitui; ausente, os gravados ficam (D9, decidida pelo mantenedor em 2026-12-23). O CSV não leva `attributes` e ignora colunas desconhecidas; a consulta ao Auvo leva sempre. Cliente idêntico ao gravado não é tocado e não incrementa `revision`. `updated` conta só os que mudaram; `total` = tamanho do lote.
  - Corpo de até 4 MiB nesta rota. Auditoria `customer.imported` com `after` = `{ source, created, updated, total }`, sem a lista de clientes.
- **Cache:** cadastro e importação invalidam `overview:v1:{orgId}` depois do commit. A importação também troca a versão `report-data:v1:{orgId}`, porque pode mudar o nome de um cliente que o relatório pronto mostra.

## Modelo de dados

| Tabela | Colunas principais | Restrições/índices | Origem no D1 |
|---|---|---|---|
| `customers` | `source`, `source_id?`, `name` (250), `document` (30), `active`, contato/endereço (`address`, `city`, `contact`, `phone` até 250; `email` 254), `attributes` jsonb, `revision` | `uq_customers__organization_id_source_source_id` (parcial), `uq_customers__organization_id_id`, `ix_customers__organization_id_name` | `customers.payload` |

## Auditoria

| Ação | Quando |
|---|---|
| `customer.imported` · `customer.created` · `customer.updated` | RF-21/22 |

## Cache

Sem chaves próprias. Cadastro e importação invalidam `overview:v1:{orgId}` ([artigos e visão geral](artigos-visao-geral.md)); a importação troca `report-data:v1:{orgId}` ([relatórios](relatorios.md)).
