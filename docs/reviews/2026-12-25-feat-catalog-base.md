# Revisão independente: branch `feat/catalog-base` (B12, ADR-020)

**Commit revisado:** `53d219b768e1cee3803d2a60d28f2a4a8248de13` ("feat(catalog): reject unknown body ids with 400 and check CNPJ digits"). Diff `git diff origin/Developer...HEAD`, com a `Developer` em `2f739ad`: 5 commits, 60 arquivos.

**Área sensível:** autorização (`DEVELOPER.md` §7.3, item 4). Módulos novos `catalog` e `projects` na matriz de permissões e migration de dados em `users.permissions`.

**Sessão:** nova, sem o histórico da conversa que escreveu o código.

## Resultado

- **Nenhum achado de gravidade alta.** Ninguém ganha acesso com a migration, e não achei falha de isolamento entre organizações.
- **Um achado médio, a corrigir antes do PR:** a migration 0012 não é compatível com a versão anterior da API, e a API nova não aceita usuário sem as chaves novas. Isso afeta o deploy e o rollback.
- **Dois achados baixos:** o teto de 100 categorias pode ser ultrapassado por criações simultâneas, e um nome com muitos acentos trava a paginação.
- Três notas, sem ação obrigatória.

## Achados

### 1. Matriz de permissões incompatível entre a versão anterior e a nova (média)

**Onde:** `apps/api/migrations/0012_catalog_projects_permissions.sql:6` e `apps/api/src/modules/access/permissions.ts` (`permissionLevelsSchema`), usado nas respostas em `auth.schemas.ts:42` e `users.schemas.ts:17`.

O schema de resposta exige exatamente os módulos que a versão conhece: chave a mais ou a menos vira `500`. O service devolve `users.permissions` como está gravado.

**a) API anterior com o banco novo.** Rodei o código da `Developer` e apliquei nele as migrations 0011 e 0012:

| Chamada | Antes | Depois da 0011 | Depois da 0012 |
|---|---|---|---|
| Login de um membro | 200 | 200 | **500** |
| Renovação da sessão de um membro | 200 | 200 | **500** |
| `GET /api/admin/users` (proprietário) | 200 | 200 | **500** |
| `GET /api/auth/me` e `GET /api/customers` (membro) | 200 | 200 | 200 |

- **No deploy:** o `deploy.sh` migra com a API anterior no ar, então o erro vale até a troca.
- **No rollback:** o erro fica. O `DEVELOPER.md` §7.4 e o `deploy.sh` prometem que as migrations são compatíveis com a versão anterior.
- **Atenuante:** no login e na renovação, o `500` leva os cookies novos, e o `/me` responde. O proprietário não é afetado no login, porque a matriz dele sai do papel.

**b) API nova com usuário sem as chaves.** Tirei `catalog` e `projects` de um usuário e chamei `GET /api/admin/users`: **500 na lista inteira**. Um convite feito pela API anterior entre a migration e a troca, ou durante um rollback, grava a matriz sem as chaves. A 0012 não roda de novo, então a tela de usuários fica quebrada até alguém corrigir o banco.

**Efeito:** indisponibilidade, não acesso indevido. `scopesFromMatrix` trata chave ausente como sem acesso.

**Sugestão:**
1. Normalizar a matriz na leitura: chave ausente vira `none`, chave desconhecida é ignorada. Resolve (b) e protege os próximos módulos.
2. Para (a), a versão anterior já está publicada. Escolher entre:
   - tirar a 0012, já que a leitura normalizada dá o mesmo resultado. O rollback ainda falha para quem tiver a matriz regravada pela versão nova, e a especificação §2 e o prompt B12 pedem a migration, então a mudança é decisão do mantenedor;
   - manter a 0012 e pôr no procedimento de rollback o `UPDATE` que já está no comentário dela.
3. Teste: usuário sem as chaves novas, e com uma chave desconhecida, faz login e aparece na lista.

A correção mexe na área sensível, então pede nova revisão do commit.

### 2. O teto de 100 categorias não vale para criações simultâneas (baixa)

**Onde:** `apps/api/src/modules/catalog/catalog.service.ts:173-174` (`createCategory`).

O service conta e depois insere, sem trava. Num PostgreSQL 16 real, com 99 categorias e 10 criações ao mesmo tempo, em três rodadas: totais de **106, 109 e 109**. O PGlite da suíte tem uma conexão só e não mostra a corrida.

**Efeito:** a RN-108 é furada, e a lista sem paginação passa de 100. Só quem tem `catalog:edit` consegue, e o excesso é pequeno.

**Sugestão:** `pg_advisory_xact_lock` por organização antes da contagem, como em `operations.repository.ts:318`. Ou aceitar e registrar o limite como aproximado na RN-108.

### 3. Nome com muitos acentos gera um cursor que a própria API recusa (baixa)

**Onde:** `apps/api/src/modules/catalog/catalog.service.ts:217` (chave `name` no cursor) e `apps/api/src/shared/pagination.ts:6` (`max(512)`).

O cursor leva o nome inteiro em base64. Com um nome de produto de 250 letras acentuadas, o `nextCursor` saiu com 723 caracteres, e a página seguinte respondeu `400`. Com um terço de acentos em 249 caracteres, saiu com 503, ainda aceito.

**Quando acontece:** o último item da página tem nome perto do limite e muito texto fora do ASCII. É raro em português, mas a importação (B13) vai trazer nomes de terceiros. A listagem para ali, e os produtos seguintes só aparecem com filtro ou outro `limit`.

**Sugestão:** aumentar o limite do cursor (2.048 cobre os nomes de 250) e testar com o nome no tamanho máximo.

## Notas (sem ação obrigatória)

1. **Caractere nulo (`\u0000`) em texto ou busca → 500** em vez de 400, no catálogo. Já acontece em `GET /api/customers?q=a%00`, então não nasceu aqui. Vale uma tarefa própria: tratar o SQLSTATE correspondente em `pg-errors.ts` ou recusar no Zod.
2. **CNPJ só com pontuação** (`"..."`) é gravado como vazio, sem erro (`catalog.schemas.ts:25`). Num `PATCH`, apaga o CNPJ existente. O 400 seria mais claro.
3. **RN-109 com categoria principal inexistente:** o erro sai em `body.categoryIds`, não em `body.primaryCategoryId`. É o que a especificação descreve em "Regras detalhadas". A F09 deve saber disso para marcar o campo certo.

## O que foi conferido

- **Rotas:** as 12 declaram `can('catalog:view')` ou `can('catalog:edit')`. Os testes cobrem 401, 403 e CSRF em cada uma. `projects:edit` não abre o catálogo.
- **Isolamento:** todas as consultas de `catalog.repository.ts` filtram `organization_id`, inclusive os `exists`, os `join` e os `update`. Id de outra organização dá 404 no caminho e 400 no corpo, com a mesma resposta do inexistente.
- **Migration 0011:** FKs compostas, com `ON DELETE SET NULL ("changed_by")`, índices para cada FK, checks e nomes no padrão. A API anterior funciona com ela.
- **Migration 0012, quanto a acesso:** grava `none`, mantém chave já existente e não muda `permission_version`.
- **Concorrência:** no PostgreSQL real, 5 mudanças simultâneas de preço deram 1 gravação, 4 `REVISION_CONFLICT` e uma só linha nova no histórico.
- **Transação e auditoria:** cada escrita e seu evento ficam na mesma transação. Sem mudança real, nada é gravado.
- **Dinheiro:** conversão só com texto e inteiros, sem arredondamento.
- **CNPJ:** dígitos conferidos nos dois formatos, com os exemplos conhecidos. Aceita minúsculas e pontuação.
- **Busca:** `%` e `_` são literais. Parte do CNPJ alfanumérico é achada com pontuação.
- **Contratos:** o `openapi.json` só ganhou caminhos. Nenhum existente mudou, e os únicos schemas alterados são os que listam módulos ou escopos. `schema.d.ts` gerado de novo sai idêntico.
- **Front:** módulos, perfis e rótulos iguais aos da API. Todas as ações novas de auditoria têm rótulo.
- **ADR-020:** versão, data e licença das cinco bibliotecas conferem com o registro do npm. Refiz a auditoria com `npm audit`: 93 pacotes, nenhuma falha. As quatro condições do mantenedor estão no texto, e o índice está atualizado.
- **Painel e fragmento do changelog:** batem com o código. O `pg_trgm` está como pendência.

## Comandos rodados

| Comando | Resultado |
|---|---|
| API: `typecheck`, `lint` e `db:check` | ok |
| API: `test` | ok: 86 arquivos, 1036 passaram, 8 pulados |
| Front: `typecheck` e `lint` | ok |
| Front: `test` | ok: 49 arquivos, 491 testes |
| Busca nas linhas novas por `console.`, `TODO`, `any`, `eslint-disable` e `ts-expect` | nada |

**Sondas:** testes temporários no repositório, já apagados, e uma cópia da `Developer` fora dele, para o achado 1. O PostgreSQL 16 real foi um contêiner próprio, já removido. Nenhum arquivo versionado foi alterado.

## Checklist do `AGENTS.md` §6

**Build e qualidade**
- [x] `typecheck`, `lint` e `test` verdes
- [x] Sem `console.log`, `any` injustificado ou `TODO`

**Segurança**
- [x] `config.access` com o menor escopo em toda rota nova
- [x] Toda consulta filtra por `organization_id`
- [x] Nenhum segredo em resposta, log, auditoria, URL ou teste
- [x] Entradas validadas por Zod, com limites de tamanho

**Banco**
- [ ] Migration gerada, revisada e reversível: o caminho de volta está nos comentários, mas a 0012 não é compatível com a versão anterior (achado 1)
- [x] Nomes de constraints e índices no padrão, FKs indexadas
- [x] Escritas em transação, com a auditoria junto

**Contratos e documentação**
- [x] Schemas de resposta declarados, com escopos e erros no OpenAPI
- [x] Especificação atualizada, com fragmento do changelog
- [x] ADR novo (020) e nenhum ADR aceito alterado
- N/A `.env.example`: nenhuma variável nova

**Operação**
- [x] Ações sensíveis auditadas
- N/A métricas e logs de falha externa: sem integração nova
- N/A cache: nada novo em cache

## Fora da revisão

- **E2E:** não rodado, porque outra execução usava as portas.
- **Deploy e rollback reais:** o achado 1 foi reproduzido com a API da `Developer` sobre PGlite, não com o `deploy.sh`. O efeito na tela de login também não foi visto num navegador.
- **ADR-020:** não conferi os tamanhos de imagem, os downloads nem cada aviso de segurança citado sobre as alternativas.
- **Build da imagem Docker, do front e orçamento de bundle:** não rodados.
- **Partes só especificadas** (importação, projetos, fotos e exportação): li a especificação, sem código para conferir. Os prompts B13 a B16 e F09 a F12 não foram revisados a fundo.
- **Desempenho da busca com catálogo grande:** não medido.

## Resposta do autor

| Item | Situação |
|---|---|
| Achado 1 (média) | Corrigido. A matriz é normalizada na leitura (`storedPermissions`, em `access/permissions.ts`): módulo ausente vira `none`, desconhecido some. A 0012 fica, como pede a especificação §2. O passo de rollback está no `DEVELOPER.md` §7.4, com o `UPDATE` testado no PostgreSQL 16. A versão anterior já publicada não muda: entre a migration e a troca da API, o login de quem não é proprietário ainda pode dar 500, e o texto manda atualizar fora do horário de uso |
| Achado 2 (baixa) | Corrigido com `pg_advisory_xact_lock` por organização. No PostgreSQL 16, com 99 categorias e 10 criações simultâneas: 1 criada e 9 recusadas, total 100, em 3 rodadas |
| Achado 3 (baixa) | Corrigido: o cursor aceita até 2.048 caracteres, com teste de nome de 250 letras acentuadas |
| Nota 1 (`\u0000`) | Registrada no painel, seção 3 "Futuro": vale para todos os módulos |
| Nota 2 (CNPJ só com pontuação) | Corrigida: agora é 400 |
| Nota 3 (campo da categoria principal) | Mantida, como está na especificação |

A correção do achado 1 mexe na área sensível. Outra sessão nova revisa esse commit em `2026-12-25-feat-catalog-base-correcao.md`.
