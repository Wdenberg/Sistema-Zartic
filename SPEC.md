# SPEC.md — Especificação funcional e técnica · Zartic 360°

> **Spec-Driven Development.** Este documento e os arquivos de módulo em [`docs/spec/`](docs/spec/) são a fonte da verdade do **que** o sistema faz. Código, testes e OpenAPI derivam deles. Mudou um requisito, regra, modelo ou contrato? Atualize o arquivo do módulo (ou este, no que vale para todos os módulos) **no mesmo PR**.
>
> Termos normativos: **DEVE** (obrigatório), **NÃO DEVE** (proibido), **PODE** (opcional).
> Identificadores: `RF-xx` requisito funcional · `RNF-xx` não funcional · `RN-xx` regra de negócio. IDs nunca são reutilizados.
> Status: ✅ implementado · 🔧 em implementação · 📋 especificado (a fazer).

**Versão da spec:** 0.16.0 · **Data:** 2026-12-29 · **Decisões de base:** [ADR-001](docs/ADR/001-stack-e-arquitetura.md)

---

## Módulos

A especificação tem dois níveis. Este arquivo traz o que vale para todos os módulos: visão, atores e escopos, requisitos da plataforma e não funcionais, auditoria, modelo geral de dados, convenções da API, cache, observabilidade, migração e glossário. Cada módulo tem um arquivo em `docs/spec/`, com as mesmas seções: requisitos, regras de negócio, endpoints, contratos e regras detalhadas, modelo de dados, auditoria e cache.

| Módulo | Arquivo | Código (`apps/api/src/modules/`) | RF | RN |
|---|---|---|---|---|
| Identidade: autenticação e administração | [identidade.md](docs/spec/identidade.md) | `auth`, `users`, `service-accounts`, `audit`, `access`, `bootstrap` | RF-01 a RF-19 | RN-01 a RN-19 |
| Clientes | [clientes.md](docs/spec/clientes.md) | `customers` | RF-20 a RF-29 | RN-20 e RN-21; novas em RN-60 a RN-69 |
| Auvo e atendimentos | [auvo-atendimentos.md](docs/spec/auvo-atendimentos.md) | `integrations/auvo`, `operations` | RF-30 a RF-39 | RN-22 a RN-29 |
| Relatórios | [relatorios.md](docs/spec/relatorios.md) | `reports` | RF-40 a RF-49 | RN-30 a RN-39; novas em RN-70 a RN-79 |
| Processos e anexos | [processos.md](docs/spec/processos.md) | `processes` | RF-50 a RF-59 | RN-40 a RN-49 |
| Recrutamento | [recrutamento.md](docs/spec/recrutamento.md) | `recruitment` | RF-60 a RF-69 | RN-50 a RN-59 |
| Artigos e visão geral | [artigos-visao-geral.md](docs/spec/artigos-visao-geral.md) | `articles`, `overview` | RF-70 a RF-79 | RN-80 a RN-89 |
| Catálogo e Projetos | [catalogo-projetos.md](docs/spec/catalogo-projetos.md) | `catalog`, `projects` | RF-100 a RF-199 | RN-100 a RN-199 |
| Plataforma (este arquivo, §3.7 e §4) | — | `app.ts`, `infra/` | RF-90 a RF-99 | RNF-01 em diante |

- **IDs novos:** o próximo número livre da faixa do módulo. IDs nunca são reutilizados. Faixa esgotada: reserve outra faixa livre nesta tabela, no mesmo PR. RNF ficam sempre neste arquivo.
- **Módulo novo:** crie `docs/spec/<módulo>.md` com as mesmas seções dos outros e acrescente uma linha nesta tabela, com faixas livres.

---

## Changelog

> Branches **não** alteram o número de versão nem este changelog. Cada uma descreve a sua mudança num fragmento, `docs/changelog/unreleased/<branch>.md`. Na release para a `main`, os fragmentos viram a próxima versão aqui, a linha "Versão da spec" acima é atualizada e os fragmentos são apagados (regra em `AGENTS.md` §2.4; passo a passo em `DEVELOPER.md` §7.4). Minor: requisito, regra, modelo ou contrato novo ou alterado. Patch: só correção de texto.

### Não lançado
- Nos fragmentos em [`docs/changelog/unreleased/`](docs/changelog/unreleased/), um por branch.

### 0.16.0 · 2026-12-29 · Excel de cotação no modelo da empresa, com senha
- Exportação de projetos (`docs/spec/catalogo-projetos.md`, RF-161, RN-162, RN-163, RN-167 e RN-168): o Excel passa a ser o modelo de cotação da empresa, preenchido e com senha, um arquivo por pacote (Gold ou Premium), com o nome no padrão do modelo. Substitui o "Excel interno", que continua só no histórico.
- Contrato: `POST /api/projects/{id}/exports` aceita `format: 'xlsx'` com `tier` `gold` ou `premium`, e deixa de aceitar `internal`. A auditoria de `project.exported` ganha `format`.
- Categorias: campo novo `quoteBlock`, o bloco da cotação em que os itens entram. Sem ele, o Excel não é gerado.
- Servidor: variáveis novas `QUOTE_TEMPLATE_PATH` e `QUOTE_PASSWORD`, e o modelo em `deploy/templates/cotacao.xlsx`, fora do repositório (ADR-021). Sem eles, só o Excel fica indisponível.

### 0.15.0 · 2026-12-29 · Exclusão em lote no Catálogo
- Catálogo (`docs/spec/catalogo-projetos.md`, RF-113, RN-166): marcar vários ou todos em Produtos, Fornecedores e Categorias e excluir de uma vez. Os que estão em uso ficam, e a tela diz quais. Rotas novas `POST /api/catalog/{products,suppliers,categories}/delete`.
- Categoria pode ser excluída quando não tem produto nem está em projeto (RN-104 ampliada; antes, só desativada). Evento de auditoria novo: `category.deleted`.

### 0.14.0 · 2026-12-29 · Telas em React, buscas, prazo dos chamados, artigos editáveis, Catálogo e Projetos (B12 a B16, F04 a F07, F09 a F12, D1 a D3, D8 a D12)
- Auvo e atendimentos (`docs/spec/auvo-atendimentos.md`), contrato do `Operation`: campo novo `customerName`, o nome do cliente vinculado ou `null` sem vínculo, em `GET /api/operations` e na resposta de `POST /api/operations/{id}/technical-detail`. A tela de Atendimentos em React mostra o cliente de cada linha sem carregar a carteira inteira. Aditivo: nenhum campo saiu, e o `ReportOperation` dos relatórios não mudou.
- Relatórios (`docs/spec/relatorios.md`), decisão D2 do mantenedor: o relatório carrega todo o histórico do cliente, sem limite de meses, como a versão Sites. O cálculo do vínculo das OS deixou de ser quadrático, com o mesmo resultado. O relatório sem cache de um cliente com 3.600 atendimentos caiu de 2,1 s para 0,33 s (p50; `docs/perf/2026-12-15-relatorio-historico.md`).
- Cache do relatório: `report:v2`, com a versão do cliente e a nova versão dos dados da organização (`report-data:v1`), que substitui as versões por competência (`report-period:v1`).
  - TTL de 10 min com o período em curso ou futuro. Com ele encerrado, 24 h ou até o prazo da próxima ação aberta.
  - A versão dos dados é trocada no início e no fim de cada sync (sucesso ou falha), na ficha técnica e na importação de clientes.
  - Corrige o relatório que continuava no cache depois da sync de uma competência anterior ao período, e depois de uma sync que falhava.
- Atendimentos e integrações (`docs/spec/auvo-atendimentos.md`), decisão D3: novo CLI `auvo:ticket-fields`, somente leitura, para descobrir quais campos dos chamados do AuvoDesk trazem a prioridade, o primeiro atendimento e o encerramento.
  - Lê uma amostra dos chamados de uma competência com a credencial gravada, incluindo interações, mudanças de situação e campos personalizados, e imprime a estrutura dos campos, com a contagem de `true` e `false`.
  - Textos e números só aparecem em campos de opção, como prioridade, situação, tipo e SLA, e nos rótulos dos campos personalizados, e só os repetidos em 3 chamados ou mais. Os outros campos mostram só tipos, preenchimento, formato das datas e contagem de `true`/`false`.
  - A RN-27 não muda: os chamados continuam "A conferir" até o mapeamento ser decidido.
- Relatórios (`docs/spec/relatorios.md`): o `Report` traz `customer.address` e `customer.city`, do cadastro do cliente (ou `null`), para a identificação do relatório impresso, como na versão Sites. Mudança aditiva de contrato.
- Cache do relatório: a chave passa a `report:v3`, porque um relatório guardado na `v2`, sem esses campos, não passaria no schema da resposta.
- Front (F04 de `artigos-visao-geral`, a última): Visão geral em React em `/` e Artigos 360 em `/articles`, com o artigo aberto em `/articles/<id>`.
  - A Visão geral mostra só os agregados de `GET /api/overview` (RF-71). A lista "Atendimentos em destaque" e as contagens que a versão Sites montava a partir dos registros saíram; cada indicador leva à área dele quando o usuário a vê.
  - A busca dos artigos é feita na tela, sobre o catálogo fixo da API, e não vai para a URL.
  - Os endereços antigos `/#/<módulo>` e `/#/home` continuam redirecionando. Sem `home:view`, `/` leva à primeira área liberada.
- Fim do legado (ADR-013 §2.13): saíram `internal.js`, `core.js`, `icons.js`, o `LegacyHost`, as pontes `window.ZarticApi`, `window.ZarticSession` e `window.ZarticLegacyMount` e os testes `node --test` dos scripts legados. O ESLint recusa `window.Zartic*`, e um teste confere o `index.html` e `public/`.
- Nenhuma mudança de requisito, regra ou contrato da API.
- Processos (`docs/spec/processos.md`): `GET /api/processes/summary` (RF-53), com `processes:view`. Devolve só agregados (processos iniciados, etapas abertas, sem responsável elegível, vencidas e concluídas, a pontualidade contra o prazo original e as horas), calculados no banco e sem os processos de DP para quem não tem `peopleProcesses:view` (RN-47). Mudança aditiva de contrato. Substitui as contas que a versão Sites fazia no navegador sobre a base inteira.
- Front (F04 de `processos`): Processos e prazos em React em `/processes`, com `/#/processes` redirecionado e o `processes.js` legado apagado. A busca livre e o filtro de situação da lista de processos saíram (decisão D11 no painel).
- Recrutamento (`docs/spec/recrutamento.md`): a triagem passou para a API (RF-62 a RF-64, RN-54), com mudança aditiva de contrato:
  - `GET /api/recruitment/candidates`, com seleção, etapa, base e critério de distância, na ordem da versão Sites (distância, pontuação, nome) calculada no banco e cursor por posição;
  - `GET /api/recruitment/candidates/summary` (contadores) e `GET /api/recruitment/candidates/export.csv` (até 2000 linhas, auditado em `recruitment.candidates_exported`);
  - `GET /api/recruitment/candidates/{id}`, `GET /api/recruitment/assessments` (por vaga) e `GET /api/recruitment/assessments/{id}`.
  - Substitui as contas que a versão Sites fazia no navegador sobre a base inteira.
- Front (F04 de `recrutamento`): Recrutamento em React em `/recruitment`, com `/#/recruitment` redirecionado e `recruitment.js` e `recruitment-questionnaires.js` apagados.
  - A busca livre por nome, bairro, resumo e e-mail saiu (decisão D12 no painel).
  - O envio do lote de currículos pelo usuário saiu: só o robô importa candidatos (RN-53).
  - A tela ganhou o cadastro manual de candidato, que a API já tinha.
- Atendimentos (`docs/spec/auvo-atendimentos.md`, RF-35, D10): `GET /api/operations` aceita `q` (até 120 caracteres), aditivo.
  - `q` casa o número exato da OS ou do chamado, ou parte do responsável ou do nome do cliente, sem diferenciar maiúsculas nem acentos; o título fica de fora.
  - Coluna nova `operations.owner` (migration `0007_operations_owner`, aceita pelo mantenedor), preenchida pela sincronização e pela migração do D1; a migration copiou o responsável do `payload` dos atendimentos já gravados.
  - O responsável do chamado passa a vir de `userResponsableName`, o campo do AuvoDesk (antes, todo chamado ficava "Não informado"). Os chamados já gravados se corrigem na próxima sincronização de cada competência.
- Logs (`SPEC.md` §10): a requisição entra no log sem a query string, para a busca não registrar nome de pessoa.
- Front: campo de busca em Atendimentos (`/records`), enviado à API depois de uma pausa e fora da URL.
- Front, XSS e CSP (F05, RNF-15 novo, ADR-013 §2.7 com a errata E4):
  - o Caddy manda nas respostas do front a CSP `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https: data:; font-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`, sem `'unsafe-inline'` nem `'unsafe-eval'`. O texto mora em `apps/web/csp.ts`, e um teste confere que o `deploy/Caddyfile` é igual;
  - o E2E roda contra o build (`vite preview`) com essa política e reprova qualquer violação. Esse é o modo de teste da política, no lugar de um período de *Report-Only* em produção (decisão do mantenedor, errata E4);
  - DM Sans e Manrope servidas pelo próprio app (woff2, licença OFL), sem o Google Fonts;
  - os questionários estáticos carregam scripts e estilos de arquivos. O financeiro (FIN-2) guarda o rascunho só no `sessionStorage` da aba e apaga o que a versão anterior deixava no `localStorage` (`docs/spec/recrutamento.md`);
  - o ESLint recusa `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `new Function`, URL `javascript:` e `dangerouslySetInnerHTML`.
- Front, E2E e acessibilidade (F07, ADR-013 §2.8):
  - **renovação da sessão entre abas (§8.2, passo 4):** depois do `409 refresh_race`, o front espera o cookie CSRF mudar, até 2 s, antes de repetir a chamada. Antes, repetia na hora e podia levar um `401` se os cookies novos da outra aba ainda não tivessem chegado. Se o cookie some na espera, a sessão acabou;
  - cores de texto do front trocadas pelos tons do `apps/web/design.md` com contraste de 4,5:1 (AA). Sem mudança de layout;
  - job `e2e` na CI: Playwright com PostgreSQL, Redis e Auvo simulado, sessão em Chromium, Firefox e WebKit, e axe sem violação *serious* ou *critical*.
- Front e API, correções da revisão da F07:
  - a espera de até 2 s depois do `409 refresh_race` (§8.2, passo 4) conta pelo relógio. Numa aba oculta, em que o navegador atrasa os timers, ela pode passar do limite em até um timer, mas não se acumula mais;
  - a descrição de `POST /api/auth/refresh` no OpenAPI manda esperar o cookie CSRF mudar antes de repetir. Sem mudança de contrato.
- Clientes (`docs/spec/clientes.md`, RF-20, D8): a busca `q` de `GET /api/customers` também acha o ID de origem exato (o do Auvo ou o do CSV) e parte da cidade, e ignora acentos no nome e na cidade. O contato fica de fora, por ser nome de pessoa. Sem mudança no formato da resposta nem no banco.
- Front: os campos de busca de cliente em Clientes, Atendimentos e Relatórios dizem o que procuram.
- Clientes (`docs/spec/clientes.md`, RF-22, D9): a importação só troca `attributes` quando o item traz o campo. Reimportar por CSV com `auvo_id` um cliente que veio do Auvo não apaga mais o `externalId`. O CSV continua ignorando colunas desconhecidas.
- Consulta de clientes do Auvo (`docs/spec/auvo-atendimentos.md`, RF-23): cada cliente traz sempre `attributes`, vazio quando não há `externalId`, para a importação limpar um valor removido no Auvo.
- Recrutamento (`docs/spec/recrutamento.md`, RF-65, D12): rota nova `POST /api/recruitment/candidates/search`, só de leitura, com `recruitment:view`. Busca por parte do nome, do local, do resumo ou do e-mail, sem diferenciar maiúsculas nem acentos, com os filtros e a ordem da triagem. O texto vai no corpo, porque é dado pessoal e não pode ir para a URL. Sem mudança no banco.
- Front: campo "Buscar candidato" na triagem. O CSV e os contadores seguem os filtros, sem a busca, e a tela avisa.
- Processos (`docs/spec/processos.md`, RF-54, D11): `GET /api/processes` aceita `q` (parte do título, da referência ou do modelo, sem diferenciar maiúsculas nem acentos) e `situation` (`late`, `attention`, `on_track`, `completed`, `unassigned`), aditivos. Processos de DP continuam fora para quem não os vê (RN-47). Sem mudança no banco.
- Front: busca e filtro de situação em "Em acompanhamento". A situação fica na URL; o texto da busca, não.
- Sincronização de chamados (`docs/spec/auvo-atendimentos.md`, RF-31, D3): a situação vem de `statusDescription` e as OS vinculadas de `taskIds`, os campos do AuvoDesk. Antes, os dois ficavam vazios. Os chamados já gravados se corrigem ao sincronizar a competência de novo, e o relatório passa a ligar a OS ao chamado também por essa lista (RN-38). O prazo dos chamados continua "A conferir".
- Prazo dos chamados (`docs/spec/auvo-atendimentos.md`, RF-35, RN-27, decisão D3): etapa, encerramento, prioridade, primeiro atendimento (check-in mais cedo entre as OS ligadas) e prazo pela RN-35 (Alta = 4 h de expediente; demais = 48 h). `Operation` e `ReportOperation` ganham `stage`; `GET /api/operations` ganha `situation` (`open`, `late`, `closed`). Migration 0008, só com colunas novas; os chamados já gravados ganham os valores ao sincronizar a competência de novo.
- Relatório (`docs/spec/relatorios.md`): chamado encerrado ou cancelado deixa de aparecer nos períodos seguintes. O primeiro atendimento e o prazo automáticos não entram no relatório (RN-31).
- Atendimentos (`docs/spec/auvo-atendimentos.md`, RF-35): `GET /api/operations` devolve `total`, a quantidade do filtro em todas as páginas (só na primeira página), e a tela o mostra acima da lista.
- OS sem chamado: o `ticketId` 0 do Auvo vira `null`, inclusive nos atendimentos já gravados. A janela mostrava "Chamado vinculado 0".
- Migração do D1 (`SPEC.md` §11): não se aplica à entrada em produção, porque a versão Sites nunca foi usada. As regras ficam como descrição do CLI `import:d1`, que continua no repositório sem uso.
- Relatórios (`docs/spec/relatorios.md`, RN-70 nova, RF-43, RNF-11): texto copiado da ficha Auvo sem conferência não sai mais no CSV nem na impressão/PDF; aparece "A conferir na ficha". Na tela nada muda. Decisão D1 do mantenedor (2026-12-23).
- Artigos 360 (`docs/spec/artigos-visao-geral.md`, RF-70, RF-72 a RF-74, RN-80 a RN-83, ADR-019): os artigos passam do arquivo para o banco, por organização, com criar, alterar, desativar, reativar e excluir na API.
  - `articles` vira módulo editável, com o escopo novo `articles:edit` (RN-05). Quem já tem conta continua no nível que tinha; o proprietário edita desde já, e os perfis Administrador e Gestor passam a sugerir edição.
  - `Article` ganha `active`, `revision`, `createdAt` e `updatedAt` (aditivo). `GET /api/articles` continua devolvendo só os ativos.
  - Migration 0009: cria a tabela `articles` e copia os 8 artigos para cada organização existente, com os mesmos endereços.
- Artigos 360 (`docs/spec/artigos-visao-geral.md`, RF-72 a RF-74): tela para criar, editar, desativar, reativar e excluir artigos em `/articles`, para quem tem `articles:edit`. Quem só lê continua com a mesma tela.
- Imagens e PDFs nos artigos (RF-75, RN-84): até 10 por artigo, de até 10 MB, ao criar ou editar. As imagens aparecem na leitura e os PDFs são baixados.
  - Rotas novas `POST /api/articles/:id/files` e `GET`/`DELETE /api/articles/:id/files/:fileId`; `Article` ganha `files`.
  - Migration 0010: tabela `article_files`. O teste de restauração confere também esses arquivos.
  - O código de envio e download de Processos passou a ser compartilhado (`shared/files.ts` e `infra/http/upload.ts`), sem mudança nas rotas de Processos.
  - Linha de base do bundle do módulo: de 2,33 para 8,6 KiB, decisão do mantenedor.
  - `Field` (campo de formulário) saiu de Recrutamento para `components/`, para os dois módulos usarem.
- Catálogo e Projetos (`docs/spec/catalogo-projetos.md`): especificação da feature nova (CFTV/INFRA), com RF-100 a RF-199 e RN-100 a RN-199, e primeira parte da API, em `/api/catalog`.
  - Fornecedores, categorias, produtos e ofertas (RF-101 a RF-105): criar, alterar e desativar.
  - Histórico de preços por oferta (RF-106), gravado na mesma transação da mudança (RN-106). Preços em centavos inteiros na API (RN-105).
  - Cada organização, nova ou existente, começa com as categorias CFTV e INFRA. O limite é de 100 categorias (RN-108).
  - CNPJ do fornecedor com os dígitos verificadores conferidos, inclusive no formato alfanumérico.
  - Id de categoria ou fornecedor inexistente, ou de outra organização, no corpo → 400 com o campo (RN-109).
- Permissões (`SPEC.md` §2.1): módulos novos `catalog` e `projects`. A migration grava `none` para todos os usuários existentes, então ninguém ganha acesso até o administrador conceder. O proprietário tem os dois. Aparecem na tela de usuários e nos perfis prontos: Administrador com edição nos dois, Gestor com consulta ao catálogo e edição de projetos, os demais sem acesso.
- Trilha de auditoria: rótulos em português para os eventos do catálogo.
- ADR-020: bibliotecas para planilhas, imagens e PDF.
- Projetos (`docs/spec/catalogo-projetos.md`, RF-120 a RF-127, RN-120 a RN-133): API em `/api/projects`.
  - Número anual por organização (`2026-001`), sem repetir nem reaproveitar.
  - Dados do cliente e itens numa gravação só, com `revision`, até 500 itens. Totais Gold e Premium calculados pelo banco.
  - Preço, nome, categoria e fornecedor congelados na inclusão: reajuste no catálogo não altera projeto salvo. Atualizar preços é uma ação à parte e mantém os preços editados.
  - Busca de produtos para o projeto, com a oferta mais barata indicada, sem exigir acesso ao catálogo.
  - Finalizar, reabrir com justificativa, arquivar e apagar rascunho.
- Trilha de auditoria: rótulos em português para os eventos de projetos.
- Importação de planilha de preços por fornecedor (`docs/spec/catalogo-projetos.md`, RF-107 a RF-109, RN-110 a RN-117), em `/api/catalog`.
  - Lê `.xlsx` e `.csv` (UTF-8 ou Windows-1252), até 5 MB e 5.000 linhas, com o cabeçalho em qualquer das primeiras linhas.
  - Pré-visualização sem gravar no catálogo: ofertas novas, produtos novos com sugestões por nome, preços alterados, erros e ofertas ausentes.
  - Aplicação tudo ou nada, com histórico de preço e associação de colunas salva por fornecedor. Recusa se a pré-visualização expirou (1 h) ou se o catálogo do fornecedor mudou.
  - Modelo de planilha para baixar.
  - Proteção contra arquivo malicioso: limites de tamanho, entradas e compressão conferidos de verdade, e leitura isolada com teto de memória e tempo (ADR-020).
- Dependências novas na API: `read-excel-file`, `write-excel-file` e `csv-parse` (ADR-020).
- Trilha de auditoria: rótulos em português para os eventos de importação.
- Fotos do projeto (`docs/spec/catalogo-projetos.md`, RF-140 a RF-142, RN-140, RN-141 e RN-143), em `/api/projects/{id}/photos`.
  - Envio de JPEG, PNG e WebP, até 200 fotos e 1 GB por projeto, também em projeto finalizado.
  - A foto é gravada já girada, em sRGB e sem nenhum metadado, inclusive a localização GPS. Miniatura de até 400 px.
  - Marcar para a proposta, reordenar, remover e baixar a foto ou a miniatura.
  - Apagar um rascunho apaga também os arquivos das fotos.
- Consulta do projeto: novo campo `photos`.
- Teste de restauração do backup: confere também as fotos e as miniaturas.
- Dependência nova na API: `sharp` 0.35.6, em versão fixa (ADR-020).
- Trilha de auditoria: rótulos em português para foto enviada e removida.
- Imagem Docker da API: `MALLOC_ARENA_MAX=2`, para limitar a memória no tratamento de fotos grandes.
- Exportação de projetos (`docs/spec/catalogo-projetos.md`, RF-160 a RF-162, RN-142 e RN-160 a RN-165), em `/api/projects/{id}/exports`.
  - PDF da proposta Gold ou Premium, com a logo da Zartic, sem fornecedor nem preço de catálogo, com até 24 fotos marcadas. Acima disso, a exportação é recusada.
  - Excel interno, com fornecedor, preços e subtotais, e o aviso "Documento interno, não enviar ao cliente".
  - Histórico com número do documento, `revision` exportada, autor e data.
- Consulta do projeto: novo campo `exports`, com as 20 últimas.
- Dependência nova na API: `pdfmake` (ADR-020).
- Trilha de auditoria: rótulo em português para projeto exportado.
- Telas do Catálogo em `/catalog` (F09, `docs/spec/catalogo-projetos.md` §7; RF-101 a RF-106): produtos com busca e filtros, página do produto com as ofertas e o histórico de preços, fornecedores e categorias reordenáveis pelo teclado. O menu mostra "Catálogo" com `catalog:view`; cadastrar e alterar pedem `catalog:edit`.
- Rota nova `GET /api/catalog/products/{id}`: um produto, com as ofertas.
- Proxy: `/catalog` e as sub-rotas entram nas rotas do app no `deploy/Caddyfile`.
- Tela de importação de planilha em `/catalog/importar` (F10, `docs/spec/catalogo-projetos.md` §7; RF-107 a RF-109), com `catalog:edit`: fornecedor e arquivo, associação de colunas, conferência em grupos e confirmação.
  - Itens sem correspondência: criar, vincular ou ignorar, um a um ou todos os que faltam.
  - Se a conferência expirar ou o catálogo mudar (409), ela é refeita com o mesmo arquivo, sem perder as escolhas.
  - Lista de erros para baixar em CSV.
- Correção: no celular, as tabelas com texto só para leitor de tela alargavam a página.
- Área de Projetos em `/projects` e tela do projeto (F11, `docs/spec/catalogo-projetos.md` §7; RF-120 a RF-127): dados do cliente, grade por categoria com fornecedor, quantidade, valor e pacotes Gold e Premium, subtotais no rodapé, atualização de preços, exportação dos PDFs e do Excel interno, finalizar e reabrir.
  - Em 409, a versão atual entra sem perder o que foi digitado na grade.
  - Sair com alterações pendentes pede confirmação, também pelo Voltar do navegador. A importação de planilha passou a usar a mesma proteção.
- API: `GET /api/projects/product-search` aceita `productIds` (até 100), para ler as ofertas atuais dos itens de um projeto.
- Proxy: `/projects` e `/projects/*` entraram na lista de rotas do app (`deploy/Caddyfile`).
- Fotos do projeto em `/projects/{id}/fotos` (F12, `docs/spec/catalogo-projetos.md` §7; RF-140 a RF-142): envio de várias em fila, com progresso, nova tentativa e cancelamento; reordenar, baixar, remover e marcar as que saem na proposta. Vale também em projeto finalizado.
- Correção: salvar o projeto, ir às fotos e voltar mostrava a versão anterior, e salvar de novo dava 409.
- Correções da revisão independente de Catálogo e Projetos (B13 a B16 e F09 a F11):
  - a importação não sugere mais produto que já tem oferta do fornecedor (RN-114), e a tela aponta o vínculo repetido antes de confirmar;
  - texto cortado no meio de um emoji não recusa mais a planilha inteira;
  - "Desativar todas" volta a "Manter" quando a lista de ofertas ausentes muda, e sair com escolhas feitas pede confirmação também no passo Colunas;
  - salvar o projeto avisa quando o preço de um item novo mudou no catálogo;
  - o CSV é lido fora da thread principal da API.
- Correções da revisão independente da B11 (endurecimento e release):
  - RNF-09: `deploy/restore.sh` restaura banco e arquivos em produção, inclusive de um backup anterior a uma migration, e desfaz tudo se o banco falhar; o roteiro antigo deixava o banco incompleto nesse caso;
  - RNF-09: o backup não falha mais por um arquivo enviado durante a cópia, confere o espaço antes, guarda sempre os 3 mais recentes e nunca apaga o histórico do destino externo;
  - RNF-09: alerta quando o backup deixa de rodar, quando o Docker não responde e de novo quando o canal recusa o aviso;
  - ADR-009: com o Redis parado ou travado, a API responde em até cerca de 2 s, e não mais em 27 s ou mais; revogações e invalidações que ele não recebeu são regravadas quando volta;
  - a implantação recusa refazer uma versão com outro commit, e a API tem teto de memória (`API_MEMORY_LIMIT`, 2 GB).
- Markup (`docs/spec/catalogo-projetos.md` §4.6): aba no Catálogo para criar, editar e apagar grupos de markup (RF-112, RN-137); o produto tem um grupo ou um valor próprio (RN-138); no projeto, o markup é digitado por item ou por grupo e a venda é custo × markup (RF-128, RN-134 a RN-136). O Excel interno ganha Custo e Markup, e "Preço de catálogo" vira "Preço calculado". Migration `0017`: os itens existentes ficam com markup 1 e os mesmos valores.
- Importação da tabela de preços geral (`docs/spec/catalogo-projetos.md` §4.6, RF-111, RN-150 a RN-159): lê as abas do `.xlsx`, reconhece colunas sem título pelo conteúdo, separa fornecedores, trechos e conjuntos de markup, e aplica tudo numa transação. A tela fica em `/catalog/importar-tabela`; a planilha de um fornecedor só continua em `/catalog/importar`.
- Oferta (RF-110): ganha a data da cotação (`priceDate`, RN-119), e o código do produto no fornecedor passa a ser opcional (RN-151). As telas dizem "Custo" e destacam o custo antigo ou sem data. Migration `0018`.
- Fornecedor: código automático por ano, como `001/26` (RN-139). A migration `0019` numera os já cadastrados.
- Produto e fornecedor podem ser excluídos quando não estão em nenhum projeto (RN-104), com os custos e o histórico deles.
- A lista de produtos do Catálogo ganha o botão "Editar", com a opção de excluir (RN-104), como em Fornecedores.

### 0.13.0 · 2026-12-14 · Processos, recrutamento, artigos e visão geral, migração D1, endurecimento e sessão do front (B07 a B11, H02, F02)
- Processos e anexos (B07). RF-50 a RF-52 ✅: processos a partir do catálogo, etapas com as regras RN-40 a RN-48 e anexos pela porta `ObjectStorage`.
- Contratos novos: `GET /api/processes/catalog` (modelos e indicadores, que a versão Sites devolvia junto com a lista), `GET /api/processes/assignees` (RN-48; o `members` da versão Sites) e `DELETE /api/processes/files/{fileId}`. Contratos `ProcessSummary`, `Process`, `ProcessStep` e `ProcessFile`.
- RN-41 ampliada: o último anexo de uma etapa concluída não pode ser removido. RN-47 detalhada: sem `peopleProcesses:view` → 404; vê, mas não edita → 403.
- Índice `ix_process_runs__organization_id_updated_at_id` e métrica `storage_operation_duration_seconds`.
- Recrutamento (B08). RF-60 e RF-61 ✅: listagem paginada, cadastro e revisão de candidatos, importação e revisão de questionários (análise portada da versão Sites) e importação de candidatos pelo robô, só por conta de serviço.
- Contratos novos: `PATCH /api/recruitment/candidates/{id}`, `GET`/`PUT /api/recruitment/settings` (bases da vaga; o `settings` da versão Sites) e `GET /api/recruitment/questionnaires` (catálogo, que a versão Sites devolvia junto com a lista). Contratos `RecruitmentItem` (`RecruitmentCandidate`, `RecruitmentAssessment`, `RecruitmentSelection`, `RecruitmentImportRun`) e `RecruitmentSettings`.
- `POST /api/recruitment/import` substitui `/api/recruitment-service`. Usuário não importa lote de candidatos (a tela da versão Sites aceitava): só o robô.
- RN-50 detalhada (reimportação idêntica não duplica). Novas RN-52 (decisões humanas com justificativa) e RN-53 (importação idempotente por seleção e id externo; id do candidato em UUID derivado).
- Auditoria `recruitment.*` detalhada no §6.
- Artigos e visão geral (B09). RF-70 ✅: `GET /api/articles` com o conteúdo da versão Sites, versionado com a API e validado no boot (contrato `Article`).
- Novo RF-71 ✅: `GET /api/overview` só com agregados (clientes ativos, atendimentos da competência por tipo, sincronizações com falha e, com `processes:view`, processos atrasados). Contrato `Overview`; cache `overview:v1` de 60 s.
- §8.1: nenhuma rota devolve a base inteira. Toda leitura de lista é paginada, e as exceções limitadas por natureza ficam listadas e testadas. O equivalente ao antigo `GET /api/internal/data` não existe na API.
- A sync que falha também apaga `overview:v1:{orgId}` (antes, só a bem-sucedida), porque a visão geral conta as falhas (§9).
- `GET /api/processes/assignees` passa a ter teto de 500 itens (§8.1), o proprietário sempre primeiro.
- Especificação dividida por módulo (H02). O `SPEC.md` fica com o que vale para todos os módulos e ganha o índice "Módulos", com a faixa de IDs (RF/RN) de cada um. Requisitos, regras, endpoints, contratos, modelo, auditoria e cache de cada módulo vão para `docs/spec/<módulo>.md`. Nenhum requisito, regra, modelo ou contrato muda.
- Changelog por fragmentos: cada branch descreve a sua mudança em `docs/changelog/unreleased/<branch>.md`, no lugar da seção "Não lançado", e a release junta os fragmentos na próxima versão (`AGENTS.md` §2.4, `DEVELOPER.md` §7.4).
- Migração D1 → PostgreSQL (B10). §11 reescrito como regra da migração: CLI `import:d1` numa transação só, `--dry-run` que desfaz tudo, idempotência pela tabela nova `legacy_id_map` (migration `0006`), relatório de validação (contagem e checksum por tabela, rejeitados com o motivo, descartes listados, amostra de 22 tarefas) e código de saída ≠ 0 em qualquer divergência.
- Decisões da migração: as datas do Auvo sem fuso são lidas no `AUVO_TIMEZONE`, como na sincronização. Membro suspenso no D1 entra como convidado sem link. `system_access_audit` vai para `audit_log` com as ações `user.*`. `import_history` não é migrada. Os anexos mantêm a chave antiga e são copiados do R2 pelo `storage:migrate`.
- Recrutamento: regra D6 (provisória) para seleções com id fora do padrão (`--active-selections`, renomeação com `legacy_id_map` e `selecoes-renomeadas.csv`) e `created_at` da seleção a partir do payload antigo. Processos: regras de conversão do responsável, do histórico e dos anexos.
- Auditoria nova: `migration.d1_imported`.
- RNF-04: o limite por IP passa a valer antes da autenticação, então as requisições recusadas também contam. As rotas de lote do recrutamento ganham limite por principal autenticado, independente do IP: 10/min por usuário na importação de questionários e 60/min por conta de serviço na importação do robô. Tabela rota × escopo gerada do OpenAPI em `docs/security/rotas-escopos.md`.
- §6: o append-only da auditoria passa a ser garantido no banco. O papel `zartic_app` não tem `UPDATE`, `DELETE` nem `TRUNCATE` em `audit_log` e não tem DDL.
- RNF-01, RNF-09 e RNF-14 ✅: proxy Caddy com TLS e HSTS, backup conjunto de banco e uploads com teste de restauração, e retenção de logs de 30 dias no journald. Os RNF passam a ter coluna de status.
- RNF-07 medido (`docs/perf/`): leituras paginadas e login dentro da meta. O relatório sem cache de cliente com histórico longo fica fora da referência; a pendência está no painel.
- §8.2, fluxo do front (F02): `401 UNAUTHENTICATED` também leva ao refresh quando há cookie CSRF, fora do login, do refresh, do logout e do aceite de convite. O cookie do access dura o mesmo que o token, e o navegador o apaga ao vencer, então a API responde `UNAUTHENTICATED` à sessão vencida, e não `TOKEN_EXPIRED`. Sem cookie CSRF, a sessão acaba sem chamar o refresh. `401 SESSION_REVOKED` em qualquer chamada também encerra a sessão (`session:ended` e `/login?next=…`).
- Contrato versionado: o OpenAPI de `GET /docs/json` fica em `apps/api/openapi.json`, gerado por teste, e o front gera dele os tipos em `apps/web/src/api/schema.d.ts` (`pnpm --filter web gen:api`). A CI falha se algum dos dois estiver desatualizado.
- §8.2, fluxo do front (correção da F02): só o cookie CSRF indica que há sessão para renovar. O `csrfToken` em memória não conta, então a aba que já renovou também vai para o login quando o logout é feito em outra aba. `403 CSRF_INVALID` no refresh, com o cookie CSRF já apagado, também encerra a sessão, assim como `401 SESSION_REVOKED` na repetição depois de um refresh.
- §8.2: o cliente lê o cookie CSRF do ambiente (`__Host-zartic_csrf` em HTTPS, `zartic_csrf` só em HTTP local) e só envia requisições para a origem da API.

### 0.12.0 · 2026-12-10 · Relatórios (B06)
- RF-40 a RF-43 ✅: relatório do cliente por período, revisão técnica do atendimento, notas do período e CSV de conferência.
- RN-31 reescrita: tempos, durações e SLA só contam com horários conferidos na revisão (`timingVerified`).
- Novas RN-35 a RN-39, regras da versão Sites que faltavam no SPEC: prazo de SLA em horário comercial com feriados, classificação por sistema, extração da ficha do Auvo, casos e retornos, e plano de ação sugerido.
- Contratos `Report`, `ReportReview` e `ReportNotes`. Cache `report:v1` com versões por cliente e por competência (§9).

### 0.11.0 · 2026-12-10 · Sincronização e atendimentos (B05)
- RF-31, RF-32, RF-33 e RF-35 ✅: sincronização por competência e recurso, estado da sincronização, ficha técnica e listagem de atendimentos.
- Datas do Auvo sem fuso lidas em `AUVO_TIMEZONE`. Modelo `operations`, contratos `SyncState` e `Operation`, e regras de sincronização que detalham as RN-24, RN-26 e RN-27.

### 0.10.0 · 2026-12-10 · Auvo: credenciais e pré-visualização (B04)
- RF-23 e RF-30 ✅: pré-visualização dos clientes do Auvo e credenciais testadas antes de salvar.
- Regras do cliente HTTP do Auvo (allowlist, timeout, paginação; RN-22) e erro `502 UPSTREAM_ERROR` com `details.upstreamStatus`. A pré-visualização devolve os itens no formato da importação, em lotes de até 1000 (RN-20).

### 0.9.0 · 2026-12-10 · Clientes (B03) e armazenamento local (ADR-015)
- RF-20 a RF-22 ✅: listar, cadastrar e importar clientes, com o contrato `Customer` e as regras de clientes.
- RNF-09 e RNF-13: arquivos em disco local no servidor (ADR-015) e backup do banco junto com o volume de uploads.
- Reúne as mudanças numeradas 0.5.0 e 0.6.0 nas branches, que nunca foram lançadas na `main`.

### 0.8.0 · 2026-12-10 · Troca de senha (RF-08)
- RF-08 ✅: `POST /api/auth/password` troca a senha e revoga as outras sessões. Auditoria `auth.password_changed` e `auth.password_change_failed`; a rota entra no limite das rotas de credencial (RNF-04).

### 0.7.0 · 2026-12-10 · Auditoria do ADR-003
- RF-15 ✅ (ADR-016): o CLI `user:reinvite` reemite o link de acesso, e o aceite redefine a senha de usuário ativo (`user.password_reset`).
- RNF-02: recusa senhas repetitivas, previsíveis ou com o e-mail. RNF-04: o limite de 10/min vale só nas rotas de credencial.

### Até 0.4.0
- Histórico no `git log -- SPEC.md`.

---

## 1. Visão e escopo

### 1.1 Objetivo
Sistema interno da Zartic (segurança eletrônica) que consolida clientes e atendimentos vindos do **Auvo/AuvoDesk**, produz **relatórios técnicos mensais** revisados por analistas e apoia a gestão de **processos internos** e **recrutamento**. O AuvoDesk continua sendo o canal do cliente final.

### 1.2 Dentro do escopo (v1 do backend)
- API REST própria (`apps/api`) que substitui as rotas `app/api/*` da versão Sites.
- Autenticação por e-mail/senha com convite, sessões por cookie e RBAC por escopo.
- Módulos: Administração (usuários, contas de serviço, auditoria), Clientes, Atendimentos + Sincronização Auvo, Relatórios, Processos, Recrutamento, Artigos, Catálogo, Projetos, Integrações.
- Migração dos dados existentes do D1.

### 1.3 Fora do escopo (v1)
- Escrita no Auvo (a integração é **somente leitura**).
- Envio de e-mails a clientes, convites a clientes finais, assinatura eletrônica e laudos automáticos.
- Sincronização agendada automática com o Auvo (só manual na v1; ver RF-34).
- Integração OMIE e Gmail direto.
- Autoatendimento de "esqueci minha senha". Na v1, o administrador reemite o convite de quem ainda não entrou (RF-07). Para usuário ativo que esqueceu a senha, ou para o proprietário, o operador do servidor reemite o link pelo CLI `user:reinvite` (RF-15, ADR-016).
- 2FA (reavaliar se a API for exposta fora da rede da empresa).

---

## 2. Atores e perfis

| Ator | Descrição | Autenticação |
|---|---|---|
| **Proprietário** (`role=owner`) | Dono da organização. Tem todos os escopos; não pode ser editado nem suspenso pelo menu | Cookie de sessão |
| **Membro** (`role=member`) | Colaborador convidado. Escopos derivados da matriz de permissões | Cookie de sessão |
| **Conta de serviço** | Robô/integração (ex.: importador de recrutamento) | `Authorization: Bearer zsk_…` |
| **Visitante** | Não autenticado. Acessa apenas login, aceite de convite, health e docs | — |

### 2.1 Módulos e escopos

| Módulo (`id`) | Rótulo | Editável | Escopos | Padrão em perfis novos |
|---|---|---|---|---|
| `home` | Visão geral | não | `home:view` | — |
| `recruitment` | Recrutamento | sim | `recruitment:view`, `recruitment:edit` | `none` |
| `processes` | Processos e prazos | sim | `processes:view`, `processes:edit` | `none` |
| `peopleProcesses` | Processos de DP | sim | `peopleProcesses:view`, `peopleProcesses:edit` | `none` |
| `customers` | Clientes | sim | `customers:view`, `customers:edit` | — |
| `records` | Atendimentos | sim | `records:view`, `records:edit` | — |
| `reports` | Relatórios mensais | sim | `reports:view`, `reports:edit` | — |
| `articles` | Artigos 360 | sim | `articles:view`, `articles:edit` | — |
| `catalog` | Catálogo | sim | `catalog:view`, `catalog:edit` | `none` |
| `projects` | Projetos | sim | `projects:view`, `projects:edit` | `none` |
| `integrations` | Integrações | sim | `integrations:view`, `integrations:edit` | — |
| `admin` | Administração | sim | `admin:view`, `admin:edit` | — |
| — | (só contas de serviço) | — | `recruitment:import` | — |

Perfis iniciais (atalhos na tela; a matriz final é o que vale): **Administrador**, **Gestor**, **Analista de relatórios**, **Somente consulta**. Definição em `apps/api/src/modules/access/permissions.ts` (`presets`).

---

## 3. Requisitos funcionais

Os requisitos de cada módulo (antes, §3.1 a §3.6) ficam no arquivo dele, na seção **Requisitos funcionais** ([índice](#módulos)). Aqui ficam só os da plataforma.

### 3.7 Plataforma
| ID | Requisito | Status |
|---|---|---|
| RF-90 | `GET /health/live` e `GET /health/ready` (PostgreSQL, Redis, storage) | ✅ |
| RF-91 | `GET /metrics` no formato Prometheus (protegido por `METRICS_TOKEN` quando definido) | ✅ |
| RF-92 | `GET /docs` (Swagger UI) e `GET /docs/json` (OpenAPI 3) | ✅ |

---

## 4. Requisitos não funcionais

| ID | Requisito | Status |
|---|---|---|
| RNF-01 | **Segurança de transporte:** HTTPS obrigatório em produção (TLS no proxy reverso, HSTS de 1 ano com `includeSubDomains`; `deploy/Caddyfile`). Só o proxy publica portas. Cookies `Secure` em produção, validado no boot | ✅ |
| RNF-02 | **Senhas:** argon2id (m=64 MiB, t=3, p=1), 10–128 caracteres, sem regras de composição. Rehash automático quando os parâmetros mudarem. São recusadas (`infra/crypto/password.ts`): **repetitivas**, com menos de 4 caracteres distintos (sem diferenciar maiúsculas) ou um bloco repetido (`abcabcabca`, `1234512345`); **previsíveis**, que estão na lista curta de senhas comuns ou que ficam com menos de 4 caracteres distintos depois de retirar palavras do contexto (`zartic`, `senha`, `password`, `admin`, `qwerty`…), anos `19xx`/`20xx`, sequências de 3+ caracteres (alfabeto, dígitos, fileiras do teclado, nos dois sentidos) e repetições de 3+ caracteres iguais (`Senha@2026`, `abc1234567`, `qwertyuiop1`); e as que **contêm o e-mail** inteiro ou a parte local com 4+ letras/dígitos, ignorando maiúsculas e separadores (`AnaSouza2026` para `ana.souza@…`) | ✅ |
| RNF-03 | **Sessão:** access 15 min · refresh 14 dias deslizantes · teto absoluto de 30 dias · convite 72 h | ✅ |
| RNF-04 | **Força bruta:** rate limit global (`RATE_LIMIT_MAX_PER_MINUTE`, padrão 300/min por IP) e 10/min por IP nas rotas de credencial (`POST /api/auth/login`, `/refresh`, `/invitations/accept` e `/password`; logout e `/me` ficam só no limite global). O limite por IP é aplicado **antes** da autenticação: as requisições recusadas (sem sessão, chave de serviço inválida, rota inexistente) também contam. As rotas de lote têm ainda um limite **por principal autenticado**, que não muda com o IP e não é dividido entre pessoas atrás do mesmo IP (contado depois da autenticação): `POST /api/recruitment/questionnaires/import`, 10/min por usuário; `POST /api/recruitment/import`, 60/min por conta de serviço; também têm limite por usuário o envio de fotos de projeto (60/min), a exportação da proposta e a importação do catálogo (10/min cada). Acima do limite, `429 RATE_LIMITED` com `Retry-After`. Os limites próprios de cada rota estão na tabela gerada do OpenAPI, [`docs/security/rotas-escopos.md`](docs/security/rotas-escopos.md); 5 falhas de senha bloqueiam a conta por 15 min; a senha atual errada na troca de senha (RF-08) conta no mesmo contador. A tentativa é contada de forma atômica **antes** de conferir a senha: requisições simultâneas não conseguem testar mais de 5 senhas por bloqueio. O contador só zera com a senha certa; depois que um bloqueio expira, a próxima falha bloqueia de novo | ✅ |
| RNF-05 | **Fail-fast:** a API NÃO DEVE iniciar com variável de ambiente inválida ou com rota sem declaração de acesso | ✅ |
| RNF-06 | **Isolamento:** nenhuma consulta retorna dados de outra organização (testado em integração) | ✅ |
| RNF-07 | **Desempenho:** p95 < 300 ms nas leituras paginadas e < 800 ms nas escritas simples, excluindo chamadas ao Auvo. Medições em [`docs/perf/`](docs/perf/) | ✅ |
| RNF-08 | **Disponibilidade:** reinício automático do container; healthcheck no Compose; desligamento gracioso (drena requisições, fecha pool) em até 10 s | ✅ |
| RNF-09 | **Backups:** banco e arquivos no mesmo ciclo diário: `pg_dump` e, logo depois, cópia do volume de uploads (`uploads-data`, `/data/uploads`; ADR-015). Retenção de 14 dias, sempre com os 3 mais recentes, cópia fora do servidor e teste de restauração mensal dos dois juntos, conferindo que todo arquivo registrado em `process_files`, `article_files` e `project_photos` existe. Alerta quando o último backup completo passa de 26 h. Com `STORAGE_DRIVER=s3`, o versionamento do bucket substitui a cópia do volume. Implementação: `deploy/backup.sh`, `deploy/restore.sh` e `deploy/restore-test.sh` (`DEVELOPER.md` §7.7) | ✅ |
| RNF-10 | **Observabilidade:** logs JSON com `requestId` em todas as linhas; métricas HTTP (latência por rota/status), de integração Auvo e de cache | ✅ |
| RNF-11 | **Privacidade:** dados de moradores, segredos e anotações internas NÃO DEVEM aparecer em relatórios, logs ou auditoria | ✅ |
| RNF-12 | **Testabilidade:** regras de domínio testáveis sem banco/rede; integração com PostgreSQL real (PGlite) aplicando as migrations | ✅ |
| RNF-13 | **Portabilidade:** a mesma imagem Docker roda no servidor da empresa e na nuvem, mudando só variáveis de ambiente. Os arquivos ficam atrás da porta `ObjectStorage`: disco local no servidor (`STORAGE_DRIVER=local`) e S3 na nuvem (`s3`). A troca é configuração mais `storage:migrate`, que copia as chaves sem mudá-las (ADR-015) | ✅ |
| RNF-14 | **Retenção de logs:** logs de aplicação (stdout JSON da API e dos CLIs) DEVEM ser retidos por **30 dias** e então descartados, no coletor ou na rotação do Docker. Em produção: driver journald do Docker, com `MaxRetentionSec=30day` no journald do servidor (`deploy/logging/`, `DEVELOPER.md` §7.9). Logs NÃO DEVEM conter e-mail completo: quando necessário, usa-se a forma mascarada (`a***@dominio`). A auditoria (`audit_log`) não é log de aplicação e segue a retenção do §6 | ✅ |
| RNF-15 | **Front contra XSS** (ADR-013 §2.7, F05): o app é só JSX; o ESLint recusa `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `new Function`, URL `javascript:` e `dangerouslySetInnerHTML` sem justificativa. URL vinda de dado só `https:`, por `safeExternalUrl()`, com `rel="noopener noreferrer"`. O Caddy manda nas respostas do front a CSP `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https: data:; font-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`, sem `'unsafe-inline'` nem `'unsafe-eval'` (texto em `apps/web/csp.ts`); o E2E roda contra o build com ela e reprova qualquer violação. Fontes servidas pelo próprio app. O `localStorage` guarda só preferência de interface, nunca dado pessoal ou de sessão | ✅ |

---

## 5. Regras de negócio

As regras de negócio (antes, §5.1 a §5.5) ficam no arquivo de cada módulo, na seção **Regras de negócio** ([índice](#módulos)).

---

## 6. Auditoria

Tabela `audit_log`, append-only, gravada **na mesma transação** da mudança. O banco garante o append-only: a API conecta com o papel `zartic_app`, que só tem `SELECT` e `INSERT` em `audit_log` (sem `UPDATE`, `DELETE` nem `TRUNCATE`) e não tem DDL; as migrations rodam com o dono das tabelas (`deploy/db/app-role.sql`, conferido por teste de integração). Campos: organização, tipo/id/nome do ator, ação, entidade, `before`/`after` (só campos alterados, segredos redigidos), `request_id`, IP, user-agent, data.

Cada módulo lista as suas ações na seção **Auditoria** do arquivo dele (antes, a tabela desta seção). O formato da ação é `<entidade>.<verbo_passado>` (`AGENTS.md` §4.5).

Retenção: indefinida na v1. Consulta somente com `admin:view`.

---

## 7. Modelo de dados

PostgreSQL 16. Convenções em `AGENTS.md §4.3`. Fonte executável: `apps/api/src/infra/db/schema/*.ts` → `apps/api/migrations/*.sql`.
Toda coluna `organization_id` tem FK `fk_<tabela>__organization_id` para `organizations`. Toda FK entre tabelas com `organization_id` é composta, `(organization_id, <coluna>) → pai(organization_id, id)`: o banco recusa o filho que aponta para um pai de outra organização. Isso responde `409 CONFLICT` com uma mensagem de "não encontrado", sem revelar o registro. No catálogo e nos projetos, o service confere o id antes de gravar e responde 400 com o campo (RN-109). As duas regras são conferidas por teste de integração sobre as migrations.

```mermaid
erDiagram
  organizations ||--o{ users : tem
  organizations ||--o{ service_accounts : tem
  organizations ||--o{ customers : tem
  organizations ||--o{ operations : tem
  organizations ||--o{ process_runs : tem
  organizations ||--o{ recruitment_items : tem
  organizations ||--o{ audit_log : registra
  organizations ||--o{ connection_secrets : guarda
  organizations ||--o{ sync_state : acompanha
  users ||--o{ user_invitations : recebe
  users ||--o{ refresh_tokens : abre
  customers ||--o{ operations : "atendido em"
  customers ||--o{ report_notes : "resumo por período"
  operations ||--o| record_reviews : "revisão técnica"
  process_runs ||--o{ process_files : anexos
  organizations ||--o{ articles : publica
  articles ||--o{ article_files : "imagens e PDFs"
  organizations ||--o{ suppliers : cadastra
  organizations ||--o{ categories : organiza
  organizations ||--o{ products : cadastra
  categories ||--o{ products : "categoria principal"
  products ||--o{ product_categories : "aparece em"
  categories ||--o{ product_categories : agrupa
  products ||--o{ supplier_offers : "ofertado por"
  suppliers ||--o{ supplier_offers : oferece
  supplier_offers ||--o{ offer_price_history : "histórico de preço"
  suppliers ||--o{ catalog_imports : "planilhas importadas"
  suppliers ||--o| supplier_import_mappings : "colunas da planilha"
  catalog_imports |o--o{ offer_price_history : "origem do preço"
  organizations ||--o{ projects : monta
  organizations ||--o{ project_number_counters : numera
  customers |o--o{ projects : "vínculo opcional"
  projects ||--o{ project_items : itens
  products ||--o{ project_items : "incluído em"
  supplier_offers |o--o{ project_items : "preço congelado de"
```

As tabelas de cada módulo, com colunas, restrições e origem no D1, ficam no arquivo dele, na seção **Modelo de dados** (antes, §7.1 Identidade e §7.2 Negócio).

Tabela transversal da migração (§11), fora do diagrama e removível depois do aceite:

| Tabela | Colunas | Restrições |
|---|---|---|
| `legacy_id_map` | `organization_id`, `entity` (`organization`, `user`, `customer`, `operation`, `process_run`, `process_file`, `recruitment_selection`), `legacy_id` (≤ 300), `new_id` (≤ 120), `created_at` | `pk_legacy_id_map` (`organization_id`, `entity`, `legacy_id`), `ck_legacy_id_map__entity`, `fk_legacy_id_map__organization_id` (cascade) |

---

## 8. Contratos de API

### 8.1 Convenções gerais
- Base: `/api`. JSON UTF-8. Datas ISO-8601 UTC (`2026-12-02T20:46:00.000Z`); datas sem hora `YYYY-MM-DD`; competência `YYYY-MM`.
- IDs: UUID v4.
- **Paginação** (listas): `?limit=1..100` (padrão 50) e `&cursor=<opaco>` → `{ "items": [...], "nextCursor": "…" | null }`.
- **Nenhuma rota devolve a base inteira** (o antigo `GET /api/internal/data` não tem equivalente). Toda leitura de dados que crescem com o uso é paginada. Sem paginação, só o que é limitado por natureza: a sessão, agregados, conteúdo estático, um registro, um cliente num período de até 12 meses, tabelas de controle (estado da sync), o cadastro de contas de serviço, os Artigos 360 (até 200 por organização, RN-82), as categorias do catálogo (até 100 por organização, RN-108) e os responsáveis elegíveis de processos (usuários ativos, RN-48), com teto de 500 no código: o proprietário vem sempre primeiro, e o corte gera o log `process_assignees_truncated`. A classificação de cada `GET` fica em `test/integration/list-routes.test.ts`: rota nova sem classificação falha no CI.
- **Concorrência**: entidades com `revision` exigem `revision` no corpo de `PATCH`; divergência → `409 REVISION_CONFLICT`.
- **Cabeçalhos**: `X-Request-Id` (aceito se válido, sempre devolvido); `X-CSRF-Token` em métodos não seguros com sessão; `Cache-Control: private, no-store` em respostas autenticadas.
- **Corpo máximo**: 2 MB (JSON); 4 MB nos lotes de recrutamento; 11 MB no upload multipart. O proxy recusa corpo acima de 12 MB.
- **Rota × escopo**: a tabela de todas as rotas, com quem acessa, escopos, CSRF, corpo máximo e limites de taxa, é gerada do OpenAPI em [`docs/security/rotas-escopos.md`](docs/security/rotas-escopos.md). O teste `route-access` falha se ela divergir do código ou se uma rota quebrar as regras de escopo.
- O OpenAPI em `/docs/json` é gerado dos schemas Zod e é o contrato executável. Esta seção é o contrato de referência humano.
- O mesmo OpenAPI fica versionado em `apps/api/openapi.json`, gravado pelo teste `openapi-file`, e o front gera dele os tipos (`apps/web/src/api/schema.d.ts`, `pnpm --filter web gen:api`). A CI falha se algum dos dois estiver desatualizado: contrato que muda na API quebra o *typecheck* do front no mesmo PR.

### 8.2 Autenticação nas requisições

| Mecanismo | Uso | Detalhe |
|---|---|---|
| Cookie `__Host-zartic_at` | Usuários | JWT HS256, 15 min, `HttpOnly; Secure; SameSite=Strict; Path=/` |
| Cookie `__Secure-zartic_rt` | Só `/api/auth/*` | Opaco, rotativo, `HttpOnly; Secure; SameSite=Strict; Path=/api/auth` |
| Cookie `__Host-zartic_csrf` + header `X-CSRF-Token` | Usuários, métodos não seguros | Valores iguais + HMAC da sessão |
| `Authorization: Bearer zsk_<prefixo>_<segredo>` | Contas de serviço | Sem cookies e sem CSRF |

Em desenvolvimento HTTP os cookies perdem o prefixo (`zartic_at`, `zartic_rt`, `zartic_csrf`).

**Fluxo do front** (cliente único em `apps/web/src/api/`, ADR-013 §2.4):
1. `POST /api/auth/login` → guarda `csrfToken` em memória (também disponível no cookie).
2. Requisições com `credentials: 'include'` e `X-CSRF-Token` nos métodos não seguros: o valor do cookie CSRF ou, sem ele, o guardado em memória.
   - O cookie lido é o do ambiente: `__Host-zartic_csrf` em HTTPS e `zartic_csrf` só em HTTP local. Em HTTPS, um `zartic_csrf` sem prefixo pode ter sido plantado por um subdomínio irmão e é ignorado.
   - O cliente só envia requisições para a origem da API: o CSRF e os cookies nunca vão para outra origem.
3. Recebeu `401 TOKEN_EXPIRED` → `POST /api/auth/refresh` (uma vez, serializado entre chamadas) → repete a original uma vez.
   - `401 UNAUTHENTICATED` segue o mesmo caminho quando há cookie CSRF, exceto no login, no refresh, no logout e no aceite de convite. O cookie do access dura o mesmo que o token (15 min), e o navegador o apaga ao vencer: a API recebe a requisição sem o token e responde `UNAUTHENTICATED`, não `TOKEN_EXPIRED`.
   - Sem cookie CSRF, não há sessão para renovar (ele dura o mesmo que o cookie de refresh e sai no logout): segue direto para o passo 5, sem chamar o refresh. Só o cookie conta. O `csrfToken` em memória não renova a sessão, porque a API exige o header igual ao cookie, e o logout feito em outra aba apaga o cookie, mas não a memória desta.
4. Recebeu `409` com `details.reason = "refresh_race"` no refresh → outra aba já renovou: espera o cookie CSRF mudar e repete a original uma vez.
   - O `409` pode chegar antes dos cookies novos da outra aba, e repetir na hora levaria um `401`. O access é `HttpOnly`, mas vem na mesma resposta que o cookie CSRF, que o front consegue ler. A espera é de até 2 s; no limite, repete assim mesmo.
   - Se o cookie CSRF some durante a espera, a outra aba saiu: segue para o passo 5, sem repetir.
5. Qualquer um destes leva ao evento `session:ended` e à tela de login (`/login?next=<tela atual>`):
   - `401 SESSION_REVOKED` ou `UNAUTHENTICATED` no refresh;
   - sem cookie CSRF, antes do refresh (passo 3) ou durante a espera do passo 4;
   - `403 CSRF_INVALID` no refresh quando o cookie CSRF já sumiu (logout em outra aba durante a renovação). Com o cookie presente, esse 403 não encerra a sessão: outra aba renovou e trocou o cookie, e a chamada seguinte já usa o novo;
   - `401 SESSION_REVOKED` em qualquer chamada, inclusive na repetição depois de um refresh.

### 8.3 Erros

```json
{ "error": { "code": "FORBIDDEN", "message": "Você não tem permissão para esta operação.", "details": null, "requestId": "6f1c…" } }
```

| HTTP | `code` | Quando |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Schema Zod, regra de negócio de formato, check/not-null do banco. `details` traz os campos. Corpo com `Content-Type: application/json` vazio ou inválido → mensagem própria em PT-BR e `details.reason` = `empty_json_body` \| `invalid_json_body` \| `invalid_content_length` |
| 401 | `UNAUTHENTICATED` | Sem credencial ou credencial inválida |
| 401 | `TOKEN_EXPIRED` | Access token expirado ou com `permission_version` antiga → fazer refresh |
| 401 | `SESSION_REVOKED` | Sessão revogada, expirada ou usuário suspenso → login |
| 403 | `FORBIDDEN` | Escopo insuficiente, tipo de principal não permitido ou regra de acesso (RN-03 proprietário, RN-04 próprio acesso) |
| 403 | `CSRF_INVALID` / `ORIGIN_NOT_ALLOWED` | Falha de CSRF/Origin |
| 404 | `NOT_FOUND` | Registro inexistente **na organização do chamador** |
| 409 | `CONFLICT` / `REVISION_CONFLICT` | Unicidade/FK; revisão divergente; corrida de refresh |
| 413 / 415 | `PAYLOAD_TOO_LARGE` / `UNSUPPORTED_MEDIA_TYPE` | Limites de corpo/tipo |
| 422 | `UNPROCESSABLE` | Regra de negócio de estado (ex.: concluir etapa sem anexo) |
| 429 | `RATE_LIMITED` | Rate limit ou conta bloqueada |
| 502 | `UPSTREAM_ERROR` | Falha do Auvo (`details.upstreamStatus`, `details.resource`). `upstreamStatus` é `null` sem resposta HTTP (timeout, rede) ou com resposta em formato inválido |
| 503 | `SERVICE_UNAVAILABLE` | Banco/cache/storage indisponível, timeout, deadlock |
| 500 | `INTERNAL_ERROR` | Inesperado (mensagem genérica; detalhes só no log) |

### 8.4 a 8.6 Endpoints dos módulos

Os endpoints, contratos e regras detalhadas de cada módulo ficam no arquivo dele: autenticação (antes, §8.4) e administração (antes, §8.5) em [identidade.md](docs/spec/identidade.md); os módulos de negócio (antes, §8.6), cada um no seu ([índice](#módulos)).

### 8.7 Plataforma (✅)
| Caminho | Acesso | Resposta |
|---|---|---|
| `GET /health/live` | público | `200 { status: "ok" }` se o processo responde |
| `GET /health/ready` | público | `200`/`503` `{ status, checks: { database, cache, storage } }` |
| `GET /metrics` | `Bearer METRICS_TOKEN` (se definido) | Prometheus text |
| `GET /docs`, `/docs/json` | público em dev; **restrito à rede interna no proxy** em produção | Swagger UI / OpenAPI |

`/health/*` e `/metrics` ficam fora do rate limit (são chamados pelo Compose, pelo proxy e pelo Prometheus). Cada checagem do `ready` tem timeout de 2 s.

---

## 9. Cache

| Chave | Conteúdo | TTL | Invalidação |
|---|---|---|---|
| Catálogos | JSON estático | memória do processo | Deploy |

As chaves de cada módulo ficam no arquivo dele, na seção **Cache**. Toda chave passa por `CacheKeys`/`CacheTtl`, com a invalidação documentada no mesmo PR (`AGENTS.md` §4.6).

Redis é obrigatório em produção. Falhas de cache são logadas e ignoradas (revogações e invalidações ficam na memória da API e são regravadas quando o Redis volta) (RNF-08).

---

## 10. Observabilidade

- **Logs:** pino JSON; campos fixos `time`, `level`, `msg`, `reqId`, `actor` (após autenticação). Redação de `authorization`, `cookie`, `set-cookie`, `password`, `token`, `apiKey`, `apiToken`. E-mails só mascarados; retenção de 30 dias (RNF-14). A requisição entra no log com o caminho **sem a query string**, que pode trazer busca com nome de pessoa (`?q=` de clientes e atendimentos).
- **Correlation ID:** `X-Request-Id` recebido (8–64 caracteres `[A-Za-z0-9._:-]`) ou UUID gerado; devolvido na resposta e propagado ao contexto (auditoria, chamadas Auvo).
- **Métricas:** `http_request_duration_seconds{method,route,status}`, `auvo_requests_total{resource,status}` (`resource` ∈ `login`, `customers`, `tickets`, `tasks`, `task`; `status` = HTTP, `timeout` ou `error`), `auvo_request_duration_seconds{resource}`, `cache_operations_total{op,result}`, `storage_operation_duration_seconds{op,result}` (porta `ObjectStorage`; `op` ∈ `put`, `get`, `delete`; `result` ∈ `ok`, `not_found`, `error`), métricas padrão do processo Node.
- **Healthchecks:** usados pelo Docker Compose e pelo proxy.

---

## 11. Migração da versão Sites (D1 → PostgreSQL)

> **Não se aplica à entrada em produção.** A versão Sites nunca foi usada, então não há dados a migrar (mantenedor, 2026-12-23). As regras abaixo descrevem o CLI, que continua no repositório sem uso.

CLI `import:d1` (`apps/api/src/cli/import-d1.ts`). Migra **um** proprietário do D1 (um `system_workspaces`) para uma organização.

1. **Exportar** o D1 (`wrangler d1 export --output d1.sql`). O CLI lê o SQL do export ou JSON (`{ "<tabela>": [linhas] }`, ou a saída de `wrangler d1 execute --json`).
2. **Transação única.** Tudo roda numa transação: converter, gravar, reler o destino e conferir. Com `--dry-run`, faz tudo e desfaz no fim, e nenhum link de convite vale. Se um registro gravado nesta execução não bater com a origem na releitura, tudo é desfeito (defeito de conversão).
3. **Idempotente.** A tabela `legacy_id_map(organization_id, entity, legacy_id, new_id)` guarda os ids novos: organização, usuários, clientes, atendimentos, processos e anexos sem UUID, e seleções renomeadas. Rodar de novo reaproveita os ids e não duplica nada (`ON CONFLICT DO NOTHING`). O que já estava no destino é comparado com a origem, e a diferença entra no relatório. A tabela pode ser removida por uma migration depois do aceite.
4. **Organização.** O `owner_id` antigo vira `organizations.id` quando é UUID. Senão, um UUID novo, registrado no `legacy_id_map`. O nome vem de `--org-name`.
5. **Credenciais.** `connection_secrets` é aberto com o AAD antigo (`<owner_id>:<provider>:v1`) e, se o id mudou, fechado de novo com o id novo. O conteúdo aberto só existe em memória: não vai para disco, log, relatório ou auditoria. Envelope que não abre com a `INTEGRATION_VAULT_KEY` atual é rejeitado, e a credencial é configurada de novo pela tela (RF-30).
6. **Usuários.** Proprietário (`system_workspaces`) e membros (`system_members`) entram como `invited`, com a mesma matriz de permissões. RN-06 é aplicada, e o ajuste é listado. O nome e o e-mail do proprietário podem ser trocados por `--owner-name`/`--owner-email`.
   - Membro **suspenso** no D1 entra como `invited` **sem link**. O relatório lista esses membros, e a Administração decide: reenviar (RF-07) ou cancelar (RF-09) o convite.
   - Os links de uso único dos usuários criados na execução vão para `convites.csv` (nome, e-mail, link) na pasta `--out-dir`, com permissão 600. O CLI avisa que o arquivo é sensível, e nunca sobrescreve um arquivo existente. Link vencido ou perdido: `user:reinvite`.
   - Membro com e-mail inválido, repetido, igual ao do proprietário ou já usado por outro usuário é rejeitado.
7. **Dados de negócio.** O `payload` texto vira colunas + jsonb, conforme o modelo de dados de cada módulo (`docs/spec/`). Inteiros 0/1 viram `boolean`, e texto vazio vira `null` onde a coluna é opcional.
   - Datas texto viram `timestamptz`. As colunas do D1 já são UTC (ISO com `Z`). As datas do Auvo gravadas sem fuso (`2026-11-03 08:30:00`) são lidas no `AUVO_TIMEZONE`, o mesmo fuso da sincronização (RF-31, "Datas do Auvo" em `docs/spec/auvo-atendimentos.md`). Data vazia (`''`) vira `null`.
   - Atendimentos: id `auvo:123` → `source_id = 123`. Competência ausente é deduzida da data de referência. `customer_id` texto → UUID do cliente migrado; sem cliente migrado, fica `null`, com `customerSourceId`, para a próxima sincronização vincular.
   - Revisões: do par tipo + id antigo para o UUID do atendimento. Notas do relatório: do `customer_id` antigo para o UUID do cliente.
   - Processos, anexos e recrutamento: regras em "Migração (B10)" de `docs/spec/processos.md` e `docs/spec/recrutamento.md`.
   - `system_access_audit` vai para `audit_log`, com a data, o id e o nome do ator originais. As ações são mapeadas: cadastro → `user.invited`, permissões/cadastro → `user.updated`, suspensão → `user.suspended`, reativação → `user.reactivated`. O `after` leva `source: "d1"`.
   - `import_history` não é migrada (não tem destino) e aparece no relatório como "não migrada". Linhas de outro proprietário e tabelas fora da versão Sites também são só contadas.
   - Os arquivos dos anexos não passam pelo CLI. Eles são copiados do R2 com as mesmas chaves pelo `storage:migrate` (ADR-015), e `process_files.object_key` mantém a chave antiga.
8. **Rejeição e descarte.** Registro que não converte é **rejeitado** com o motivo e não entra. Campo que não cabe no formato novo é **descartado** e listado, e o registro entra sem ele. Nenhum dos dois aparece só no log.
9. **Relatório de validação** (saída do CLI; e-mails mascarados, sem links nem segredos):
   - contagem por tabela: origem, rejeitados, convertidos, inseridos, já existentes, destino e divergentes;
   - checksum SHA-256 por tabela, dos registros convertidos e dos mesmos registros relidos do destino;
   - rejeitados com o motivo, e descartes agrupados por campo e motivo, com as chaves;
   - amostra de 22 tarefas com cliente vinculado (a mesma checagem da versão atual): sorteio determinístico entre as tarefas cujo cliente foi migrado, conferindo `customer_id` e `customerSourceId` no destino. Com menos de 22 elegíveis, confere todas e informa "N de 22";
   - seleções renomeadas, encerradas fora do padrão e sem decisão, usuários sem link e o que não foi migrado.
   - **Código de saída ≠ 0** em qualquer divergência: rejeição, registro divergente ou ausente, checksum diferente, falha na amostra de tarefas ou seleção sem decisão.
10. **Auditoria da execução** (mesma transação): `organization.created` (quando cria), `user.invited` de cada usuário criado (`after.source = "d1"`) e `migration.d1_imported` (`entityType = migration`; contagens por tabela, descartes, seleções renomeadas e o resultado da amostra).
11. Comparar um relatório mensal lado a lado com a versão Sites. O D1 fica somente leitura até o aceite.

---

## 12. Glossário

| Termo | Significado |
|---|---|
| **Competência** | Mês de referência `YYYY-MM` |
| **OS / tarefa** | Visita técnica registrada no Auvo (`tasks`) |
| **Chamado** | Ticket do AuvoDesk (`tickets`) |
| **Ficha técnica** | Detalhe de `GET /v2/tasks/{id}` (questionários, relato) |
| **Revisão** | Análise humana de uma OS no relatório (`record_reviews`) |
| **Escopo** | Permissão atômica `<módulo>:<view\|edit>` ou escopo de serviço |
| **Família (de sessão)** | Conjunto de refresh tokens de um mesmo login |
| **Principal** | Quem está chamando a API: usuário ou conta de serviço |
