# SPEC — Catálogo de produtos e Projetos (CFTV / INFRA)

> Parte da especificação do Zartic 360°. O [`SPEC.md`](../../SPEC.md) traz o que vale para todos os módulos: atores e escopos (§2), requisitos não funcionais (§4), auditoria (§6), modelo geral de dados (§7), convenções da API (§8.1 a §8.3) e o índice dos módulos.
>
> **Código:** `apps/api/src/modules/catalog` e `projects`. **IDs:** RF-100 a RF-199 e RN-100 a RN-199.
> **Status:** RF-101 a RF-106 e RN-101 a RN-109 ✅ (B12); RF-107 a RF-109 e RN-110 a RN-117 ✅ (B13); RF-120 a RF-127 e RN-120 a RN-133 ✅ (B14); RF-140 a RF-142 e RN-140 a RN-143 ✅ (B15); RF-160 a RF-162 e RN-160 a RN-165 ✅ (B16). A API está completa; os demais 📋 especificados.

---

## 1. Objetivo e escopo

Gerenciar o **catálogo de produtos** de vários fornecedores (com preços que chegam por planilha) e montar **projetos** para clientes, cada um com duas propostas comerciais independentes (**Gold** e **Premium**), fotos do local e exportação em PDF (para o cliente) e Excel (cotação no modelo da empresa, de uso interno).

### 1.1 Dentro do escopo (v1)
- Cadastro de fornecedores, categorias e produtos; ofertas de preço por fornecedor.
- Importação de planilha de preços por fornecedor (`.xlsx`/`.csv`), com associação de colunas, pré-visualização e histórico de preços.
- Projetos: dados do cliente, itens com quantidade, fornecedor e preço congelado, marcação Gold/Premium, numeração anual.
- Fotos do projeto (até 200), com marcação "incluir na proposta".
- Exportação: PDF da proposta Gold ou Premium (sem fornecedor) e Excel da cotação Gold ou Premium (com custo e fornecedor, e senha).

### 1.2 Fora do escopo (v1), com o modelo preparado para o futuro
- Validade da proposta, condições de pagamento, descontos e itens de serviço/mão de obra.
- Envio da proposta por e-mail pelo sistema.
- Aprovação da proposta pelo cliente e pipeline comercial (enviado, aprovado, recusado).

---

## 2. Permissões

Novos módulos na matriz de acesso (`modules/access/permissions.ts`):

| Módulo | Escopos | Padrão nos usuários existentes |
|---|---|---|
| `catalog` — Catálogo | `catalog:view`, `catalog:edit` | `none` |
| `projects` — Projetos | `projects:view`, `projects:edit` | `none` |

- `catalog:edit` cadastra produtos, fornecedores, categorias e importa planilhas.
- `projects:edit` cria e edita projetos, envia fotos e exporta.
- Editar um projeto exige ler o catálogo: `projects:edit` implica a leitura das ofertas **dentro do fluxo do projeto** (o endpoint de busca de produtos para o projeto aceita `projects:edit`), sem dar acesso às telas de catálogo.
- A migration que adiciona os módulos grava `none` para todos os usuários existentes: nenhum acesso novo implícito. O proprietário tem todos os escopos pelo papel (RN-03), não pela matriz gravada.
- Matriz gravada sem um módulo (por outra versão da API) é lida com `none` nele; módulo desconhecido é ignorado.
- Perfis iniciais (atalhos da tela, `SPEC.md` §2.1): Administrador sugere edição nos dois módulos; Gestor, `catalog:view` e `projects:edit`; Analista de relatórios e Somente consulta, `none`.

---

## 3. Requisitos funcionais

### 3.1 Catálogo
| ID | Requisito |
|---|---|
| RF-101 | Listar, criar, editar, desativar e excluir (RN-104) **fornecedores** (nome, CNPJ opcional, ativo) |
| RF-102 | Listar, criar, editar, reordenar, desativar e excluir (RN-104) **categorias** (nome, slug, ordem, bloco na cotação (RN-168), ativa). Seed inicial: CFTV, INFRA |
| RF-103 | Listar produtos com busca (nome, marca, modelo, EAN, código do fornecedor), filtro por categoria, fornecedor e ativo; paginação por cursor |
| RF-104 | Criar, editar e excluir (RN-104) **produtos**: nome, descrição, marca, código do fabricante (modelo), EAN, categoria principal, demais categorias, ativo |
| RF-105 | Criar, editar e desativar **ofertas** de um produto: fornecedor, código do fornecedor, preço |
| RF-106 | Consultar o **histórico de preços** de uma oferta |
| RF-107 | **Importar planilha de um fornecedor** em duas etapas: (1) enviar arquivo e receber a pré-visualização; (2) aplicar com as decisões do usuário |
| RF-108 | Salvar e reaproveitar a **associação de colunas** por fornecedor |
| RF-109 | Baixar o **modelo padrão** de planilha |
| RF-110 | ✅ Guardar o **custo** na oferta, com a data da cotação, e destacar o custo antigo (RN-118, RN-119) |
| RF-111 | ✅ **Importar a tabela de preços geral** (uma planilha com vários fornecedores), com pré-visualização e aplicação (RN-150 a RN-158) |
| RF-113 | ✅ **Excluir vários de uma vez** em Produtos, Fornecedores e Categorias: marcar um a um ou "Marcar todos", com confirmação (RN-166) |
| RF-112 | ✅ Listar, criar, editar e apagar **grupos de markup** (nome e valor) e escolher, no produto, um grupo ou um valor próprio (RN-137, RN-138) |

### 3.2 Projetos
| ID | Requisito |
|---|---|
| RF-120 | Listar projetos ordenados pela última atualização, com busca por nome, número ou cliente, mostrando número, nome, cliente, status, data e subtotais; paginação por cursor |
| RF-121 | Criar projeto (status `draft`), com número anual atribuído na criação |
| RF-122 | Editar dados do cliente e os itens do projeto em uma única gravação (projeto + itens), com `revision` |
| RF-123 | Buscar produtos para incluir no projeto, já agrupados pela categoria principal e com as ofertas ativas de cada fornecedor |
| RF-124 | Atualizar os preços de um rascunho a partir do catálogo (ação explícita) |
| RF-125 | Finalizar projeto (`draft` → `finalized`) e reabrir com justificativa |
| RF-126 | Apagar projeto em rascunho (com confirmação no front); arquivar projeto finalizado |
| RF-127 | Consultar o projeto completo: dados, itens, subtotais Gold e Premium, fotos e exportações feitas |
| RF-128 | ✅ Digitar o **markup** no projeto, por item ou por grupo, e calcular a venda a partir do custo (RN-134 a RN-136) |

### 3.3 Fotos
| ID | Requisito |
|---|---|
| RF-140 | Enviar fotos para um projeto, uma por requisição (o front envia em fila) |
| RF-141 | Listar fotos com miniatura, reordenar, remover e marcar/desmarcar "incluir na proposta" |
| RF-142 | Baixar a foto original e a miniatura |

### 3.4 Exportação
| ID | Requisito |
|---|---|
| RF-160 | Exportar **PDF da proposta Gold** ou **PDF da proposta Premium** |
| RF-161 | ✅ Exportar o **Excel da cotação Gold** ou **Premium** no modelo da empresa, com senha (RN-162, RN-167 e RN-168) |
| RF-162 | Registrar cada exportação (pacote, formato, número do documento, revisão do projeto, quem, quando) e listá-las no projeto |

---

## 4. Regras de negócio

### 4.1 Catálogo e fornecedores
| ID | Regra |
|---|---|
| RN-101 | **Produto** é o item em si; **oferta** é o preço desse produto em um fornecedor. Um produto pode ter ofertas de vários fornecedores, com preços diferentes |
| RN-102 | Código do fornecedor é único por fornecedor (`organization_id`, `supplier_id`, `supplier_code`) |
| RN-103 | Todo produto tem exatamente **uma categoria principal**, que define onde ele aparece na grade do projeto e nas exportações. As demais categorias servem para busca e filtro. A categoria principal está sempre entre as categorias do produto |
| RN-104 | **Fornecedor e produto** podem ser excluídos enquanto não estiverem em nenhum projeto (422 com o número de projetos); em projeto, só desativados. A exclusão leva junto as ofertas e o histórico de preços e, no fornecedor, os registros das importações dele; a auditoria fica, e o código do fornecedor não é reaproveitado. **Categoria** pode ser excluída enquanto não tiver produto, mesmo como secundária, nem estiver em projeto. **Oferta** não é excluída sozinha, só desativada. Itens inativos não aparecem para novos projetos, mas continuam nos projetos existentes |
| RN-105 | Preço: valor monetário com 2 casas, maior ou igual a zero. Na API, todo valor monetário trafega como **inteiro em centavos** (`…Cents`). Proibido `float` para dinheiro |
| RN-106 | Toda mudança de preço de oferta (manual ou por importação) grava uma linha no histórico (preço anterior, novo, origem, quem, quando) |
| RN-107 | Reajustes no catálogo **não alteram** projetos já existentes (ver RN-125) |
| RN-108 | Até 100 categorias por organização, contando as desativadas. Acima disso, criar → 422 |
| RN-166 | **Exclusão em lote:** cada item segue a RN-104. Os que estão em uso ficam, sem impedir os outros, e a tela diz quantos saíram e quais ficaram. Até 100 ids por requisição, numa transação só, com um evento de auditoria por item; a tela envia quantas precisar, e, se uma falhar, as anteriores valem e tentar de novo continua dali. Id que não existe mais, ou de outra organização, é ignorado (exceção à RN-109). "Marcar todos" pega todos os da busca e dos filtros atuais, inclusive os que a lista ainda não carregou; mudar a busca ou os filtros desmarca |
| RN-109 | **Id no corpo da requisição** (categoria, fornecedor e qualquer outro) inexistente ou de outra organização → `400 VALIDATION_ERROR`, com o campo em `details.fields` e a mesma mensagem nos dois casos. A checagem vem antes de gravar; a FK composta continua como última barreira. Vale para todas as rotas do catálogo e dos projetos. Id no caminho → 404 |

### 4.2 Importação de planilha (por fornecedor)
| ID | Regra |
|---|---|
| RN-110 | Formatos: `.xlsx` (primeira planilha) e `.csv` (UTF-8 ou Windows-1252, separador `;` ou `,` detectado). Até 5 MB e 5.000 linhas de dados. Antes da leitura, o `.xlsx` é recusado se passar de 50 MB descompactados, de 1.000 entradas no zip ou de 100:1 de compressão em alguma entrada (ADR-020 §2) |
| RN-111 | Colunas obrigatórias após a associação: código do fornecedor, nome e preço. Opcionais: marca, código do fabricante, EAN, categoria |
| RN-112 | Preço aceita formato brasileiro (`1.234,56`, `R$ 1.234,56`) e internacional (`1234.56`). Preço vazio, negativo ou ilegível → linha com erro |
| RN-113 | A **pré-visualização não grava nada**. Ela classifica cada linha em: oferta nova de produto já existente; produto novo; preço alterado (com o antigo e o novo); sem mudança; erro (com o motivo). Lista também as ofertas do fornecedor que não vieram na planilha |
| RN-114 | Reconhecimento do produto, nesta ordem: (1) oferta já existente do mesmo fornecedor com o mesmo código; (2) EAN igual; (3) marca + código do fabricante iguais; (4) sem correspondência, e a pré-visualização sugere produtos por nome parecido, para o usuário escolher "vincular a um existente" ou "criar novo". Produto que já tem oferta do fornecedor, ativa ou não, não é sugerido, e a tela não deixa continuar com dois vínculos ao mesmo produto |
| RN-115 | Ofertas do fornecedor ausentes na planilha: o usuário escolhe na aplicação entre **manter** ou **desativar**. Nunca são apagadas |
| RN-116 | A aplicação é **atômica** (tudo ou nada), usa a pré-visualização informada (expira em 1 h) e recusa se o catálogo daquele fornecedor mudou depois da pré-visualização (409) |
| RN-117 | A associação de colunas usada fica salva para o fornecedor e é sugerida na próxima importação |

### 4.3 Projetos e itens
| ID | Regra |
|---|---|
| RN-120 | Número do projeto: `AAAA-NNN` por organização e ano (`2026-001`), reiniciando a cada ano; acima de 999 continua `2026-1000`. Atribuído na criação, por contador com bloqueio na transação. Nunca reutilizado, mesmo se o projeto for apagado |
| RN-121 | Só itens **incluídos** são gravados. O checkbox "Incluir" da grade é estado da tela |
| RN-122 | Quantidade: inteiro de 1 a 100.000. Zero, negativo, decimal ou vazio bloqueiam a gravação |
| RN-123 | Todo item gravado está em pelo menos um pacote: Gold, Premium ou os dois. **Gold e Premium são propostas independentes**: o Premium não contém o Gold automaticamente |
| RN-124 | Cada item tem um fornecedor (oferta) escolhido. Ao incluir, o sistema sugere a oferta ativa **mais barata**; o usuário pode trocar. Um produto aparece no máximo uma vez por projeto |
| RN-125 | **Congelamento:** ao incluir o item, copiam-se do catálogo o preço da oferta (`catalog_unit_price`), o código e o nome do produto, a marca, a categoria principal e o fornecedor. Esses valores **não mudam** nas gravações seguintes |
| RN-126 | **Preço editado:** em rascunho, o usuário pode alterar o `unit_price` do item. O preço do catálogo congelado continua guardado para comparação, e a alteração é auditada |
| RN-127 | **Atualizar preços (RF-124):** só em rascunho; recalcula `catalog_unit_price` de todos os itens a partir das ofertas atuais e também o `unit_price` dos itens **sem** preço editado. Itens com preço editado mantêm o preço editado. Itens cuja oferta foi desativada são listados no resultado. Auditado |
| RN-128 | Totais: `total do item no pacote = quantidade × unit_price` se o item estiver no pacote, senão 0. `Subtotal Gold = Σ total Gold`, `Subtotal Premium = Σ total Premium`. Calculados pelo servidor (colunas geradas no banco). O cliente nunca envia totais |
| RN-129 | Status: `draft` (editável) → `finalized` (somente leitura). Reabrir exige justificativa (10–500 caracteres) e é auditado. Fotos e marcação "incluir na proposta" continuam editáveis em projeto finalizado |
| RN-130 | Apagar: só projetos em `draft`, removendo itens, fotos (inclusive os arquivos) e exportações. Projetos `finalized` só podem ser **arquivados** (somem da lista padrão, filtro "arquivados") |
| RN-131 | Edição com `revision`: divergência → 409 `REVISION_CONFLICT` |
| RN-132 | Dados do cliente: nome obrigatório (1–180); endereço, contato, atenção e e-mail opcionais; quantidade de apartamentos, inteiro de 0 a 100.000. `customer_id` opcional vincula a um cliente cadastrado; os dados digitados ficam no projeto, mesmo que o cadastro do cliente mude |
| RN-133 | Limite de **500 itens** por projeto |

### 4.4 Fotos
| ID | Regra |
|---|---|
| RN-140 | Até **200 fotos** por projeto, até 10 MB cada e até 1 GB somados por projeto. Tipos detectados por *magic bytes*: JPEG, PNG, WebP. HEIC fica fora da v1 (o front orienta o usuário a converter ou enviar como JPEG). O 1 GB soma os arquivos gravados, sem as miniaturas. Até **50 megapixels** por foto |
| RN-141 | No envio, o servidor **aplica a rotação EXIF e remove todos os metadados** (inclusive a localização GPS) antes de gravar, e gera uma miniatura WebP de até 400 px no maior lado. A foto é regravada no mesmo formato, em sRGB e sem perder resolução; o arquivo enviado não é guardado |
| RN-142 | Só as fotos marcadas "incluir na proposta" saem no PDF, na ordem definida |
| RN-143 | Chaves no storage: `projects/<org>/<project>/<photoId>` e `…/<photoId>.thumb.webp`. A pasta nunca é servida pelo proxy; o download passa pela API |

### 4.5 Exportação
| ID | Regra |
|---|---|
| RN-160 | **PDF Gold / PDF Premium:** cabeçalho com os dados do cliente e o tipo **GOLD** ou **PREMIUM**; tabela com os itens daquele pacote, agrupados pela categoria principal (na ordem das categorias), com descrição, quantidade, valor unitário e valor total; total geral do pacote; fotos marcadas ao final |
| RN-161 | **O PDF nunca mostra o fornecedor**, nem o preço de catálogo quando o preço foi editado |
| RN-162 | ✅ **Excel da cotação (uso interno):** é o **modelo de cotação da empresa**, preenchido com os itens de **um** pacote. Todas as abas, fórmulas, imagens e páginas do modelo ficam. Entram: número do documento, data, quem exporta (Consultor), pacote (Versão), cliente, endereço, "Att. Sr." e nº de apartamentos (Unidades); por item, descrição, quantidade, valor unitário usado, custo e fornecedor com o código. Total, markup e resumo saem das fórmulas do modelo. O que o projeto não tem (mão de obra, infraestrutura, material de consumo, condições de pagamento) fica como no modelo, para preencher no Excel. Custo, valores e fornecedor ficam nas colunas ocultas do modelo: o **arquivo não vai para o cliente**, e o menu avisa. Sem fotos |
| RN-163 | ✅ Número do documento: `<número do projeto>-G` ou `-P` (ex.: `2026-001-G`), igual no PDF e no Excel. Arquivo do PDF: `<número do documento>.pdf`. Arquivo do Excel, no padrão do modelo: `_AaCota.<número do projeto>.<cliente>.<Gold ou Premium>.PA02.xlsx`, sem os caracteres que o Windows não aceita e com até 100 do nome do cliente. Até a versão 0.15, havia um Excel só, `<número>-INT`, que continua no histórico |
| RN-164 | A exportação usa **sempre os dados gravados**. Pacote sem nenhum item → 422 |
| RN-165 | Cada exportação é registrada (RF-162) e auditada, com a `revision` do projeto exportada |
| RN-167 | ✅ **Senha:** o Excel abre só com a senha do modelo, a mesma em todos os arquivos. Modelo e senha ficam no servidor (ADR-021), nunca no código, no log ou na auditoria. Sem eles, ou com um modelo diferente do esperado, a exportação em Excel responde 503, e o PDF continua |
| RN-168 | ✅ **Bloco na cotação:** cada categoria diz em que bloco do modelo os itens dela entram: CFTV, alarme, cerca elétrica, acesso de pedestres, acesso de veículos, semáforo ou bastão de ronda. Vale o bloco de hoje da categoria principal do item, e não uma cópia. Categoria sem bloco → 422, com o nome dela. Cada bloco tem um número fixo de linhas: CFTV 49 (em duas páginas), alarme e cerca 19, acessos e semáforo 20, ronda 29. Passou → 422, com o que falta |

### 4.6 Custo, markup e tabela de preços geral

> **Markup: ✅ implementado (RF-112, RF-128, RN-134 a RN-138). Tabela geral (RF-110, RF-111, RN-118, RN-119, RN-150 a RN-159) e código do fornecedor (RN-139): ✅.** Decisões do mantenedor em 2026-12-29: o catálogo guarda o custo; os grupos de markup ficam numa aba do Catálogo; no projeto, a pessoa digita o markup; a carga é feita pela tela; entram os itens com custo, menos os marcados "NÃO COTAR"; as categorias saem das seções da planilha. Os pontos em aberto estão em §8.1. O markup completa as RN-125 a RN-127 e RN-162: onde elas dizem "preço de catálogo", vale custo × markup. A oferta sem código (RN-151) completa a RN-102.

**Custo na oferta**
| ID | Regra |
|---|---|
| RN-139 | **Código do fornecedor:** `NNN/AA` (`001/26`), gerado no cadastro, manual ou por importação, em sequência por organização e ano do cadastro (fuso da empresa); recomeça a cada ano, e acima de 999 continua `1000/26`. Sai de um contador travado na transação, não se repete nem se edita. Os já cadastrados foram numerados na ordem do cadastro. Não é o `supplier_code` da oferta (RN-102) |
| RN-118 | O preço da oferta é o **custo** de compra no fornecedor, nunca a venda. As telas passam a dizer "Custo"; na API, o campo continua `priceCents` |
| RN-119 | A oferta tem a **data da cotação** (`price_date`), opcional: a da planilha ou a digitada. Mudar o custo sem informar outra data apaga a antiga. A página do produto mostra a data e destaca custo sem data ou com mais de 12 meses. O destaque não impede o uso no projeto |

**Markup ✅**
| ID | Regra |
|---|---|
| RN-134 | O item congela o custo da oferta (`unit_cost`) e o **markup**, de 1 a 99,999, com até três casas. `catalog_unit_price = custo × markup`, arredondado ao centavo com a metade para cima. Na API e no banco, o markup é inteiro em milésimos (`1600` = 1,6) |
| RN-135 | Em rascunho, a pessoa digita outro markup no item, ou um para todos os itens incluídos de um grupo. No item, o valor unitário é sempre recalculado; pelo grupo, o valor unitário editado à mão fica. Atualizar preços (RF-124) relê o custo e mantém o markup do item. A gravação entra na auditoria como item alterado, com os subtotais |
| RN-136 | **Custo e markup nunca saem no PDF.** O Excel da cotação traz os dois, por item. Quem tem `projects:view` os vê na tela |
| RN-137 | **Grupo de markup:** nome único na organização, sem contar maiúsculas, e valor. Até 100 por organização (422). Só se apaga sem produtos (422). Mudar o valor vale para os próximos itens; os projetos existentes não mudam |
| RN-138 | O produto tem um grupo **ou** um valor próprio, nunca os dois (400). Sem nenhum, o markup é 1: a venda é o preço do fornecedor. É com esse valor que o produto entra no projeto. Produto criado pela importação entra sem markup |

**Importação da tabela geral**
| ID | Regra |
|---|---|
| RN-150 | Arquivo `.xlsx` com várias abas: a pessoa escolhe a aba, e a API sugere a que tem mais linhas com nome, custo e fornecedor. Valem os limites da RN-110. Colunas: nome, custo e fornecedor, obrigatórias; data da cotação, observação, tipo e venda, opcionais. A data, a observação e a venda também são reconhecidas pelo conteúdo, porque a planilha não dá título a todas |
| RN-151 | O **código do produto no fornecedor** (`supplier_code`) passa a ser opcional na oferta, porque a tabela não tem esse código. Quando existe, continua único por fornecedor (RN-102). A importação por fornecedor (RF-107) continua a exigi-lo |
| RN-152 | **Fornecedores:** nomes que só diferem em maiúsculas, acentos ou espaços são o mesmo. Para cada nome, a pessoa escolhe vincular a um cadastrado, criar ou ignorar as linhas; nomes parecidos são sugeridos, nunca unidos sozinhos. A escolha fica salva para a próxima importação |
| RN-153 | **Ficam fora**, listadas com o motivo: linha sem custo ou com custo zero, sem fornecedor, ou com "NÃO COTAR" na observação. Linha "saiu de linha" entra com aviso. Data inválida ou no futuro é ignorada, com aviso |
| RN-154 | **Categorias:** cada linha de título (em maiúsculas, sem custo, fornecedor nem fórmula de venda) abre um trecho, que vai até o próximo. A pessoa liga cada trecho a uma categoria (existente ou nova), junta trechos e pode começar outro em qualquer linha, porque os títulos da planilha não separam todos os assuntos. O tipo da linha (CFTV, INFRA), quando existe, vale mais que o trecho. Produto existente não muda de categoria |
| RN-155 | **Produto:** reconhecido pelo nome igual, sem contar maiúsculas, acentos e espaços; a pré-visualização sugere nomes parecidos (RN-114). O mesmo nome em fornecedores diferentes é um produto com várias ofertas |
| RN-156 | Mesmo nome e fornecedor em mais de uma linha: vale a de cotação mais recente; no empate, a última. As outras são listadas |
| RN-157 | **Descrição em várias linhas** (ex.: computadores): linhas seguidas só com texto de 60 caracteres ou mais, sem custo, fornecedor nem data e que não são título, juntam-se ao nome da próxima linha com custo, com aviso para conferir. Nome acima de 250 caracteres é erro |
| RN-158 | A aplicação segue a RN-116, com todos os fornecedores da planilha numa transação só. Custo com cotação mais antiga que a do catálogo não substitui o atual; oferta sem data conta pelo dia em que o custo foi gravado. Ofertas que não vieram na planilha são mantidas. A pré-visualização vale 8 horas, porque a conferência é longa, e mudar qualquer produto ou oferta nesse tempo exige enviar de novo (409) |
| RN-159 | **Markup:** a fórmula de venda diz o conjunto de cada linha: a célula que multiplica o custo (`J7`) ou um valor fixo (`1,5`). Para cada conjunto, inclusive o das linhas sem fórmula reconhecida, a pessoa escolhe um grupo, um valor ou nenhum markup. O valor fixo vira valor próprio do produto. Produto existente não muda de markup |

**Modelo de dados do markup ✅:** tabela `markup_groups` (`name`, `markup_millis`, `revision`; uq (`organization_id`, lower(`name`))); `products` ganha `markup_group_id?` e `markup_millis?`, com ck de só um dos dois; `project_items` ganha `unit_cost numeric(12,2)`, `markup_millis` e `markup_group_name?`, com ck de `catalog_unit_price` = custo × markup.

**Modelo de dados da importação ✅:** `supplier_offers` ganha `price_date date?`, e `supplier_code` aceita nulo; a cópia `supplier_code` do item aceita nulo; `catalog_imports` ganha `kind` (`supplier`/`price_table`), e `supplier_id` fica nulo na tabela geral; tabela nova `supplier_import_aliases` (nome normalizado → fornecedor, ou nulo para ignorar).

**Dados existentes:** os itens dos projetos atuais recebem markup 1 e `unit_cost = catalog_unit_price`, e os produtos ficam sem markup, então nenhum valor muda até alguém escolher um markup.

**Contratos do markup ✅:** `GET/POST /api/catalog/markup-groups`, `PATCH/DELETE /api/catalog/markup-groups/{id}` (`catalog:view` / `:edit`). `MarkupGroup` = `{ id, name, markupMillis, productsCount, revision, createdAt, updatedAt }`. `Product` ganha `markupGroupId` e `markupMillis`; `ProjectItem`, `unitCostCents`, `markupMillis` e `markupGroupName`; o item do `PUT`, `markupMillis?` (ausente: o do item ou, em item novo, o do catálogo); `product-search`, `markupMillis` e `markupGroupName`. Auditoria: `markup_group.created/updated/deleted`.

**Contratos da importação ✅:** `POST /api/catalog/price-table-imports` (`catalog:edit`, multipart com `file`, `sheet?` e `mapping?`) → `PriceTablePreview`: linhas, fornecedores com nomes parecidos, trechos, tipos e conjuntos de markup. `POST /api/catalog/price-table-imports/{importId}/apply` com `{ suppliers, sections, types, markups, rows }` → contagens. `Offer` ganha `priceDate`, e `supplierCode` aceita nulo na oferta, no item do projeto e no `product-search`. Auditoria: `catalog.import_previewed/applied`, mais `supplier.created` e `category.created` para cada um criado.

---

## 5. Modelo de dados

Convenções do `AGENTS.md` §4.3. Toda tabela tem `organization_id`, e toda FK de tabela filha é **composta com `organization_id`**. Dinheiro em `numeric(12,2)`; totais em `numeric(14,2)`.

| Tabela | Colunas principais | Restrições e índices |
|---|---|---|
| `supplier_code_counters` | `year`, `last_seq` | pk (`organization_id`, `year`). Último código dado no ano (RN-139) |
| `suppliers` | `code_year`, `code_seq` (RN-139), `name`, `document?`, `active`, `revision` | uq (`organization_id`, `code_year`, `code_seq`); uq (`organization_id`, `document`) quando não nulo; ix (`organization_id`, `name`) |
| `categories` | `name`, `slug`, `sort_order`, `quote_block?` (RN-168), `active`, `revision` | uq (`organization_id`, `slug`); ck `quote_block` |
| `products` | `name`, `description?`, `brand?`, `manufacturer_code?`, `ean?`, `primary_category_id`, `active`, `revision` | uq (`organization_id`, `ean`) parcial; uq (`organization_id`, lower(`brand`), lower(`manufacturer_code`)) parcial; FK composta da categoria principal; ix (`organization_id`, `name`). Busca com `ILIKE` dentro da organização; o índice de trigramas em `name` só entra se a extensão `pg_trgm` for aprovada |
| `product_categories` | `product_id`, `category_id` | PK (`organization_id`, `product_id`, `category_id`); ck: a categoria principal precisa existir aqui (garantido no service + teste) |
| `supplier_offers` | `product_id`, `supplier_id`, `supplier_code`, `price numeric(12,2)`, `price_updated_at`, `active`, `revision` | uq (`organization_id`, `supplier_id`, `supplier_code`); uq (`organization_id`, `supplier_id`, `product_id`); ck `price >= 0` |
| `offer_price_history` | `offer_id`, `old_price?`, `new_price`, `source` (`manual`/`import`), `import_id?` (FK para `catalog_imports`), `changed_by?`, `changed_at` | ix (`organization_id`, `offer_id`, `changed_at`, `id`); ck `source`; ck preços `>= 0`; ck `import_id` só com `source = import` |
| `supplier_import_mappings` | `supplier_id`, `mapping jsonb` (campo → título da coluna) | PK (`organization_id`, `supplier_id`) |
| `catalog_imports` | `supplier_id`, `status` (`previewed`/`applied`/`expired`), `file_name`, `preview jsonb?` (apagado ao aplicar ou expirar), `summary jsonb` (contagens), `catalog_version`, `expires_at`, `applied_at?`, `created_by?` | ix (`organization_id`, `created_at`); ck status; ck `preview` só em `previewed`; ck `applied_at` só em `applied` |
| `project_number_counters` | `year`, `last_seq` | PK (`organization_id`, `year`) |
| `projects` | `number_year`, `number_seq`, `name`, `customer_id?`, `customer_name`, `customer_address?`, `customer_contact?`, `customer_attention?`, `customer_email?`, `apartments_count?`, `notes?`, `status` (`draft`/`finalized`), `archived_at?`, `revision`, `created_by` | uq (`organization_id`, `number_year`, `number_seq`); ix (`organization_id`, `updated_at`, `id`); ck status; ck arquivado só se finalizado (RN-130); ck `apartments_count` |
| `project_items` | `project_id`, `product_id`, `supplier_offer_id?`, `supplier_id`, snapshots (`product_name`, `product_code`, `brand`, `category_id`, `category_name`, `category_sort`, `supplier_name`, `supplier_code`), `quantity`, `catalog_unit_price`, `unit_price`, `price_overridden`, `included_gold`, `included_premium`, `total_gold`, `total_premium` (geradas), `sort_order` | uq (`organization_id`, `project_id`, `product_id`); ck `quantity between 1 and 100000`; ck `included_gold or included_premium`; ck preços `>= 0`; ck `price_overridden` = preços diferentes |
| `project_photos` | `project_id`, `object_key`, `thumb_key`, `file_name`, `mime`, `size_bytes`, `width`, `height`, `include_in_proposal`, `sort_order`, `uploaded_by` | ix (`organization_id`, `project_id`, `sort_order`); ck tipo, tamanho e dimensões |
| `project_exports` | `project_id`, `tier` (`gold`/`premium`; `internal` só nas antigas), `format` (`pdf`/`xlsx`), `document_number`, `project_revision`, `created_by`, `created_at` | ix (`organization_id`, `project_id`, `created_at`, `id`); ck pacote e formato |

Colunas geradas (PostgreSQL):
```sql
total_gold    numeric(14,2) generated always as (case when included_gold    then quantity * unit_price else 0 end) stored
total_premium numeric(14,2) generated always as (case when included_premium then quantity * unit_price else 0 end) stored
```

---

## 6. Contratos de API

Convenções do `SPEC.md` §8.1: cursor, `revision`, envelope de erro e valores monetários em **centavos inteiros**.

### 6.1 Catálogo
| Método e caminho | Escopo | Observações |
|---|---|---|
| `DELETE /api/catalog/suppliers/{id}`, `DELETE /api/catalog/products/{id}` ✅ | `catalog:edit` | 204; em algum projeto → 422 (RN-104) |
| `POST /api/catalog/products/delete`, `.../suppliers/delete`, `.../categories/delete` ✅ | `catalog:edit` | `{ ids }` (1 a 100) → 200 `{ deleted, kept: [{ id, name, reason }] }`, com `reason` `in_project` ou `has_products` (RN-166) |
| `GET/POST /api/catalog/suppliers`, `PATCH /api/catalog/suppliers/{id}` ✅ | `catalog:view` / `:edit` | Lista paginada com `q`, `active`, `limit`, `cursor`. `code` é gerado e só de leitura (RN-139); `offersCount` é o número de ofertas. Desativar via `PATCH { active: false }` |
| `GET/POST /api/catalog/categories`, `PATCH /api/catalog/categories/{id}` ✅ | `catalog:view` / `:edit` | Lista inteira, sem paginação (RN-108), na ordem de `sortOrder`. Reordenar via `sortOrder`; desativar via `active`; `quoteBlock` (RN-168): `cctv`, `alarm`, `electric_fence`, `pedestrian_access`, `vehicle_access`, `traffic_light`, `guard_tour` ou `null` |
| `GET /api/catalog/products` ✅ | `catalog:view` | `q`, `categoryId`, `supplierId`, `active`, `limit`, `cursor`. Cada produto traz as ofertas |
| `GET /api/catalog/products/{id}` ✅ | `catalog:view` | Um produto, com as ofertas. É o que a tela relê depois de um 409 |
| `POST /api/catalog/products`, `PATCH /api/catalog/products/{id}` ✅ | `catalog:edit` | Com `primaryCategoryId` e `categoryIds` |
| `POST /api/catalog/products/{id}/offers`, `PATCH /api/catalog/offers/{id}` ✅ | `catalog:edit` | `priceCents`; a mudança de preço gera histórico |
| `GET /api/catalog/offers/{id}/price-history` ✅ | `catalog:view` | Paginado, do mais recente para o mais antigo |
| `GET /api/catalog/imports/template` ✅ | `catalog:view` | Modelo `.xlsx` |
| `GET /api/catalog/suppliers/{id}/import-mapping` ✅ | `catalog:edit` | Associação salva |
| `POST /api/catalog/suppliers/{id}/imports` ✅ | `catalog:edit` | multipart (`file` + `mapping` opcional) → `{ importId, expiresAt, fileName, headerLine, detectedColumns, mapping, missingFields, summary, rows[], missingOffers[] }`. 10 por minuto por usuário |
| `POST /api/catalog/imports/{importId}/apply` ✅ | `catalog:edit` | `{ decisions: [{ row, action: 'link'|'create'|'skip', productId?, categoryId? }], missingOffers: 'keep'|'deactivate', defaultCategoryId? }` → contagens. 10 por minuto por usuário |

**Contratos do catálogo (B12):**
- `Supplier` = `{ id, name, document, active, revision, createdAt, updatedAt }`.
- `CatalogCategory` = `{ id, name, slug, sortOrder, active, revision, createdAt, updatedAt }`.
- `Product` = `{ id, name, description, brand, manufacturerCode, ean, primaryCategoryId, categoryIds, active, offers: Offer[], revision, createdAt, updatedAt }`.
- `Offer` = `{ id, productId, supplierId, supplierName, supplierCode, priceCents, priceUpdatedAt, active, revision, createdAt, updatedAt }`.
- `OfferPriceChange` = `{ id, oldPriceCents | null, newPriceCents, source, changedByName | null, changedAt }`.

**Regras detalhadas do catálogo (B12):**
- **Limites:** nome de fornecedor ≤ 180, de categoria ≤ 80 e de produto ≤ 250; `description` ≤ 1000; `brand` e `manufacturerCode` ≤ 80; `supplierCode` ≤ 80; `slug` ≤ 60 (`a-z`, `0-9`, hífen); `sortOrder` de 0 a 10.000; até 20 categorias por produto; `priceCents` de 0 a 999.999.999.999 (o que cabe em `numeric(12,2)`). Campo desconhecido → 400. Texto opcional vazio vira `null`.
- **CNPJ do fornecedor:** opcional, com ou sem pontuação, gravado sem ela. Aceita o CNPJ alfanumérico (12 letras ou números e 2 dígitos). O formato e os dígitos verificadores são conferidos nos dois formatos (400). Um só caractere repetido não vale.
- **EAN:** 8, 12, 13 ou 14 dígitos, sem conferir o dígito verificador.
- **Categoria:** sem `slug`, ele sai do nome (sem acento, em minúsculas, com hífen); sem `sortOrder`, ela vai para o fim. Slug repetido → 409. Mudar o nome não muda o slug.
- **Alterar:** exige `revision` (409 `REVISION_CONFLICT`). Só mudam os campos enviados, e `categoryIds` substitui a lista. Sem mudança real, nada é gravado e a `revision` não muda.
- **Categoria principal fora de `categoryIds`** (RN-103) → 400. No `PATCH`, vale a combinação do enviado com o gravado.
- **Categoria ou fornecedor inexistente ou de outra organização** (RN-109) → 400 com "não encontrado", no campo `body.categoryIds` ou `body.supplierId`. Produto ou oferta no caminho → 404.
- **Oferta:** o fornecedor e o produto de uma oferta não mudam. Uma oferta por fornecedor em cada produto. O cadastro já grava a primeira linha do histórico, com `oldPriceCents` nulo.
- **Busca de produtos:** `q` acha parte do nome ou da marca, sem maiúsculas nem acentos, e parte do código do fabricante, do EAN ou do código em um fornecedor. `categoryId` vale para qualquer categoria do produto, e `supplierId`, para qualquer oferta, ativa ou não. As ofertas vêm todas, com `active`, na ordem do nome do fornecedor.
- Desativar um fornecedor ou uma categoria não desativa as ofertas nem os produtos dele. Quem monta projetos (RF-123) considera ativa só a oferta ativa de produto e fornecedor ativos.

**Regras detalhadas da importação (B13):**
- **Arquivo:** o tipo vem do conteúdo, não do nome. Nem `.xlsx` nem texto, `.xls` antigo ou com senha → 415; acima de 5 MB → 413; mais de 5.000 linhas, ilegível, vazio ou acima dos limites de proteção → 422. Linhas em branco não contam. Colunas depois da 100ª são ignoradas.
- **Proteção do `.xlsx`:** a biblioteca de leitura não usa o índice do zip, então a API confere o índice, descompacta com teto real e entrega a ela um zip novo, só com os XML da planilha. Índice que mente sobre um tamanho → 422. A leitura roda em uma thread à parte, uma por vez, com até 512 MB e 20 s. Fórmula nunca é calculada: vale o último resultado salvo no arquivo.
- **Cabeçalho:** procurado nas 30 primeiras linhas com conteúdo. `mapping` = `{ columns: { supplierCode, name, price, brand?, manufacturerCode?, ean?, category? }, headerLine? }`, com o título da coluna em cada campo. Coluna sem título vira `Coluna N`; título repetido ganha `(2)`.
- **Ordem da associação:** a enviada; a salva do fornecedor, se a planilha tiver todas as colunas dela; a detectada pelos títulos. Se faltar coluna obrigatória na detecção, a resposta é 200 com `importId` nulo, `missingFields` e as colunas, para a tela associar e enviar de novo. Associação enviada incompleta, repetida ou com coluna inexistente → 400.
- **Preço:** texto com um ponto e três dígitos é milhar (`1.234` = R$ 1.234,00). Com uma vírgula e três dígitos (`1,234`) é ambíguo e vira erro. Mais de duas casas arredonda, com a metade para cima. Zero é aceito.
- **Reconhecimento:** a importação nunca muda nome, marca, EAN ou categoria de um produto existente, só ofertas. Produto desativado também é reconhecido, com aviso.
- **Erro na linha:** código, nome ou preço inválido; código, produto, EAN ou marca + código do fabricante já usado em linha anterior; produto que já tem oferta do fornecedor com outro código. EAN inválido e categoria desconhecida são só aviso, e o dado é ignorado.
- **Oferta desativada que volta na planilha** é reativada (`reactivates`). Para não reativar, ignore a linha.
- **Ausentes:** só ofertas ativas que não aparecem em nenhuma linha, nem nas com erro. Um preço ilegível não desativa a oferta.
- **Decisões:** toda linha `new_product` exige `link`, `create` ou `skip`; sem isso → 400 com os números das linhas. `new_offer` aceita `link` com outro produto ou `skip`; as demais, só `skip`. `row` é o `line` da pré-visualização.
- **Categoria do produto criado:** a da decisão; a da planilha, se existir no catálogo (nome ou slug); `defaultCategoryId`. Sem nenhuma → 400.
- **409 na aplicação:** já aplicada, expirada, ou alguma oferta do fornecedor criada ou alterada depois da leitura. Produto cadastrado no intervalo com o mesmo EAN também responde 409, e nada é gravado.
- **Associação salva** só quando a importação é aplicada.

### 6.2 Projetos
| Método e caminho | Escopo | Observações |
|---|---|---|
| `GET /api/projects` ✅ | `projects:view` | `q`, `status`, `archived`, `limit`, `cursor` → resumo com `number` (`2026-001`), subtotais em centavos |
| `POST /api/projects` ✅ | `projects:edit` | `{ name, customer: {...}, notes? }` → 201 com `number`, sem itens |
| `GET /api/projects/{id}` ✅ | `projects:view` | Completo: itens agrupados e subtotais. `photos` traz os dados das fotos, na ordem. `exports` traz as 20 últimas exportações |
| `PUT /api/projects/{id}` ✅ | `projects:edit` | `{ revision, name, customer: {...}, notes?, items: [{ productId, supplierOfferId?, quantity, unitPriceCents?, includedGold, includedPremium }] }`. Substitui a lista de itens, preservando os snapshots dos itens que continuam (RN-125) |
| `GET /api/projects/product-search` ✅ | `projects:edit` | `q`, `categoryId`, `productIds`, `limit`, `cursor`: produtos ativos com ofertas ativas, indicando a mais barata |
| `POST /api/projects/{id}/refresh-prices` ✅ | `projects:edit` | `{ revision }` → itens alterados e itens sem oferta ativa |
| `POST /api/projects/{id}/finalize` · `/reopen` ✅ | `projects:edit` | `reopen` exige `{ revision, reason }` |
| `POST /api/projects/{id}/archive` · `DELETE /api/projects/{id}` ✅ | `projects:edit` | `DELETE` só para `draft` (422 caso contrário) |

**Contratos dos projetos (B14):**
- `ProjectSummary` = `{ id, number, name, customerName, status, archivedAt, subtotalGoldCents, subtotalPremiumCents, revision, createdAt, updatedAt }`.
- `Project` = os campos do resumo, sem `customerName`, mais `customer: { customerId, name, address, contact, attention, email, apartmentsCount }`, `notes` e `groups: [{ categoryId, categoryName, items: ProjectItem[] }]`.
- `ProjectItem` = `{ id, productId, productName, productCode, brand, supplierOfferId, supplierId, supplierName, supplierCode, quantity, catalogUnitPriceCents, unitPriceCents, priceOverridden, includedGold, includedPremium, totalGoldCents, totalPremiumCents, sortOrder }`.
- `refresh-prices` → `{ project, changed: [{ productId, productName, oldCatalogUnitPriceCents, catalogUnitPriceCents, oldUnitPriceCents, unitPriceCents }], unavailable: [{ productId, productName, supplierName }] }`.
- `product-search` → `{ items: [{ productId, name, brand, manufacturerCode, categoryId, categoryName, cheapestOfferId, offers: [{ offerId, supplierId, supplierName, supplierCode, priceCents }] }], nextCursor }`.
- As outras escritas respondem o `Project` completo; `DELETE`, 204.

**Regras detalhadas dos projetos (B14):**
- **Limites:** `name` do projeto e do cliente de 1 a 180; `address` ≤ 300; `contact` e `attention` ≤ 120; `email` ≤ 254, em formato válido; `notes` ≤ 2000. Campo desconhecido → 400, inclusive total enviado pelo cliente. Texto opcional ausente ou vazio vira `null`, também no `PUT`, que substitui tudo.
- **Número:** o ano é o do fuso da empresa (`AUVO_TIMEZONE`), não o UTC. O contador avança na transação da criação: se ela falha, o número não se perde.
- **Item que continua:** mesmo produto, com a mesma oferta ou sem `supplierOfferId`. Mantém a cópia congelada, mesmo que a oferta, o produto ou o fornecedor tenham sido desativados. Mudam só quantidade, pacotes, preço usado e posição.
- **Inclusão:** produto novo ou troca de fornecedor. Exige oferta, produto e fornecedor ativos; senão, 400 em `body.items.N.productId` (produto sem nenhuma oferta disponível) ou `body.items.N.supplierOfferId`. Categoria desativada não impede. `productCode` é o código do fabricante.
- **Preço:** `unitPriceCents` ausente = o preço de catálogo congelado do item. Para manter um preço editado, ele precisa ser enviado. `priceOverridden` é sempre "preço usado diferente do de catálogo", conferido também pelo banco.
- **Atualizar preços:** muda só preços, nunca nomes, categoria ou fornecedor. Um preço editado que fica igual ao novo preço de catálogo deixa de contar como editado. Item sem oferta ativa não muda. Sem nenhuma mudança, nada é gravado.
- **Total acima de R$ 999.999.999.999,99** em um pacote → 400 no `PUT` e 422 na atualização de preços.
- **Ordem:** `sortOrder` é a posição na lista enviada. No `GET`, as categorias seguem a ordem congelada no item, e os itens, o `sortOrder`.
- **Status:** ação que não cabe no status atual → 422. Finalizar um projeto sem itens é permitido. Arquivar exige projeto finalizado e não arquivado. Reabrir um projeto arquivado também o desarquiva: é o caminho de volta.
- **Lista:** `archived` ausente ou `false` esconde os arquivados; `true` mostra só eles. `q` acha parte do nome do projeto ou do cliente, sem maiúsculas nem acentos, e parte do número.
- **Busca de produtos:** lista plana e paginada, na ordem da categoria principal e do nome; a tela agrupa por `categoryId`. `q` olha nome, marca, código do fabricante, EAN e código nas ofertas ativas. `categoryId` vale para qualquer categoria do produto. `productIds`, até 100 ids separados por vírgula, traz só esses produtos: é como a tela lê as ofertas de hoje dos itens já salvos.
- **Sem mudança real** no `PUT`, nada é gravado e a `revision` não muda.

### 6.3 Fotos
| Método e caminho | Escopo | Observações |
|---|---|---|
| `POST /api/projects/{id}/photos` ✅ | `projects:edit` | multipart, 1 arquivo no campo `file`; até 60 por minuto por usuário → 201 com os dados da foto |
| `PATCH /api/projects/{id}/photos/{photoId}` ✅ | `projects:edit` | `{ includeInProposal?, sortOrder? }`; `sortOrder` é a nova posição, a partir de 0 |
| `PUT /api/projects/{id}/photos/order` ✅ | `projects:edit` | `{ photoIds: [...] }` com exatamente as fotos do projeto (senão 422) → `{ items }` |
| `DELETE /api/projects/{id}/photos/{photoId}` ✅ | `projects:edit` | Remove os dois arquivos |
| `GET /api/projects/{id}/photos/{photoId}` · `/thumb` ✅ | `projects:view` | Stream; `Cache-Control: private, max-age=3600` e `Vary: Cookie` |

**Regras detalhadas das fotos (B15):**
- **Tipo e nome:** o tipo vem dos primeiros bytes; outro → 415. O nome gravado leva a extensão do tipo verdadeiro (um PNG chamado `sala.jpg` vira `sala.png`).
- **Recusas (422):** foto ilegível ou cortada, acima de 50 megapixels, PNG acima de 10 MB depois de regravado (JPEG e WebP baixam a qualidade para caber), 201ª foto ou mais de 1 GB no projeto. A conferência dos limites trava o projeto, então envios simultâneos não os ultrapassam.
- **Carga:** duas fotos tratadas por vez na API (acima de 20 megapixels, uma) e até 20 na espera; além disso, 503 com pedido de nova tentativa.
- **Marcação e ordem:** a foto entra desmarcada e no fim da lista. As posições ficam sempre seguidas, a partir de 0, também depois de remover.
- **Status e `revision`:** fotos mudam em rascunho, finalizado e arquivado (RN-129). Não mudam a `revision` nem a data de atualização do projeto.
- **Falhas:** se o registro não for gravado, os arquivos são apagados. Se apagar um arquivo falhar depois da remoção, ele fica órfão e o erro vai para o log.

### 6.4 Exportação
| Método e caminho | Escopo | Observações |
|---|---|---|
| `POST /api/projects/{id}/exports` ✅ | `projects:edit` | `{ tier: 'gold'|'premium', format: 'pdf'|'xlsx' }` → arquivo para download (nome na RN-163); até 10 por minuto por usuário |
| `GET /api/projects/{id}/exports` ✅ | `projects:view` | Histórico, da mais recente para a mais antiga; paginação por cursor |

**Regras detalhadas da exportação (B16):**
- **O arquivo não é guardado:** fica só o registro. Exportar de novo gera o documento com os dados do momento e o **mesmo número**; a `revision` e a data distinguem as versões no histórico.
- **Fotos (P1):** com mais de 24 marcadas, a exportação do PDF é recusada (422), em vez de sair com fotos a menos. Foto sem arquivo ou ilegível também → 422, com o nome dela. O Excel não leva fotos.
- **PDF:** o cabeçalho leva a logo da Zartic (versão para fundo branco). A descrição é o nome do produto. Marca, código do fabricante e observações do projeto não saem. Rascunho e finalizado geram o mesmo documento.
- **Excel:** os itens de cada bloco seguem a ordem das categorias e, dentro delas, a do projeto. A descrição é o nome do produto; a que não cabe na linha continua na de baixo, e quantidade e valores ficam na última, como no modelo. Texto vai como texto, nunca como fórmula. O kit de exemplo do bloco de ronda sai quando o projeto tem itens nele. Os totais são fórmulas do modelo, calculadas quando o arquivo é aberto (no modo protegido do Excel, depois de "Habilitar edição").
- **Data do documento:** a da exportação, no fuso da empresa.
- **Carga:** um PDF por vez, com até 20 s e 512 MB, numa thread à parte; até 10 na espera. Além disso, 503 com pedido de nova tentativa.

### 6.5 Auditoria
Já gravadas (B12): as ações de `supplier`, `category`, `product` e `offer`. Desativar e reativar entram como `updated`. Mudar o preço grava `offer.price_changed`; mudar outro campo da oferta, `offer.updated`; os dois na mesma chamada, os dois eventos.

Já gravadas (B13): `catalog.import_previewed` e `catalog.import_applied`, só com o fornecedor e contagens (na pré-visualização, linhas e erros; na aplicação, o que foi criado, alterado, reativado e desativado, e os erros), sem o conteúdo da planilha. As mudanças de cada oferta ficam no histórico de preços, com `source = import`, e não geram eventos próprios.

Já gravadas (B16): `project.exported`, com o número do documento e a `revision`.

Já gravadas (B15): `project.photo_uploaded` e `project.photo_deleted`, com o projeto, o nome, o tipo e o tamanho. Marcar para a proposta e reordenar não geram evento. `project.deleted` traz também quantas fotos havia.

Já gravadas (B14): as ações de `project`, menos fotos e exportação. `project.updated` traz os campos alterados, os subtotais e quantos itens entraram, mudaram e saíram. Endereço, contato, atenção, e-mail e observações entram só pelo nome do campo, sem o valor. Cada preço editado na gravação gera um `project.item_price_overridden`.

Lista completa: `supplier.created/updated/deleted`, `category.created/updated/deleted`, `product.created/updated/deleted`, `offer.created/updated`, `offer.price_changed`, `catalog.import_previewed`, `catalog.import_applied`, `project.created`, `project.updated`, `project.item_price_overridden`, `project.prices_refreshed`, `project.finalized`, `project.reopened`, `project.archived`, `project.deleted`, `project.photo_uploaded`, `project.photo_deleted`, `project.exported`.

---

## 7. Telas (front)

Produtos, Fornecedores e Categorias têm, com `catalog:edit`, uma caixa por linha, "Marcar todos" e "Excluir marcados" (RF-113).

| Tela | Conteúdo |
|---|---|
| **Catálogo › Produtos** ✅ | Busca e filtros; tabela com produto, marca, categoria principal, menor preço e nº de fornecedores (só oferta ativa de fornecedor ativo); formulário com categorias, aberto também pela lista, de onde se exclui o produto (RN-104). Cada produto tem a própria página, com as ofertas e o histórico de preços |
| **Catálogo › Fornecedores / Categorias** ✅ | Lista + formulário. Categorias com reordenação por botões, também pelo teclado, e o bloco na cotação (RN-168) no formulário |
| **Catálogo › Markup** ✅ | Lista com nome, valor e nº de produtos; criar, editar e apagar com confirmação. No formulário do produto, seletor com os grupos, "Sem markup" e "Valor próprio" |
| **Catálogo › Importar planilha** ✅ | 1. Escolher fornecedor e arquivo. 2. Associar colunas (pré-preenchida pela associação salva). 3. Pré-visualização por grupo (novos, preços alterados, erros, sem correspondência com "vincular/criar", ausentes com "manter/desativar"). Os sem correspondência que faltam podem ser criados ou ignorados de uma vez, e os produtos novos sem categoria na planilha pedem uma categoria padrão. Linhas de preço alterado, oferta nova ou reativação podem ser ignoradas. 4. Resumo e confirmação. Em 409, a tela refaz a conferência com o mesmo arquivo e mantém as escolhas que ainda cabem. Em `/catalog/importar`, só com `catalog:edit` |
| **Área de Projetos** ✅ | Busca; lista com número, nome, cliente, status, data e subtotais; ações por linha (Abrir, Apagar só em rascunho, Arquivar); botão "Iniciar projeto" (nome do projeto e do cliente; o resto na tela do projeto); filtros de status e "arquivados"; carregamento progressivo. Em `/projects` |
| **Projeto** ✅ | Dados do cliente, com vínculo opcional a um cliente cadastrado (pede `customers:view` ou `reports:view`). Grade agrupada pela categoria principal, com: Incluir, Descrição, Fornecedor (seletor com preços), Quantidade, Markup (editável), Valor unitário (editável, com o calculado ao lado quando diferente), Valor total, Gold, Premium. Busca de produtos e filtro "só incluídos". **Rodapé fixo com Subtotal Gold e Subtotal Premium.** Botões: Atualizar preços (rascunho), Salvar, Próxima, Exportar (PDF e Excel, Gold ou Premium), Finalizar/Reabrir, Descartar. Lista das exportações feitas. Em `/projects/{id}`; **Próxima** leva a `/projects/{id}/fotos` |
| **Fotos** ✅ | Envio múltiplo em fila (3 simultâneos, progresso, nova tentativa, cancelamento), pelo seletor ou arrastando para a página; grade de miniaturas com reordenar (arrastando ou pelas setas), baixar, remover e marcar "incluir na proposta"; contador "N de 200", espaço usado e quantas das 24 da proposta (P1). Em `/projects/{id}/fotos` |

Regras de tela:
- **Próxima** e **Exportar** ficam desabilitados sem o projeto salvo ou com alterações pendentes (*dirty state*). Salvar com sucesso limpa o estado pendente.
- Sair da tela com alterações pendentes pede confirmação: pelos links do app, pelo Voltar do navegador e ao fechar ou recarregar. A importação de planilha segue a mesma regra depois da pré-visualização, também ao voltar para as colunas com escolhas feitas.
- Salvar congela o preço atual da oferta (RN-125). Se ele mudou desde que a tela o mostrou, a mensagem diz de quanto para quanto.
- Projeto finalizado abre em somente leitura (dados e itens). Fotos continuam editáveis.
- Valores exibidos em `pt-BR` (`R$ 1.000,00`) e calculados em centavos inteiros. O campo de preço aceita `1.234,56`, `1234,5` e `1.234`; ponto como decimal (`10.50`) é recusado.
- Na grade, um item incluído sem Gold nem Premium mostra erro e bloqueia o Salvar (RN-123).
- Marcar Gold ou Premium num produto que não está no projeto já o inclui, com quantidade 1. Marcar só "Incluir" deixa os pacotes para a pessoa escolher.
- Com "Só incluídos" (marcado ao abrir um projeto que já tem itens), a grade segue a ordem do documento. Sem ele, junta os itens e os produtos do catálogo, por nome. O item desmarcado continua na grade, com o que foi digitado, até salvar.
- Trocar o fornecedor troca o valor unitário pelo preço da oferta. Voltar ao fornecedor salvo traz de volta o preço congelado (RN-125); se o de hoje for outro, o seletor mostra os dois.
- Finalizar, Atualizar preços e Exportar pedem o projeto sem alterações pendentes.
- Fotos: HEIC, outro tipo, arquivo vazio, acima de 10 MB e sem vaga são recusados na tela, com o motivo, e o resto do lote segue.
- Fotos: falha de rede ou servidor ocupado tenta de novo sozinho até 3 vezes (1, 3 e 9 s). Ao passar de 60 envios por minuto, a fila inteira espera 15 s e continua. Foto recusada pela API não é repetida.
- Fotos: quando a resposta se perde, a tela procura a foto no projeto pelo nome antes de enviar de novo. Se a API ainda estiver gravando, ou se outra de mesmo nome estiver no ar ou já tiver ficado sem resposta, envia de novo: pode repetir, e a cópia aparece na grade.
- Fotos: cancelar com o arquivo já entregue apaga a foto assim que a API responde. Se a sessão terminar, a fila para.
- Fotos: o lote fica na ordem em que foi escolhido, mesmo que os envios terminem fora dela. Sair com envios pendentes pede confirmação; as já enviadas ficam.
- No 409, "Recarregar" traz a versão atual e mantém o que a pessoa mudou, item a item e campo a campo.

---

## 8. Premissas confirmadas

Confirmadas pelo mantenedor em 2026-12-25.

| # | Premissa | Impacto se mudar |
|---|---|---|
| P1 | Até 24 fotos marcadas "incluir na proposta" saem no PDF (2 por página). Acima disso, a exportação é recusada (decisão do mantenedor em 2026-12-25) | Tamanho e layout do PDF |
| P2 | HEIC (padrão do iPhone) não é aceito na v1 | Conversão no servidor (biblioteca com suporte a HEIF) |
| P3 | Exportar é permitido em rascunho e em finalizado; o registro guarda a `revision` exportada | Exigir finalizar antes de exportar |
| P4 | O Excel é de **uso interno**: traz custo, markup e fornecedor nas colunas ocultas do modelo, e abre com senha (RN-162, RN-167). Decisão do mantenedor em 2026-12-29, no lugar da planilha com o aviso no cabeçalho | Retirar custo e fornecedor do Excel |

### 8.1 Pontos em aberto (custo, markup e tabela geral)

| # | Pergunta | Proposta |
|---|---|---|
| A2 | Os preços já cadastrados no piloto são custo ou venda? Se forem venda, escolher um markup para esses produtos aplicaria a margem duas vezes | Conferir antes de dar markup a eles |
