# Rotas × escopos

> Gerado por `apps/api/test/integration/route-access.test.ts` a partir do OpenAPI (`x-access`, escrito pelo guard). Não edite à mão.
> Rota nova ou acesso alterado: rode `pnpm --filter @zartic360/api test route-access -u` e revise a diferença no PR.

- **Quem:** tipo de principal aceito. Conta de serviço só entra onde a rota declara (`principals: ['service']`).
- **Escopos:** todos os listados, salvo "qualquer um". Proprietário tem todos os escopos.
- **CSRF:** exige `X-CSRF-Token` (usuário com cookie em método não seguro).
- **Corpo:** limite do corpo da requisição. Leituras não têm corpo.
- **Limite de taxa:** "global por IP" = `RATE_LIMIT_MAX_PER_MINUTE` (padrão 300/min). O limite por principal soma-se ao limite por IP.

| Método | Caminho | Resumo | Quem | Escopos | CSRF | Corpo | Limite de taxa |
|---|---|---|---|---|---|---|---|
| GET | `/api/admin/audit` | Consultar a trilha de auditoria | usuário | `admin:view` | não | — | global por IP |
| GET | `/api/admin/service-accounts` | Listar contas de serviço | usuário | `admin:view` | não | — | global por IP |
| POST | `/api/admin/service-accounts` | Criar conta de serviço | usuário | `admin:edit` | sim | 2 MiB (padrão) | global por IP |
| DELETE | `/api/admin/service-accounts/{id}` | Revogar conta de serviço | usuário | `admin:edit` | sim | 2 MiB (padrão) | global por IP |
| GET | `/api/admin/users` | Listar usuários da organização | usuário | `admin:view` | não | — | global por IP |
| PATCH | `/api/admin/users/{id}` | Alterar nome, permissões ou status | usuário | `admin:edit` | sim | 2 MiB (padrão) | global por IP |
| DELETE | `/api/admin/users/{id}` | Cancelar convite | usuário | `admin:edit` | sim | 2 MiB (padrão) | global por IP |
| POST | `/api/admin/users/{id}/invitations` | Reenviar convite | usuário | `admin:edit` | sim | 2 MiB (padrão) | global por IP |
| POST | `/api/admin/users/invitations` | Convidar usuário | usuário | `admin:edit` | sim | 2 MiB (padrão) | global por IP |
| GET | `/api/articles` | Listar os Artigos 360 | usuário | `articles:view` | não | — | global por IP |
| POST | `/api/articles` | Criar artigo | usuário | `articles:edit` | sim | 2 MiB (padrão) | global por IP |
| GET | `/api/articles/{id}` | Ler um artigo | usuário | `articles:view` | não | — | global por IP |
| PATCH | `/api/articles/{id}` | Alterar, ativar ou desativar artigo | usuário | `articles:edit` | sim | 2 MiB (padrão) | global por IP |
| DELETE | `/api/articles/{id}` | Excluir artigo | usuário | `articles:edit` | sim | 2 MiB (padrão) | global por IP |
| POST | `/api/articles/{id}/files` | Anexar imagem ou PDF | usuário | `articles:edit` | sim | 11 MiB | 30/min por IP |
| GET | `/api/articles/{id}/files/{fileId}` | Abrir imagem ou PDF do artigo | usuário | `articles:view` | não | — | global por IP |
| DELETE | `/api/articles/{id}/files/{fileId}` | Remover imagem ou PDF do artigo | usuário | `articles:edit` | sim | 2 MiB (padrão) | global por IP |
| POST | `/api/auth/invitations/accept` | Aceitar convite e definir a senha | público | — | não | 2 MiB (padrão) | 10/min por IP |
| POST | `/api/auth/login` | Entrar com e-mail e senha | público | — | não | 2 MiB (padrão) | 10/min por IP |
| POST | `/api/auth/logout` | Encerrar a sessão | público | — | sim | 2 MiB (padrão) | global por IP |
| GET | `/api/auth/me` | Usuário autenticado e escopos efetivos | usuário | qualquer usuário autenticado | não | — | global por IP |
| POST | `/api/auth/password` | Trocar a própria senha | usuário | qualquer usuário autenticado | sim | 2 MiB (padrão) | 10/min por IP |
| POST | `/api/auth/refresh` | Renovar a sessão (rotação do refresh token) | público | — | sim | 2 MiB (padrão) | 10/min por IP |
| GET | `/api/catalog/categories` | Listar categorias | usuário | `catalog:view` | não | — | global por IP |
| POST | `/api/catalog/categories` | Criar categoria | usuário | `catalog:edit` | sim | 2 MiB (padrão) | global por IP |
| PATCH | `/api/catalog/categories/{id}` | Alterar, reordenar ou desativar categoria | usuário | `catalog:edit` | sim | 2 MiB (padrão) | global por IP |
| POST | `/api/catalog/categories/delete` | Excluir várias categorias | usuário | `catalog:edit` | sim | 2 MiB (padrão) | global por IP |
| POST | `/api/catalog/imports/{importId}/apply` | Aplicar importação | usuário | `catalog:edit` | sim | 2 MiB (padrão) | global por IP; 10/min por principal |
| GET | `/api/catalog/imports/template` | Baixar modelo de planilha | usuário | `catalog:view` | não | — | global por IP |
| GET | `/api/catalog/markup-groups` | Listar grupos de markup | usuário | `catalog:view` | não | — | global por IP |
| POST | `/api/catalog/markup-groups` | Criar grupo de markup | usuário | `catalog:edit` | sim | 2 MiB (padrão) | global por IP |
| PATCH | `/api/catalog/markup-groups/{id}` | Alterar grupo de markup | usuário | `catalog:edit` | sim | 2 MiB (padrão) | global por IP |
| DELETE | `/api/catalog/markup-groups/{id}` | Apagar grupo de markup | usuário | `catalog:edit` | sim | 2 MiB (padrão) | global por IP |
| PATCH | `/api/catalog/offers/{id}` | Alterar preço, código ou situação da oferta | usuário | `catalog:edit` | sim | 2 MiB (padrão) | global por IP |
| GET | `/api/catalog/offers/{id}/price-history` | Histórico de preços da oferta | usuário | `catalog:view` | não | — | global por IP |
| POST | `/api/catalog/price-table-imports` | Pré-visualizar tabela de preços geral | usuário | `catalog:edit` | sim | 6 MiB | global por IP; 10/min por principal |
| POST | `/api/catalog/price-table-imports/{importId}/apply` | Aplicar tabela de preços geral | usuário | `catalog:edit` | sim | 2 MiB (padrão) | global por IP; 10/min por principal |
| GET | `/api/catalog/products` | Listar produtos com as ofertas | usuário | `catalog:view` | não | — | global por IP |
| POST | `/api/catalog/products` | Cadastrar produto | usuário | `catalog:edit` | sim | 2 MiB (padrão) | global por IP |
| GET | `/api/catalog/products/{id}` | Consultar produto com as ofertas | usuário | `catalog:view` | não | — | global por IP |
| PATCH | `/api/catalog/products/{id}` | Alterar ou desativar produto | usuário | `catalog:edit` | sim | 2 MiB (padrão) | global por IP |
| DELETE | `/api/catalog/products/{id}` | Excluir produto | usuário | `catalog:edit` | sim | 2 MiB (padrão) | global por IP |
| POST | `/api/catalog/products/{id}/offers` | Cadastrar oferta de um fornecedor | usuário | `catalog:edit` | sim | 2 MiB (padrão) | global por IP |
| POST | `/api/catalog/products/delete` | Excluir vários produtos | usuário | `catalog:edit` | sim | 2 MiB (padrão) | global por IP |
| GET | `/api/catalog/suppliers` | Listar fornecedores | usuário | `catalog:view` | não | — | global por IP |
| POST | `/api/catalog/suppliers` | Cadastrar fornecedor | usuário | `catalog:edit` | sim | 2 MiB (padrão) | global por IP |
| PATCH | `/api/catalog/suppliers/{id}` | Alterar ou desativar fornecedor | usuário | `catalog:edit` | sim | 2 MiB (padrão) | global por IP |
| DELETE | `/api/catalog/suppliers/{id}` | Excluir fornecedor | usuário | `catalog:edit` | sim | 2 MiB (padrão) | global por IP |
| GET | `/api/catalog/suppliers/{id}/import-mapping` | Consultar a associação de colunas do fornecedor | usuário | `catalog:edit` | não | — | global por IP |
| POST | `/api/catalog/suppliers/{id}/imports` | Pré-visualizar planilha de preços | usuário | `catalog:edit` | sim | 6 MiB | global por IP; 10/min por principal |
| POST | `/api/catalog/suppliers/delete` | Excluir vários fornecedores | usuário | `catalog:edit` | sim | 2 MiB (padrão) | global por IP |
| GET | `/api/customers` | Listar clientes | usuário | qualquer um: `customers:view`, `reports:view` | não | — | global por IP |
| POST | `/api/customers` | Cadastrar cliente manual | usuário | `customers:edit` | sim | 2 MiB (padrão) | global por IP |
| POST | `/api/customers/import` | Importar clientes (CSV ou Auvo) | usuário | `customers:edit` | sim | 4 MiB | global por IP |
| GET | `/api/integrations/auvo` | Estado da conexão com o Auvo | usuário | `integrations:view` | não | — | global por IP |
| PUT | `/api/integrations/auvo/credentials` | Configurar credenciais do Auvo | usuário | `integrations:edit` | sim | 2 MiB (padrão) | 10/min por IP |
| POST | `/api/integrations/auvo/customers-preview` | Pré-visualizar clientes do Auvo | usuário | `integrations:edit`, `customers:edit` | sim | 2 MiB (padrão) | 10/min por IP |
| POST | `/api/integrations/auvo/sync` | Sincronizar atendimentos do Auvo | usuário | `integrations:edit` | sim | 2 MiB (padrão) | 10/min por IP |
| GET | `/api/integrations/auvo/sync-state` | Estado das sincronizações | usuário | qualquer um: `integrations:view`, `records:view` | não | — | global por IP |
| GET | `/api/operations` | Listar atendimentos | usuário | qualquer um: `records:view`, `reports:view` | não | — | global por IP |
| POST | `/api/operations/{id}/technical-detail` | Buscar ficha técnica da OS no Auvo | usuário | qualquer um: `records:edit`, `reports:edit` | sim | 2 MiB (padrão) | 30/min por IP |
| GET | `/api/overview` | Visão geral da operação | usuário | `home:view` | não | — | global por IP |
| GET | `/api/processes/` | Listar processos | usuário | `processes:view` | não | — | global por IP |
| POST | `/api/processes/` | Iniciar processo a partir de um modelo | usuário | `processes:edit` | sim | 2 MiB (padrão) | global por IP |
| GET | `/api/processes/{id}` | Consultar processo | usuário | `processes:view` | não | — | global por IP |
| PATCH | `/api/processes/{id}/steps/{stepId}` | Alterar etapa | usuário | `processes:edit` | sim | 2 MiB (padrão) | global por IP |
| POST | `/api/processes/{id}/steps/{stepId}/files` | Anexar documento à etapa | usuário | `processes:edit` | sim | 11 MiB | 30/min por IP |
| GET | `/api/processes/assignees` | Responsáveis possíveis | usuário | `processes:view` | não | — | global por IP |
| GET | `/api/processes/catalog` | Catálogo de modelos e indicadores | usuário | `processes:view` | não | — | global por IP |
| GET | `/api/processes/files/{fileId}` | Baixar documento | usuário | `processes:view` | não | — | global por IP |
| DELETE | `/api/processes/files/{fileId}` | Remover documento | usuário | `processes:edit` | sim | 2 MiB (padrão) | global por IP |
| GET | `/api/processes/summary` | Resumo dos processos | usuário | `processes:view` | não | — | global por IP |
| GET | `/api/projects/` | Listar projetos | usuário | `projects:view` | não | — | global por IP |
| POST | `/api/projects/` | Criar projeto | usuário | `projects:edit` | sim | 2 MiB (padrão) | global por IP |
| GET | `/api/projects/{id}` | Consultar projeto | usuário | `projects:view` | não | — | global por IP |
| PUT | `/api/projects/{id}` | Salvar projeto e itens | usuário | `projects:edit` | sim | 2 MiB (padrão) | global por IP |
| DELETE | `/api/projects/{id}` | Apagar rascunho | usuário | `projects:edit` | sim | 2 MiB (padrão) | global por IP |
| POST | `/api/projects/{id}/archive` | Arquivar projeto finalizado | usuário | `projects:edit` | sim | 2 MiB (padrão) | global por IP |
| GET | `/api/projects/{id}/exports` | Listar exportações do projeto | usuário | `projects:view` | não | — | global por IP |
| POST | `/api/projects/{id}/exports` | Exportar proposta em PDF ou cotação em Excel | usuário | `projects:edit` | sim | 2 MiB (padrão) | global por IP; 10/min por principal |
| POST | `/api/projects/{id}/finalize` | Finalizar projeto | usuário | `projects:edit` | sim | 2 MiB (padrão) | global por IP |
| POST | `/api/projects/{id}/photos` | Enviar foto do projeto | usuário | `projects:edit` | sim | 11 MiB | global por IP; 60/min por principal |
| GET | `/api/projects/{id}/photos/{photoId}` | Baixar foto | usuário | `projects:view` | não | — | global por IP |
| PATCH | `/api/projects/{id}/photos/{photoId}` | Marcar foto para a proposta ou mudar a posição | usuário | `projects:edit` | sim | 2 MiB (padrão) | global por IP |
| DELETE | `/api/projects/{id}/photos/{photoId}` | Remover foto | usuário | `projects:edit` | sim | 2 MiB (padrão) | global por IP |
| GET | `/api/projects/{id}/photos/{photoId}/thumb` | Baixar miniatura da foto | usuário | `projects:view` | não | — | global por IP |
| PUT | `/api/projects/{id}/photos/order` | Reordenar fotos | usuário | `projects:edit` | sim | 2 MiB (padrão) | global por IP |
| POST | `/api/projects/{id}/refresh-prices` | Atualizar preços pelo catálogo | usuário | `projects:edit` | sim | 2 MiB (padrão) | global por IP |
| POST | `/api/projects/{id}/reopen` | Reabrir projeto finalizado | usuário | `projects:edit` | sim | 2 MiB (padrão) | global por IP |
| GET | `/api/projects/product-search` | Buscar produtos para o projeto | usuário | `projects:edit` | não | — | global por IP |
| GET | `/api/recruitment` | Listar itens do recrutamento | usuário | `recruitment:view` | não | — | global por IP |
| GET | `/api/recruitment/assessments` | Avaliações por vaga | usuário | `recruitment:view` | não | — | global por IP |
| GET | `/api/recruitment/assessments/{id}` | Consultar avaliação | usuário | `recruitment:view` | não | — | global por IP |
| POST | `/api/recruitment/assessments/{id}/review` | Revisar avaliação de questionário | usuário | `recruitment:edit` | sim | 2 MiB (padrão) | global por IP |
| GET | `/api/recruitment/candidates` | Triagem de candidatos | usuário | `recruitment:view` | não | — | global por IP |
| POST | `/api/recruitment/candidates` | Cadastrar candidato | usuário | `recruitment:edit` | sim | 2 MiB (padrão) | global por IP |
| GET | `/api/recruitment/candidates/{id}` | Consultar candidato | usuário | `recruitment:view` | não | — | global por IP |
| PATCH | `/api/recruitment/candidates/{id}` | Revisar candidato | usuário | `recruitment:edit` | sim | 2 MiB (padrão) | global por IP |
| GET | `/api/recruitment/candidates/export.csv` | Exportar a triagem (CSV) | usuário | `recruitment:view` | não | — | global por IP |
| POST | `/api/recruitment/candidates/search` | Buscar na triagem | usuário | `recruitment:view` | sim | 2 MiB (padrão) | global por IP |
| GET | `/api/recruitment/candidates/summary` | Resumo da triagem | usuário | `recruitment:view` | não | — | global por IP |
| POST | `/api/recruitment/import` | Importar candidatos (robô) | conta de serviço | `recruitment:import` | não | 4 MiB | global por IP; 60/min por principal |
| GET | `/api/recruitment/questionnaires` | Questionários por vaga | usuário | `recruitment:view` | não | — | global por IP |
| POST | `/api/recruitment/questionnaires/import` | Importar respostas de questionários | usuário | `recruitment:edit` | sim | 4 MiB | global por IP; 10/min por principal |
| GET | `/api/recruitment/settings` | Bases da vaga | usuário | `recruitment:view` | não | — | global por IP |
| PUT | `/api/recruitment/settings` | Salvar bases da vaga | usuário | `recruitment:edit` | sim | 2 MiB (padrão) | global por IP |
| GET | `/api/reports/{customerId}` | Relatório técnico do cliente no período | usuário | `reports:view` | não | — | global por IP |
| GET | `/api/reports/{customerId}/export.csv` | Exportar relatório em CSV de conferência | usuário | `reports:view` | não | — | global por IP |
| PUT | `/api/reports/{customerId}/notes` | Salvar notas do relatório | usuário | `reports:edit` | sim | 2 MiB (padrão) | global por IP |
| PUT | `/api/reports/reviews/{operationId}` | Salvar revisão técnica do atendimento | usuário | `reports:edit` | sim | 2 MiB (padrão) | global por IP |
| GET | `/health/live` | Processo no ar (liveness) | público | — | não | — | fora do rate limit |
| GET | `/health/ready` | Dependências prontas (readiness) | público | — | não | — | fora do rate limit |
| GET | `/metrics` | Métricas no formato Prometheus | público | — | não | — | fora do rate limit |
