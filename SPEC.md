# SPEC.md — Especificação funcional e técnica · Zartic 360°

> **Spec-Driven Development.** Este documento é a fonte da verdade do **que** o sistema faz. Código, testes e OpenAPI derivam dele. Mudou um requisito, regra, modelo ou contrato? Atualize este arquivo **no mesmo PR**.
>
> Termos normativos: **DEVE** (obrigatório), **NÃO DEVE** (proibido), **PODE** (opcional).
> Identificadores: `RF-xx` requisito funcional · `RNF-xx` não funcional · `RN-xx` regra de negócio. IDs nunca são reutilizados.
> Status: ✅ implementado · 🔧 em implementação · 📋 especificado (a fazer).

**Versão da spec:** 0.12.0 · **Data:** 2026-12-10 · **Decisões de base:** [ADR-001](docs/ADR/001-stack-e-arquitetura.md)

---

## Changelog

> Branches **não** alteram o número de versão. Cada uma registra a sua mudança em **Não lançado**. No merge para a `main`, essa seção vira a próxima versão, e a linha "Versão da spec" acima é atualizada (regra em `AGENTS.md` §2.4; passo a passo em `DEVELOPER.md` §7.4). Minor: requisito, regra, modelo ou contrato novo ou alterado. Patch: só correção de texto.

### Não lançado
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
- Módulos: Administração (usuários, contas de serviço, auditoria), Clientes, Atendimentos + Sincronização Auvo, Relatórios, Processos, Recrutamento, Artigos, Integrações.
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
| `articles` | Artigos 360 | não | `articles:view` | — |
| `integrations` | Integrações | sim | `integrations:view`, `integrations:edit` | — |
| `admin` | Administração | sim | `admin:view`, `admin:edit` | — |
| — | (só contas de serviço) | — | `recruitment:import` | — |

Perfis iniciais (atalhos na tela; a matriz final é o que vale): **Administrador**, **Gestor**, **Analista de relatórios**, **Somente consulta**. Definição em `apps/api/src/modules/access/permissions.ts` (`presets`).

---

## 3. Requisitos funcionais

### 3.1 Autenticação e sessão
| ID | Requisito | Status |
|---|---|---|
| RF-01 | O usuário DEVE entrar com e-mail e senha em `POST /api/auth/login`. A resposta define os cookies de sessão | ✅ |
| RF-02 | A sessão DEVE ser renovada em `POST /api/auth/refresh`, rotacionando o refresh token | ✅ |
| RF-03 | O usuário DEVE poder encerrar a sessão em `POST /api/auth/logout`, revogando a sessão inteira | ✅ |
| RF-04 | O sistema DEVE expor o usuário atual e seus escopos efetivos em `GET /api/auth/me` | ✅ |
| RF-05 | Usuários DEVEM entrar somente por convite: o administrador cadastra nome, e-mail e permissões; o sistema gera um link de uso único | ✅ |
| RF-06 | O convidado DEVE definir a senha em `POST /api/auth/invitations/accept`, o que ativa a conta e inicia a sessão. O mesmo endpoint aceita o link do RF-15 de um usuário `active`: redefine a senha e revoga todas as sessões abertas | ✅ |
| RF-07 | O administrador DEVE poder reemitir o convite de um usuário `invited`. O convite anterior é revogado | ✅ |
| RF-08 | O usuário autenticado DEVE poder trocar a própria senha informando a atual. Todas as outras sessões são revogadas | ✅ |

### 3.2 Administração
| ID | Requisito | Status |
|---|---|---|
| RF-09 | O administrador DEVE poder cancelar o convite de um usuário `invited`: o usuário e os convites dele são removidos. Outros status → `422` | ✅ |
| RF-10 | Listar usuários da organização com status, permissões, último acesso e revisão | ✅ |
| RF-11 | Alterar nome, matriz de permissões e status (`active` ↔ `suspended`) com controle de revisão | ✅ |
| RF-12 | Suspender um usuário DEVE revogar todas as sessões dele imediatamente | ✅ |
| RF-13 | Consultar a trilha de auditoria da organização com filtros por ação, entidade, ator e período | ✅ |
| RF-14 | Criar, listar e revogar contas de serviço com escopos. A chave é exibida **uma única vez** na criação | ✅ |
| RF-15 | O operador do servidor DEVE poder reemitir, pelo CLI `user:reinvite`, o link de acesso de um usuário `invited` ou `active`, inclusive o proprietário (ADR-016). Os links pendentes do usuário são revogados. Usuário `suspended` → `422` | ✅ |

### 3.3 Clientes
| ID | Requisito | Status |
|---|---|---|
| RF-20 | Listar clientes com busca por nome/documento, filtro `active` e paginação | ✅ |
| RF-21 | Cadastrar cliente manual | ✅ |
| RF-22 | Importar de 1 a 1000 clientes por CSV ou Auvo, com atualização (upsert) por `source`+`sourceId` | ✅ |
| RF-23 | Pré-visualizar os clientes do Auvo antes de importar (somente leitura) | ✅ |

### 3.4 Atendimentos e sincronização Auvo
| ID | Requisito | Status |
|---|---|---|
| RF-30 | Configurar credenciais Auvo (API Key + API Token): testa login e consulta de clientes **antes** de salvar | ✅ |
| RF-31 | Sincronizar por competência (`YYYY-MM`) e recurso (`tasks` ou `tickets`) de forma independente | ✅ |
| RF-32 | Registrar o estado de cada sincronização (`pending`, `running`, `succeeded`, `failed`) com contagem, HTTP de origem e mensagem | ✅ |
| RF-33 | Consultar a ficha técnica individual (`GET /v2/tasks/{id}`) de uma OS do cliente e anexá-la ao atendimento | ✅ |
| RF-34 | (v2) Sincronização em segundo plano via fila, sem o limite de 40 páginas | 📋 |
| RF-35 | Listar atendimentos por cliente e período com paginação | ✅ |

### 3.5 Relatórios
| ID | Requisito | Status |
|---|---|---|
| RF-40 | Gerar o relatório de um cliente para um mês ou intervalo de datas (várias competências), indicando a cobertura de sincronização de cada mês | ✅ |
| RF-41 | Salvar a revisão técnica de um atendimento (ocorrências, checklist, materiais, evidências, plano de ação, tempos) | ✅ |
| RF-42 | Salvar resumo, conclusão e escopo do relatório por cliente/período | ✅ |
| RF-43 | Exportar o relatório em CSV de conferência. A impressão/PDF fica no front | ✅ |

### 3.6 Processos, recrutamento, artigos e visão geral
| ID | Requisito | Status |
|---|---|---|
| RF-50 | Criar processo a partir do catálogo (`process-catalog.json`), listar e consultar | ✅ |
| RF-51 | Atualizar etapa (status, notas, prazo, horas, responsável) com as regras RN-40 a RN-46 | ✅ |
| RF-52 | Anexar, baixar e remover documentos por etapa (PDF/PNG/JPEG/WebP) | ✅ |
| RF-60 | Recrutamento: listar itens, cadastrar/atualizar candidato, importar questionários (1–20 por lote), revisar avaliação | ✅ |
| RF-61 | Importação por robô via conta de serviço com escopo `recruitment:import` | ✅ |
| RF-70 | Artigos 360: leitura autorizada (conteúdo estático versionado) | ✅ |
| RF-71 | Visão geral: agregados da operação conforme as permissões de quem pede, sem devolver registros | ✅ |

### 3.7 Plataforma
| ID | Requisito | Status |
|---|---|---|
| RF-90 | `GET /health/live` e `GET /health/ready` (PostgreSQL, Redis, storage) | ✅ |
| RF-91 | `GET /metrics` no formato Prometheus (protegido por `METRICS_TOKEN` quando definido) | ✅ |
| RF-92 | `GET /docs` (Swagger UI) e `GET /docs/json` (OpenAPI 3) | ✅ |

---

## 4. Requisitos não funcionais

| ID | Requisito |
|---|---|
| RNF-01 | **Segurança de transporte:** HTTPS obrigatório em produção (TLS no proxy reverso, HSTS). Cookies `Secure` em produção, validado no boot |
| RNF-02 | **Senhas:** argon2id (m=64 MiB, t=3, p=1), 10–128 caracteres, sem regras de composição. Rehash automático quando os parâmetros mudarem. São recusadas (`infra/crypto/password.ts`): **repetitivas**, com menos de 4 caracteres distintos (sem diferenciar maiúsculas) ou um bloco repetido (`abcabcabca`, `1234512345`); **previsíveis**, que estão na lista curta de senhas comuns ou que ficam com menos de 4 caracteres distintos depois de retirar palavras do contexto (`zartic`, `senha`, `password`, `admin`, `qwerty`…), anos `19xx`/`20xx`, sequências de 3+ caracteres (alfabeto, dígitos, fileiras do teclado, nos dois sentidos) e repetições de 3+ caracteres iguais (`Senha@2026`, `abc1234567`, `qwertyuiop1`); e as que **contêm o e-mail** inteiro ou a parte local com 4+ letras/dígitos, ignorando maiúsculas e separadores (`AnaSouza2026` para `ana.souza@…`) |
| RNF-03 | **Sessão:** access 15 min · refresh 14 dias deslizantes · teto absoluto de 30 dias · convite 72 h |
| RNF-04 | **Força bruta:** rate limit global (`RATE_LIMIT_MAX_PER_MINUTE`, padrão 300/min por IP) e 10/min por IP nas rotas de credencial (`POST /api/auth/login`, `/refresh`, `/invitations/accept` e `/password`; logout e `/me` ficam só no limite global); 5 falhas de senha bloqueiam a conta por 15 min; a senha atual errada na troca de senha (RF-08) conta no mesmo contador. A tentativa é contada de forma atômica **antes** de conferir a senha: requisições simultâneas não conseguem testar mais de 5 senhas por bloqueio. O contador só zera com a senha certa; depois que um bloqueio expira, a próxima falha bloqueia de novo |
| RNF-05 | **Fail-fast:** a API NÃO DEVE iniciar com variável de ambiente inválida ou com rota sem declaração de acesso |
| RNF-06 | **Isolamento:** nenhuma consulta retorna dados de outra organização (testado em integração) |
| RNF-07 | **Desempenho:** p95 < 300 ms nas leituras paginadas e < 800 ms nas escritas simples, excluindo chamadas ao Auvo |
| RNF-08 | **Disponibilidade:** reinício automático do container; healthcheck no Compose; desligamento gracioso (drena requisições, fecha pool) em até 10 s |
| RNF-09 | **Backups:** banco e arquivos no mesmo ciclo diário: `pg_dump` e, logo depois, cópia do volume de uploads (`uploads-data`, `/data/uploads`; ADR-015). Retenção de 14 dias, cópia fora do servidor e teste de restauração mensal dos dois juntos, conferindo que todo `process_files.object_key` restaurado tem o arquivo. Com `STORAGE_DRIVER=s3`, o versionamento do bucket substitui a cópia do volume |
| RNF-10 | **Observabilidade:** logs JSON com `requestId` em todas as linhas; métricas HTTP (latência por rota/status), de integração Auvo e de cache |
| RNF-11 | **Privacidade:** dados de moradores, segredos e anotações internas NÃO DEVEM aparecer em relatórios, logs ou auditoria |
| RNF-12 | **Testabilidade:** regras de domínio testáveis sem banco/rede; integração com PostgreSQL real (PGlite) aplicando as migrations |
| RNF-13 | **Portabilidade:** a mesma imagem Docker roda no servidor da empresa e na nuvem, mudando só variáveis de ambiente. Os arquivos ficam atrás da porta `ObjectStorage`: disco local no servidor (`STORAGE_DRIVER=local`) e S3 na nuvem (`s3`). A troca é configuração mais `storage:migrate`, que copia as chaves sem mudá-las (ADR-015) |
| RNF-14 | **Retenção de logs:** logs de aplicação (stdout JSON da API e dos CLIs) DEVEM ser retidos por **30 dias** e então descartados, no coletor ou na rotação do Docker. Logs NÃO DEVEM conter e-mail completo: quando necessário, usa-se a forma mascarada (`a***@dominio`). A auditoria (`audit_log`) não é log de aplicação e segue a retenção do §6 |

---

## 5. Regras de negócio

### 5.1 Identidade e acesso
| ID | Regra |
|---|---|
| RN-01 | O e-mail é a identidade de login: único em todo o sistema, armazenado em minúsculas e **imutável** após o cadastro. Para trocar, suspende-se o usuário e cria-se outro |
| RN-02 | Status do usuário: `invited` (sem senha) → `active` (aceitou o convite) ↔ `suspended`. Só `active` autentica. Suspender revoga os links de acesso pendentes (RF-15), e reativar não os restaura |
| RN-03 | O proprietário tem todos os escopos, não pode ser editado ou suspenso pelo menu e seu e-mail não pode ser convidado |
| RN-04 | Ninguém altera o próprio acesso pelo menu de administração |
| RN-05 | Editar implica visualizar. Módulos somente leitura (`home`, `articles`) não aceitam `edit` |
| RN-06 | `peopleProcesses` nunca excede o nível de `processes` (a API ajusta para baixo) |
| RN-07 | Qualquer mudança de permissão ou status incrementa `permission_version`, e os access tokens emitidos antes deixam de valer |
| RN-08 | Refresh token reapresentado após rotação (fora da janela de 10 s) indica roubo: a família inteira é revogada e o evento é auditado. Token revogado por outro motivo (logout, suspensão, troca de senha) só recebe `401 SESSION_REVOKED`, sem auditoria de reuso |
| RN-09 | Mensagem de falha de login é sempre a mesma ("E-mail ou senha inválidos."), exista ou não o e-mail |
| RN-10 | Conta de serviço só acessa rotas que permitem `principals: ['service']` e só com os escopos concedidos. A chave é armazenada como SHA-256 e nunca é reexibida |

### 5.2 Clientes e atendimentos
| ID | Regra |
|---|---|
| RN-20 | Importação: 1 a 1000 clientes; todo cliente precisa de nome; `csv` e `auvo` exigem `sourceId`; IDs repetidos no lote rejeitam o lote inteiro |
| RN-21 | Upsert por (`organization_id`, `source`, `source_id`). CNPJ igual **não** mescla unidades |
| RN-22 | A integração Auvo é somente leitura. A única chamada não-GET é `POST /v2/login`. Apenas os caminhos `/v2/customers`, `/v2/tickets`, `/v2/tasks` e `/v2/tasks/{id}` são permitidos |
| RN-23 | O JWT do Auvo é renovado 2 min antes de expirar; em 401 renova e repete **uma** vez |
| RN-24 | Tarefas e chamados são sincronizados independentemente: a falha de um não bloqueia o outro |
| RN-25 | Sincronização pendente ou com falha **não** significa zero registros. Relatórios exibem a cobertura de cada mês |
| RN-26 | Sincronização é idempotente por (`kind`, `source`, `source_id`) e **preserva** revisões e fichas técnicas já salvas |
| RN-27 | Uma tarefa não é um chamado. Campos de primeiro atendimento/encerramento não são inferidos de check-out ou `finished` da tarefa |
| RN-28 | Credenciais Auvo são criptografadas (AES-256-GCM, AAD = organização + provedor) e nunca retornadas ao navegador |

### 5.3 Relatórios
| ID | Regra |
|---|---|
| RN-30 | Percentual de SLA só é calculado com amostra explícita e prioridade contratual confirmada; caso contrário, "A conferir" |
| RN-31 | Tempos médios (até o primeiro atendimento e duração) e a amostra de SLA usam apenas horários marcados como conferidos (`timingVerified`). Check-in/check-out da ficha Auvo e abertura do chamado são horários sugeridos: aparecem no relatório, mas não entram nas médias (a versão Sites os contava) |
| RN-32 | Evidências fotográficas são links HTTPS informados pelo analista (sem upload ou cópia automática) |
| RN-33 | Limites da revisão: até 20 itens por lista (ocorrências, checklist, materiais, evidências); textos com limites por campo conforme o schema |
| RN-34 | Sugestões vindas da ficha Auvo não sobrescrevem campos já preenchidos |
| RN-35 | Prazo do primeiro atendimento (SLA), contado da demanda conferida: prioridade `emergency` = 4 horas de expediente; `normal` = 48 horas corridas. Expediente no fuso `AUVO_TIMEZONE`: seg–sex 8h–18h, sábado 9h–17h, domingo e feriado nacional 10h–16h. Feriados: 01/01, 21/04, 01/05, 07/09, 12/10, 02/11, 15/11, 20/11, 25/12 e Sexta-feira Santa |
| RN-36 | Sistema da OS: o das ocorrências da revisão conferida; senão o herdado de um retorno; senão o sugerido por palavras-chave no título, relato e respostas da ficha (ex.: "cftv"/"câmera" → Câmeras / CFTV; "portão" ≠ "porta"); sem correspondência → "Outros / a classificar". Sugestão é marcada como tal e nunca é gravada |
| RN-37 | Sem revisão conferida, a ficha Auvo gera uma revisão sugerida: diagnóstico, serviço, testes, local e equipamento pelas perguntas do questionário; resultado só quando a resposta diz "normalizado", "parcialmente normalizado" ou "pendente" (pendência informada → pendente). Frase do relato com "precisa", "aguardando", "pendente"... vira possível pendência. O título nunca prova execução |
| RN-38 | Casos: OS ligada a exatamente um chamado (`ticketId` ou tarefas do chamado) forma um caso com ele e usa a abertura como demanda sugerida. Sem chamado, um retorno se liga à OS anterior (até 30 dias) que ele cita pelo número ou, como "retorno provável — confirmar", à única OS anterior com pendência no mesmo componente. Caso resolvido = vínculos confirmados e última visita com todas as ocorrências normalizadas, sem pendência; só ele tem horas totais |
| RN-39 | Pendência na ficha sem ação registrada, em caso não resolvido, gera um plano sugerido (troca/orçamento: orçamento, faturamento, retorno, validação; senão: impedimento, retorno, validação), nunca gravado. Ação aberta de OS anterior ao período com prazo até o fim dele entra como pendência anterior. OS não finalizada com data passada é alerta operacional, não medição de SLA |

### 5.4 Processos
| ID | Regra |
|---|---|
| RN-40 | Status de etapa: `Não iniciada`, `Em andamento`, `Bloqueada`, `Em validação`, `Concluída` |
| RN-41 | Concluir exige ao menos 1 anexo na etapa. O último anexo de uma etapa concluída não pode ser removido: reabre-se a etapa antes |
| RN-42 | Bloquear exige motivo. O tempo bloqueado é acumulado |
| RN-43 | Alterar um prazo existente exige justificativa. O prazo original é preservado |
| RN-44 | Reabrir etapa concluída exige justificativa |
| RN-45 | Horas realizadas: número entre 0 e 100000 |
| RN-46 | Anexos: até 30 por etapa, até 10 MB cada, tipo detectado por *magic bytes* (PDF, PNG, JPEG, WebP), nunca pela extensão |
| RN-47 | Processos do setor "DP e RH" exigem também o escopo `peopleProcesses` correspondente. Sem `peopleProcesses:view`, o processo não existe para o usuário (fora da lista e 404, inclusive nos anexos); com `view` e sem `edit`, alterar → 403 |
| RN-48 | Responsável deve ser usuário `active` da organização, o proprietário ou ninguém |

### 5.5 Recrutamento
| ID | Regra |
|---|---|
| RN-50 | Importação de questionários: 1 a 20 arquivos, lote até 4 MB; todos validados antes de qualquer gravação. O id da avaliação é o SHA-256 das respostas normalizadas: reimportar o mesmo arquivo não duplica e preserva a revisão |
| RN-51 | Edições usam `revision`; conflito → 409 |
| RN-52 | Nenhuma decisão é automática. Candidato em "Não avançar" ou "Contratado" exige justificativa; distância até uma base exige a fonte/rota e a data da medição; avaliação "Revisado" exige as evidências e a avaliação das respostas abertas |
| RN-53 | Candidatos entram em lote só pelo robô (conta de serviço com `recruitment:import`). A importação é idempotente por (seleção, id externo): candidato já importado não muda, e a revisão humana fica. A seleção guarda os dados da primeira importação. O id do candidato é um UUID derivado de organização, seleção e id externo, que nunca vai para a URL |

---

## 6. Auditoria

Tabela `audit_log`, append-only, gravada **na mesma transação** da mudança. Campos: organização, tipo/id/nome do ator, ação, entidade, `before`/`after` (só campos alterados, segredos redigidos), `request_id`, IP, user-agent, data.

| Ação | Quando |
|---|---|
| `organization.created` | Criação da organização pelo CLI `owner:create` |
| `auth.refresh_reuse_detected` | RN-08 |
| `auth.password_changed` · `auth.password_change_failed` | RF-08: troca feita (`after.revokedSessions`) ou senha atual errada (`after.failedLoginCount`; na 5ª falha, `auth.account_locked`) |
| `user.invited` · `user.invitation_resent` · `user.invitation_accepted` · `user.invitation_cancelled` | Convites (RF-05–07, RF-09). `user.invitation_resent` também vem do CLI `user:reinvite` (RF-15), com ator `system` e `after.status` do usuário |
| `user.password_reset` | Usuário `active` usou o link do RF-15: senha redefinida; `after` = `{ revokedSessions }` |
| `user.updated` · `user.suspended` · `user.reactivated` | RF-11/12 |
| `service_account.created` · `service_account.revoked` | RF-14 |
| `auvo.credentials_configured` | RF-30 (sem valores) |
| `auvo.sync_started` · `auvo.sync_finished` · `auvo.sync_failed` | RF-31 |
| `customer.imported` · `customer.created` · `customer.updated` | RF-21/22 |
| `report.review_saved` · `report.notes_saved` | RF-41/42 |
| `process.created` · `process.step_updated` · `process.file_uploaded` · `process.file_deleted` | RF-50–52 |
| `recruitment.candidate_created` · `recruitment.candidate_updated` · `recruitment.candidates_imported` · `recruitment.questionnaires_imported` · `recruitment.assessment_reviewed` · `recruitment.settings_updated` | RF-60/61. `candidates_imported` tem ator `service` (o robô). Sem nome, e-mail, texto do currículo ou observações do candidato (RNF-11) |

Retenção: indefinida na v1. Consulta somente com `admin:view`.

---

## 7. Modelo de dados

PostgreSQL 16. Convenções em `AGENTS.md §4.3`. Fonte executável: `apps/api/src/infra/db/schema/*.ts` → `apps/api/migrations/*.sql`.
Toda coluna `organization_id` tem FK `fk_<tabela>__organization_id` para `organizations`. Toda FK entre tabelas com `organization_id` é composta, `(organization_id, <coluna>) → pai(organization_id, id)`: o banco recusa o filho que aponta para um pai de outra organização. Isso responde `409 CONFLICT` com uma mensagem de "não encontrado", sem revelar o registro. As duas regras são conferidas por teste de integração sobre as migrations.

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
```

### 7.1 Identidade
| Tabela | Colunas principais | Restrições/índices |
|---|---|---|
| `organizations` | `id`, `name`, `created_at`, `updated_at` | `pk_organizations` |
| `users` | `id`, `organization_id`, `name`, `email`, `password_hash?`, `role` (`owner`/`member`), `status` (`invited`/`active`/`suspended`), `permissions` jsonb, `permission_version`, `failed_login_count`, `locked_until?`, `last_login_at?`, `revision`, timestamps | `uq_users__email`; `uq_users__organization_id_id`; `ck_users__email_lowercase`; `ck_users__active_has_password`; `ix_users__organization_id_name` |
| `user_invitations` | `id`, `user_id`, `token_hash` (sha256), `expires_at`, `accepted_at?`, `revoked_at?`, `created_by?` | `uq_user_invitations__token_hash` |
| `refresh_tokens` | `id`, `user_id`, `family_id`, `token_hash`, `expires_at`, `session_expires_at`, `revoked_at?`, `revoked_reason?`, `replaced_by_id?`, `ip?`, `user_agent?` | `uq_refresh_tokens__token_hash`; `ix_refresh_tokens__family_id`; índice parcial de ativos por usuário |
| `service_accounts` | `id`, `organization_id`, `name`, `key_prefix`, `key_hash`, `scopes text[]`, `status`, `expires_at?`, `last_used_at?` | `uq_service_accounts__key_prefix`; `ck_service_accounts__has_scopes` |
| `audit_log` | ver §6 | `ix_audit_log__organization_id_created_at`, `ix_audit_log__entity`, `ix_audit_log__actor_id` |

### 7.2 Negócio
| Tabela | Colunas principais | Restrições/índices | Origem no D1 |
|---|---|---|---|
| `customers` | `source`, `source_id?`, `name` (250), `document` (30), `active`, contato/endereço (`address`, `city`, `contact`, `phone` até 250; `email` 254), `attributes` jsonb, `revision` | `uq_customers__organization_id_source_source_id` (parcial), `uq_customers__organization_id_id`, `ix_customers__organization_id_name` | `customers.payload` |
| `operations` | `customer_id?`, `kind` (`task`/`ticket`), `source`, `source_id`, `source_period` (`YYYY-MM`), `status`, `scheduled_at` (tarefa: agendamento; chamado: abertura), `closed_at`, `payload` jsonb, `technical_detail` jsonb | `uq_operations__organization_id_kind_source_source_id`, `uq_operations__organization_id_id`, `fk_operations__organization_id_customer_id` (SET NULL só em `customer_id`), `ix_operations__organization_id_customer_id_scheduled_at`, `ix_operations__organization_id_source_period` | `integration_records` |
| `sync_state` | PK (`organization_id`, `resource`, `period`), `status`, `count`, `upstream_status`, `error_message`, `started_at`, `finished_at` | `ck_sync_state__status` | `sync_state` |
| `record_reviews` | PK `operation_id`, `payload` jsonb, `reviewed_by`, `revision` | `fk_record_reviews__organization_id_operation_id` (cascade), `fk_record_reviews__organization_id_reviewed_by` (SET NULL só em `reviewed_by`); `fk_record_reviews__organization_id` | `record_reviews` |
| `report_notes` | `customer_id`, `start_date`, `end_date`, `payload` jsonb, `revision` | `uq_report_notes__organization_id_customer_id_period`, `ck_report_notes__period`; `fk_report_notes__organization_id_customer_id` (cascade); `fk_report_notes__organization_id` | `report_notes` |
| `connection_secrets` | PK (`organization_id`, `provider`), `sealed`, `key_version`, `tested_at` | — | `connection_secrets` |
| `process_runs` | `sector`, `template_id`, `title`, `payload` jsonb (`{ templateName, reference, steps[], history[] }`, formato em `storedRunPayloadSchema`), `revision` | `uq_process_runs__organization_id_id`, `ix_process_runs__organization_id_sector`, `ix_process_runs__organization_id_updated_at_id` | `process_runs` |
| `process_files` | `run_id`, `step_id`, `object_key`, `name`, `mime`, `size_bytes`, `uploaded_by` | `ck_process_files__size` (≤10 MiB), `ck_process_files__mime`; `fk_process_files__organization_id_run_id` (cascade), `fk_process_files__organization_id_uploaded_by` (SET NULL só em `uploaded_by`); `fk_process_files__organization_id` | `process_files` |
| `recruitment_items` | PK (`organization_id`, `kind`, `id`), `kind` (`candidate`, `assessment`, `selection`, `run`, `settings`), `payload` jsonb (formato por tipo nos schemas de `recruitment.schemas.ts`), `revision` | `ix_recruitment_items__organization_id_updated_at` | `recruitment_items` |

---

## 8. Contratos de API

### 8.1 Convenções gerais
- Base: `/api`. JSON UTF-8. Datas ISO-8601 UTC (`2026-12-02T20:46:00.000Z`); datas sem hora `YYYY-MM-DD`; competência `YYYY-MM`.
- IDs: UUID v4.
- **Paginação** (listas): `?limit=1..100` (padrão 50) e `&cursor=<opaco>` → `{ "items": [...], "nextCursor": "…" | null }`.
- **Nenhuma rota devolve a base inteira** (o antigo `GET /api/internal/data` não tem equivalente). Toda leitura de dados que crescem com o uso é paginada. Sem paginação, só o que é limitado por natureza: a sessão, agregados, conteúdo estático, um registro, um cliente num período de até 12 meses, tabelas de controle (estado da sync), o cadastro de contas de serviço e os responsáveis elegíveis de processos (usuários ativos, RN-48), com teto de 500 no código: o proprietário vem sempre primeiro, e o corte gera o log `process_assignees_truncated`. A classificação de cada `GET` fica em `test/integration/list-routes.test.ts`: rota nova sem classificação falha no CI.
- **Concorrência**: entidades com `revision` exigem `revision` no corpo de `PATCH`; divergência → `409 REVISION_CONFLICT`.
- **Cabeçalhos**: `X-Request-Id` (aceito se válido, sempre devolvido); `X-CSRF-Token` em métodos não seguros com sessão; `Cache-Control: private, no-store` em respostas autenticadas.
- **Corpo máximo**: 2 MB (JSON); 4 MB nos lotes de recrutamento; 11 MB no upload multipart.
- O OpenAPI em `/docs/json` é gerado dos schemas Zod e é o contrato executável. Esta seção é o contrato de referência humano.

### 8.2 Autenticação nas requisições

| Mecanismo | Uso | Detalhe |
|---|---|---|
| Cookie `__Host-zartic_at` | Usuários | JWT HS256, 15 min, `HttpOnly; Secure; SameSite=Strict; Path=/` |
| Cookie `__Secure-zartic_rt` | Só `/api/auth/*` | Opaco, rotativo, `HttpOnly; Secure; SameSite=Strict; Path=/api/auth` |
| Cookie `__Host-zartic_csrf` + header `X-CSRF-Token` | Usuários, métodos não seguros | Valores iguais + HMAC da sessão |
| `Authorization: Bearer zsk_<prefixo>_<segredo>` | Contas de serviço | Sem cookies e sem CSRF |

Em desenvolvimento HTTP os cookies perdem o prefixo (`zartic_at`, `zartic_rt`, `zartic_csrf`).

**Fluxo do front:**
1. `POST /api/auth/login` → guarda `csrfToken` em memória (também disponível no cookie).
2. Requisições com `credentials: 'include'` e `X-CSRF-Token` nos métodos não seguros.
3. Recebeu `401 TOKEN_EXPIRED` → `POST /api/auth/refresh` (uma vez, serializado entre chamadas) → repete a original.
4. Recebeu `409` com `details.reason = "refresh_race"` no refresh → repete a original (outra aba já renovou).
5. Recebeu `401 SESSION_REVOKED`/`UNAUTHENTICATED` no refresh → tela de login.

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

### 8.4 Endpoints — Autenticação (✅)

| Método e caminho | Acesso | Corpo | 200/201 | Erros específicos |
|---|---|---|---|---|
| `POST /api/auth/login` | público + Origin | `{ email, password }` | `SessionResponse` + cookies | 401, 403 (não ativo), 429 |
| `POST /api/auth/refresh` | público + CSRF | — (cookie) | `SessionResponse` + cookies | 401 `SESSION_REVOKED`, 409 `refresh_race` |
| `POST /api/auth/logout` | público + CSRF | — | 204 + limpa cookies | — |
| `POST /api/auth/invitations/accept` | público + Origin | `{ token, password }` | `SessionResponse` + cookies | 400 (convite inválido/expirado/senha fraca; usuário suspenso) |
| `GET /api/auth/me` | autenticado | — | `{ user, scopes[] }` | 401 |
| `POST /api/auth/password` | autenticado + CSRF | `{ currentPassword, newPassword }` | 204 | 400 (senha atual errada; senha nova fraca, igual à atual ou com o e-mail), 401, 429 |

`SessionResponse`:
```json
{
  "user": { "id": "uuid", "organizationId": "uuid", "name": "Ana", "email": "ana@empresa.com.br", "role": "member",
            "permissions": { "home": "view", "customers": "view", "records": "edit", "reports": "edit", "...": "none" } },
  "csrfToken": "nonce.hmac",
  "accessExpiresAt": "2026-12-02T21:01:00.000Z"
}
```

**Regras do aceite (RF-06, RF-15):**
- O link vale uma vez, por 72 h, e só se não foi revogado. Convite desconhecido, usado, revogado ou expirado, e usuário `suspended` → `400` com a mesma mensagem.
- A senha segue o RNF-02 no primeiro acesso e na redefinição.
- Usuário `invited`: fica `active`; auditoria `user.invitation_accepted`.
- Usuário `active` (link do CLI `user:reinvite`): a senha é trocada, falhas e bloqueio são zerados, `permission_version` é incrementada e todas as famílias de refresh são revogadas (`password_changed`) na mesma transação, antes de abrir a sessão nova. As marcas `session-revoked` vão para o cache depois do commit. A senha antiga vale até o link ser usado. Auditoria `user.password_reset`.

**Regras da troca de senha (RF-08, `POST /api/auth/password`):**
- Só usuários (contas de serviço → `403`). Corpo estrito, cada senha com até 128 caracteres; campo desconhecido → `400`.
- A senha nova é conferida primeiro, sem gastar tentativa: política do RNF-02, sem o e-mail e diferente da atual. Falha → `400` com `details.fields` em `body.newPassword`.
- Depois, a senha atual, no mesmo contador atômico do login (RNF-04). Errada → `400` com `details.fields` em `body.currentPassword` e auditoria `auth.password_change_failed`; na 5ª falha, `auth.account_locked`. Conta bloqueada → `429`, aqui e no login. Não é `401`, para o front não tratar como sessão perdida.
- Sucesso → `204`. Na mesma transação: grava o argon2id da senha nova, zera falhas e bloqueio, revoga as outras famílias de refresh do usuário (`password_changed`) e audita `auth.password_changed`. As marcas `session-revoked` vão para o cache depois do commit. A sessão atual continua valendo, sem refresh, porque `permission_version` não muda (RN-07 trata de permissão e status).
- Usuário suspenso entre a autenticação e a gravação → `401 SESSION_REVOKED`, sem alterar nada.

### 8.5 Endpoints — Administração (✅)

| Método e caminho | Escopo | Corpo / query | Resposta |
|---|---|---|---|
| `GET /api/admin/users` | `admin:view` | `?status&limit&cursor` | `{ items: User[], nextCursor }` |
| `POST /api/admin/users/invitations` | `admin:edit` | `{ name (1–120), email, permissions: PermissionMatrix }` | 201 `{ user, invitation: { url, expiresAt } }` |
| `POST /api/admin/users/{id}/invitations` | `admin:edit` | — | 201 `{ invitation: { url, expiresAt } }` (só `invited`) |
| `PATCH /api/admin/users/{id}` | `admin:edit` | `{ revision, name?, permissions?, status?: "active"\|"suspended" }` | 200 `User` |
| `DELETE /api/admin/users/{id}` | `admin:edit` | — (sem corpo) | 204 (RF-09: cancela o convite; só `invited`) |
| `GET /api/admin/audit` | `admin:view` | `?action&entityType&entityId&actorId&from&to&limit&cursor` | `{ items: AuditEntry[], nextCursor }` |
| `GET /api/admin/service-accounts` | `admin:view` | — | `{ items: ServiceAccount[] }` (sem chave) |
| `POST /api/admin/service-accounts` | `admin:edit` | `{ name, scopes: Scope[], expiresAt? }` | 201 `{ serviceAccount, key }` (chave exibida uma vez) |
| `DELETE /api/admin/service-accounts/{id}` | `admin:edit` | — | 204 |

`User` = `{ id, name, email, role, status, permissions, revision, lastLoginAt, createdAt, updatedAt }`.
O link de convite é `${PUBLIC_APP_URL}/convite#token=<token>`. O token vai no fragmento (`#`), que o navegador não envia ao servidor nem a logs de proxy.
**Regras de usuários e convites (B01):**
- `GET /api/admin/users`: ordenado por `(name, id)`; `limit` 1–100 (padrão 50); `nextCursor` opaco, `null` na última página. Cursor adulterado → `400`.
- Convite: e-mail normalizado (minúsculas, sem espaços). E-mail já cadastrado → `409 CONFLICT` com a mensagem de `uq_users__email`. E-mail do proprietário da mesma organização → `409` com mensagem própria. A matriz passa por `PermissionMatrix` (RN-05/06). O usuário nasce `member`/`invited`, na organização do administrador.
- Reenviar convite: só `invited` (outro status → `422 UNPROCESSABLE`). Revoga os convites pendentes e emite um novo link. A rota não tem corpo: envie sem `Content-Type` ou com `{}`. Usuário ativo que esqueceu a senha e o proprietário não passam por aqui: o operador do servidor usa o CLI `user:reinvite` (RF-15).
- `PATCH`:
  - Ordem das checagens: `404` (inexistente ou de outra organização) → `403` proprietário (RN-03) → `403` próprio usuário (RN-04) → `409 REVISION_CONFLICT` → `422` mudança de status de usuário `invited`.
  - Campo `email` → `400` (RN-01). Corpo sem `name`, `permissions` ou `status` → `400`.
  - Sem mudança efetiva → `200` com o registro atual, sem gravar nem auditar.
  - Mudança de permissões ou status incrementa `permission_version` (RN-07). Tokens antigos recebem `401 TOKEN_EXPIRED` e o refresh emite um novo token.
- Suspensão: grava e revoga os links de acesso pendentes (RF-15) na mesma transação; invalida `principal:v1:{userId}` e revoga todas as famílias de refresh **depois do commit** (RF-12). A requisição seguinte do usuário recebe `401 SESSION_REVOKED`. Reativar não restaura sessões: o usuário entra de novo.
- Auditoria: `user.updated` (nome e/ou só os módulos de permissão alterados), `user.suspended`, `user.reactivated` (antes/depois de `status`). Uma chamada que muda dados e status grava os dois eventos.
- Cancelar convite (RF-09, `DELETE /api/admin/users/{id}`):
  - Ordem das checagens: `404` (inexistente ou de outra organização) → `403` proprietário (RN-03, mesmo ainda `invited`) → `403` próprio usuário (RN-04) → `422 UNPROCESSABLE` se o status não for `invited` (para tirar o acesso de quem já entrou, suspenda).
  - Remove o usuário e **todos** os convites dele na mesma transação; o link enviado deixa de funcionar e o e-mail fica livre para um novo convite.
  - Se o convidado aceitar no mesmo instante, quem chegar primeiro vence: o aceite já gravado → `422`, sem remover nada.
  - Auditoria `user.invitation_cancelled`: `before` com nome, e-mail, status e permissões; `after` com `{ removed: true, pendingInvitations }`. As entradas antigas da trilha com o id do usuário são mantidas.
- E-mail (v1): porta `Mailer` com `LogMailer`, que registra só o destinatário **mascarado** (`a***@dominio`, RNF-14) e nunca a URL. O link volta na resposta e o administrador o envia manualmente.

`ServiceAccount` = `{ id, name, keyPrefix, scopes, status: "active"|"revoked", expiresAt, lastUsedAt, revokedAt, createdBy, createdAt, updatedAt }`. Nunca contém a chave nem o hash dela.
**Regras de contas de serviço (B02):**
- Chave: `zsk_<prefixo>_<segredo>`, prefixo de 12 caracteres alfanuméricos (48 bits, hex) e segredo de 43 caracteres base64url (256 bits). Só o SHA-256 do segredo é gravado (RN-10). `keyPrefix` é público: identifica qual chave está em uso, mas não autentica.
- A rota HTTP e o CLI `service-account:create` usam o mesmo caso de uso (`ServiceAccountsService`): mesma geração de chave, validação e auditoria.
- `POST`: `name` 1–120; `scopes` com 1–32 escopos de `allScopes`, sem repetição; `expiresAt` opcional (ISO-8601 com fuso), no futuro e em até 10 anos. Fora disso → `400`. A conta nasce `active`, na organização do administrador, com `createdBy` = administrador (`null` quando vem do CLI). O administrador pode conceder qualquer escopo de `allScopes`, mas a conta só usa rotas com `principals: ['service']` (RN-10).
- `GET`: todas as contas da organização (ativas e revogadas), ordenadas por `(createdAt desc, id desc)`, sem paginação.
- `DELETE`: `404` se não existir na organização. Revoga (`status = revoked`, `revokedAt`), e a chave recebe `401` na requisição seguinte (a chave é conferida no banco a cada requisição, sem cache). Revogar uma conta já revogada → `204`, sem gravar nem auditar de novo. Sem corpo: envie sem `Content-Type`.
- Chave revogada ou expirada → `401 UNAUTHENTICATED`. Conta de serviço com o escopo certo numa rota sem `principals: ['service']` → `403 FORBIDDEN`.
- Auditoria: `service_account.created` (`after`: `name`, `scopes`, `keyPrefix`, `expiresAt`) e `service_account.revoked` (`before`/`after` de `status`, com `name` e `keyPrefix`). Nunca a chave, o segredo ou o hash.

`AuditEntry` = `{ id, actorType: "user"|"service"|"system"|"anonymous", actorId, actorName, action, entityType, entityId, before, after, requestId, ip, userAgent, createdAt }`.
**Regras da consulta de auditoria (B02):**
- Sempre filtrada pela organização do principal. Registros sem organização (ex.: login com e-mail inexistente) não aparecem.
- Filtros combinados com E e por igualdade exata: `action` (≤ 80), `entityType` (≤ 60), `entityId` (≤ 120), `actorId` (UUID). Período: `from` inclusivo e `to` exclusivo, em ISO-8601 com fuso; `from` precisa ser anterior a `to`. Fora disso → `400`.
- Ordenação `(createdAt desc, id desc)`; `limit` 1–100 (padrão 50); `nextCursor` opaco, `null` na última página. O cursor guarda o `created_at` com microssegundos, então registros da mesma transação (mesmo instante) não são pulados nem repetidos. Cursor adulterado → `400`.

### 8.6 Endpoints — Negócio (📋 contrato preliminar; ✅ onde marcado)

| Método e caminho | Escopo | Observações |
|---|---|---|
| `GET /api/customers` ✅ | `customers:view` ∨ `reports:view` | `?q&active&limit&cursor` → `{ items: Customer[], nextCursor }` |
| `POST /api/customers` ✅ | `customers:edit` | Cadastro manual → 201 `Customer` |
| `POST /api/customers/import` ✅ | `customers:edit` | `{ source: "csv"\|"auvo", customers: [...] }` (RN-20/21) → 200 `{ created, updated, total }` |
| `POST /api/integrations/auvo/customers-preview` ✅ | `integrations:edit` ∧ `customers:edit` | Somente leitura no Auvo → 200 `{ customers: ImportCustomerItem[], count }` (RF-23) |
| `GET /api/integrations/auvo` ✅ | `integrations:view` | `{ configured, testedAt }` (nunca credenciais) |
| `PUT /api/integrations/auvo/credentials` ✅ | `integrations:edit` | `{ apiKey, apiToken }` → testa e salva → 200 `{ configured, testedAt }` (RF-30) |
| `POST /api/integrations/auvo/sync` ✅ | `integrations:edit` | `{ resource: "tasks"\|"tickets", period: "YYYY-MM" }` → 200 `SyncState` (síncrono) |
| `GET /api/integrations/auvo/sync-state` ✅ | `integrations:view` ∨ `records:view` | `?from=YYYY-MM&to=YYYY-MM` → `{ items: SyncState[] }` |
| `GET /api/operations` ✅ | `records:view` ∨ `reports:view` | `?customerId&from&to&kind&limit&cursor` (`from`/`to` = `YYYY-MM-DD`) → `{ items: Operation[], nextCursor }` |
| `POST /api/operations/{id}/technical-detail` ✅ | `records:edit` ∨ `reports:edit` | Consulta `GET /v2/tasks/{id}` e grava a ficha → 200 `Operation` |
| `GET /api/reports/{customerId}` ✅ | `reports:view` | `?from=YYYY-MM-DD&to=YYYY-MM-DD` → `Report` |
| `PUT /api/reports/reviews/{operationId}` ✅ | `reports:edit` | `{ revision?, review }` (RN-30–34) → 200 `ReportReview` |
| `PUT /api/reports/{customerId}/notes` ✅ | `reports:edit` | `{ startDate, endDate, revision?, notes }` → 200 `ReportNotes` |
| `GET /api/reports/{customerId}/export.csv` ✅ | `reports:view` | `?from&to` → `text/csv; charset=utf-8`, anexo |
| `GET /api/overview` ✅ | `home:view` | Só agregados → `Overview` (RF-71) |
| `GET /api/processes` ✅ | `processes:view` | `?sector&limit&cursor` → `{ items: ProcessSummary[], nextCursor }`; sem DP para quem não tem `peopleProcesses:view` (RN-47) |
| `GET /api/processes/catalog` ✅ | `processes:view` | `{ templates, indicators }` do `process-catalog.json` |
| `GET /api/processes/assignees` ✅ | `processes:view` | `{ items: [{ id, name, role }] }`: usuários `active` e o proprietário (RN-48), até 500 (§8.1) |
| `POST /api/processes` ✅ | `processes:edit` | `{ templateId, title (1–180), reference? (≤ 200) }` → 201 `Process` (+ `peopleProcesses:edit` p/ DP) |
| `GET /api/processes/{id}` ✅ | `processes:view` | `Process` (+ `peopleProcesses:view` p/ DP) |
| `PATCH /api/processes/{id}/steps/{stepId}` ✅ | `processes:edit` | `{ revision, status?, assignee?, due?, hours?, notes?, reason? }` (RN-40–45, 48) → 200 `Process` |
| `POST /api/processes/{id}/steps/{stepId}/files` ✅ | `processes:edit` | multipart, campo `file` (RN-46) → 201 `ProcessFile` |
| `GET /api/processes/files/{fileId}` ✅ | `processes:view` | Stream pela API (porta `ObjectStorage`); `Content-Type` de `process_files.mime`, sempre como anexo |
| `DELETE /api/processes/files/{fileId}` ✅ | `processes:edit` | 204 (RN-41: não remove o último anexo de etapa concluída) |
| `GET /api/recruitment` ✅ | `recruitment:view` | `?kind&limit&cursor` → `{ items: RecruitmentItem[], nextCursor }` |
| `GET /api/recruitment/questionnaires` ✅ | `recruitment:view` | `{ items: [{ id, title, version, count, url }] }` (catálogo da versão Sites) |
| `POST /api/recruitment/candidates` ✅ | `recruitment:edit` | Cadastro manual → 201 `RecruitmentCandidate` |
| `PATCH /api/recruitment/candidates/{id}` ✅ | `recruitment:edit` | `{ revision, reviewStatus?, notes?, distance?, distanceEvidence? }` (RN-51/52) → 200 `RecruitmentCandidate` |
| `POST /api/recruitment/questionnaires/import` ✅ | `recruitment:edit` | `{ responses: [...] }` (RN-50) → 200 `{ added, existing, total, ids }` |
| `POST /api/recruitment/assessments/{id}/review` ✅ | `recruitment:edit` | `{ revision, reviewStatus, notes }` (RN-52) → 200 `RecruitmentAssessment` |
| `GET /api/recruitment/settings` ✅ | `recruitment:view` | `RecruitmentSettings` |
| `PUT /api/recruitment/settings` ✅ | `recruitment:edit` | `{ revision?, Olinda, Paiva }` → 200 `RecruitmentSettings` |
| `POST /api/recruitment/import` ✅ | `recruitment:import` (**só serviço**) | Substitui `/api/recruitment-service`: `{ selection, candidates, source? }` (RN-53) → 200 `{ selection, selectionCreated, added, existing, total, runId }` |
| `GET /api/articles` ✅ | `articles:view` | Conteúdo estático → `{ items: Article[] }` (RF-70) |

`Customer` = `{ id, source: "manual"|"csv"|"auvo", sourceId, name, document, active, address, city, contact, email, phone, attributes, revision, createdAt, updatedAt }`. Campos de texto sem valor vêm `null`; `document` sem valor vem `""`.
**Regras de clientes (B03):**
- **Campos e limites** (os mesmos da versão Sites):
  - `name` até 250 caracteres, `document` até 30, `sourceId` até 80; `address`, `city`, `contact`, `email` e `phone` até 250 cada;
  - `attributes` guarda o que não tem coluna própria (ex.: colunas extras do CSV, `externalId` do Auvo): até 20 chaves (≤ 60 caracteres), valores de texto até 250.
  - Os textos são aparados, e texto vazio fica sem valor. Texto acima do limite → `400` com o campo em `details.fields`; a versão Sites cortava em silêncio. `email` e `phone` são texto livre: o Auvo junta vários valores com ", ". `active` ausente = ativo. Campo desconhecido → `400`.
- **Listagem (RF-20):**
  - ordenada por `(name, id)`; `limit` 1–100 (padrão 50); `nextCursor` opaco; cursor adulterado → `400`;
  - `q` (até 120 caracteres) busca parte do nome ou do documento, sem diferenciar maiúsculas, com `%` e `_` literais. Com 3 dígitos ou mais, `q` também compara só os dígitos do documento ("12345678" acha "12.345.678/0001-90");
  - `active=true|false` filtra. Quem tem só `reports:view` vê a lista completa, como na versão Sites.
- **Cadastro manual (RF-21):** `source = manual`, sem `sourceId` e sem unicidade. Dois cadastros iguais são dois clientes. Auditoria `customer.created`, com `after` = nome, documento, `active` e origem.
- **Importação (RF-22, RN-20/21):**
  - Contagem, nome e `sourceId` são validados no schema, com as mensagens da versão Sites em `details.fields`: "Informe de 1 a 1000 clientes por importação.", "Todo cliente precisa ter nome.", "A importação exige um ID por cliente.".
  - `sourceId` repetido no lote → `400` com a mensagem "A importação contém IDs repetidos. Corrija antes de salvar." e `details` = `{ duplicates: [...] (até 50), duplicateCount }`. Nada é gravado.
  - Upsert por (`organization_id`, `source`, `source_id`), em blocos de até 500 linhas, numa única transação (tudo ou nada). O mesmo `sourceId` em `csv` e em `auvo` gera clientes distintos, e documento igual não mescla.
  - A reimportação substitui nome, documento, `active`, contato, endereço e `attributes`. Cliente idêntico ao gravado não é tocado e não incrementa `revision`. `updated` conta só os que mudaram; `total` = tamanho do lote.
  - Corpo de até 4 MiB nesta rota. Auditoria `customer.imported` com `after` = `{ source, created, updated, total }`, sem a lista de clientes.
- **Cache:** cadastro e importação invalidam `overview:v1:{orgId}` depois do commit.

**Regras da integração Auvo — credenciais e pré-visualização (B04):**
- **Cliente HTTP** (RN-22/23), portado da versão Sites:
  - caminho fora da allowlist é recusado antes de qualquer chamada de rede (erro de programação → `500`);
  - timeout de 15 s por chamada; `X-Request-Id` da requisição vai em toda chamada ao Auvo;
  - o JWT fica em memória do processo, por organização (ADR-009), e é descartado quando a credencial muda;
  - paginação de 100 itens por página (chamados: 10), até **40 páginas** por leitura. Página repetida, lista vazia antes do total informado ou volume acima do limite interrompem a leitura com `502`.
- **Credenciais (RF-30):**
  - `apiKey` e `apiToken` obrigatórios, aparados, até 2000 caracteres; campo ausente ou vazio → `400` "Preencha a API Key e o API Token.". Campo desconhecido → `400`;
  - o teste usa uma sessão nova (login + `GET /v2/customers?page=1&pageSize=1`), sem reaproveitar o JWT guardado. Falhou → `502`, e nada é gravado nem auditado;
  - passou → cifra com AAD `{organizationId}:auvo:v1` e grava em `connection_secrets` (substitui a anterior; última gravação vence). `testedAt` = momento do teste;
  - auditoria `auvo.credentials_configured`, `entityType = integration`, `entityId = auvo`, `after` = `{ testedAt, replaced }`. Nunca as credenciais nem o envelope cifrado.
- **Pré-visualização (RF-23):**
  - lê todas as páginas de `/v2/customers` e devolve itens no formato de `POST /api/customers/import` (`source: "auvo"`). O front importa em lotes de até 1000 (RN-20);
  - mapeamento: `id` → `sourceId`; `name` (ou `description`) → `name`; `cpfCnpj` → `document`; `manager` → `contact`; listas de `email` e `phoneNumber` juntadas com ", "; `active` ≠ `false` → ativo; `externalId` → `attributes.externalId`. Campos sem valor ficam de fora;
  - textos do Auvo acima do limite do cadastro são **cortados** (como na versão Sites), para a importação aceitar o item;
  - cadastro sem ID ou nome, ou `sourceId` repetido → `502` com a mensagem da versão Sites. Nada é gravado.
- **Erros próprios:**
  - sem credencial configurada → `422` "Configure a API Key e o API Token para conectar o Auvo.";
  - credencial gravada que não abre (chave do cofre trocada, registro adulterado) → `503` "A configuração segura da conexão está indisponível.", com log `auvo_credentials_unseal_failed` sem conteúdo.
- **Limite:** `PUT .../credentials` e `POST .../customers-preview` aceitam 10 requisições por minuto por IP (cada uma chama o Auvo).

`SyncState` = `{ resource, period, status, count, upstreamStatus, errorMessage, startedAt, finishedAt, updatedAt }`.
`Operation` = `{ id, kind: "task"|"ticket", source, sourceId, sourcePeriod, customerId, customerSourceId, title, status, scheduledAt, openedAt, firstAt, closedAt, slaDue, priority, owner, system, finished, linkedTaskIds, ticketId, needsMapping, technicalDetail, createdAt, updatedAt }`. `technicalDetail` = `{ collectedAt, report, answers: [{ question, answer }], times: [{ label, value }] }` ou `null`.
**Regras de sincronização e atendimentos (B05):**
- **Datas do Auvo:** o Auvo devolve datas sem fuso (`2026-10-03T08:00:00`). Elas são lidas como hora local de `AUVO_TIMEZONE` (padrão `America/Sao_Paulo`) e gravadas/respondidas em UTC. Data com fuso explícito é respeitada; data em outro formato fica `null`.
- **Normalização** (portada da versão Sites, mesma semântica):
  - tarefa: `taskID` → `sourceId`; `taskDate` → `scheduled_at`; `orientation` → `title`; `taskTypeDescription` → `system`; `finished`; `userToName` → `owner`;
  - chamado: `id` → `sourceId`; `title`/`description` → `title`; `tasks[].taskID` → `linkedTaskIds`; `responsableUserName` → `owner`. A abertura (`creationDate`) também vai para `scheduled_at`, como **data de referência** para filtrar e ordenar; na resposta, `scheduledAt` do chamado é sempre `null`;
  - ambos: `creationDate` → `openedAt`; `taskStatus`/`status` → `status` (até 60 caracteres); `customerId` → `customerSourceId`; `ticketId`. Sem ID → `502`;
  - RN-27: `firstAt`, `closedAt`, `slaDue` e `priority` ficam `null` e `needsMapping = true` até o mapeamento do chamado ser conferido. Nada disso é derivado de check-out ou `finished` da tarefa.
- **Execução (RF-31/32):**
  - grava `running` (auditoria `auvo.sync_started`), lê até 40 páginas da competência e faz o upsert. Termina `succeeded` com `count` = registros lidos e `upstreamStatus = 200` (auditoria `auvo.sync_finished`, `after` = `{ resource, period, count, created, updated }`);
  - qualquer falha grava `failed` com `count = null`, o HTTP do Auvo (ou `null`) e a mensagem do erro, ou "Falha ao consultar ou salvar esta etapa. A sincronização precisa ser repetida." para erro inesperado (auditoria `auvo.sync_failed`, `after` = `{ resource, period, upstreamStatus, code }`). A resposta é o próprio erro (`502`, `422` sem credencial...);
  - RN-24: cada recurso tem seu estado. A falha de um não toca o estado nem os atendimentos do outro;
  - mesma organização, recurso e competência já `running` → `409`. Execução `running` iniciada há mais de 15 min é considerada abandonada e pode ser refeita;
  - competência fora de `20YY-MM` → `400` "Selecione uma competência válida."; recurso inválido → `400` "Atualize a página e escolha a competência para sincronizar os atendimentos.";
  - limite de 10 sincronizações por minuto por IP.
- **Upsert (RN-26):**
  - chave (`organization_id`, `kind`, `source`, `source_id`): tarefa e chamado com o mesmo número são registros distintos. O `id` não muda, então revisões (`record_reviews`) continuam ligadas;
  - cliente vinculado por `customers.source = 'auvo'` e `source_id` = `customerId` do Auvo, na mesma organização. Cliente ainda não importado → `customer_id = null` (o `customerSourceId` fica guardado e a próxima sync vincula);
  - `payload` é mesclado (chaves novas substituem as antigas), `source_period` passa a ser a última competência sincronizada, e `technical_detail` já gravado **nunca** é sobrescrito. Tarefa sem ficha recebe a que vier na listagem.
- **Listagem (RF-35):** ordem `(scheduled_at desc, id desc)`, sem data por último; `from`/`to` são dias inclusivos no fuso `AUVO_TIMEZONE` e filtram `scheduled_at`; `limit` 1–100 (padrão 50); cursor opaco; cursor adulterado ou `from` > `to` → `400`. `customerId` de outra organização devolve lista vazia.
- **Ficha técnica (RF-33):**
  - só para tarefa com `sourceId` numérico: chamado → `422` "A ficha técnica só existe para OS (tarefas) do Auvo."; ID inválido → `422`. Atendimento de outra organização → `404`;
  - ficha cujo `taskID` ou `customerId` não confere com o atendimento → `502` "A ficha retornada não corresponde à OS / cliente solicitado.". Auvo sem a ficha → `502`;
  - substitui a ficha anterior (é um pedido explícito) e atualiza `ticketId` quando a ficha traz um. Sem auditoria (não está na lista do §6);
  - limite de 30 pedidos por minuto por IP.
- **Cache:** a sync apaga `overview:v1:{orgId}` ao terminar, com sucesso ou falha (a visão geral conta as falhas). A bem-sucedida também troca a versão `report-period:v1:{orgId}:{period}`; a ficha técnica troca a versão da competência do atendimento (§9).

`Report` = `{ customer: { id, name, source, sourceId }, from, to, months, generatedAt, coverage, notes, operations, analysis }`:
- `coverage` = `{ tasks, tickets, months }`. Cada recurso: `{ available, status: "succeeded"|"failed"|"not_synced", count, error, upstreamStatus, missingMonths, updatedAt }`; disponível só se todas as competências do período tiverem sync `succeeded` (RN-25). `months` = `[{ period, tasks, tickets }]` com o status de cada competência;
- `notes` = `ReportNotes` do período exato, ou `null`;
- `operations` = `Operation` + `review` (`ReportReview` ou `null`) dos atendimentos citados na análise: do período e anteriores ligados a ele;
- `analysis` = resultado do calculador (porte de `reporting.js`/`report360.js`, RN-30–39): `period`, `cutoff` (mín. entre fim do período e agora), `tickets` (abertos, fechados, saldo anterior, SLA de chamados), `visits` (realizadas, programadas, sem data), `tasks` (tipo, sistemas, caso, vínculo, origem da análise, horários em uso), `totals`, `typeCounts`, `systems`, `locations`, `occurrences`, `actions`, `issues`, `cases`, `timing` (`slaPercent: null` = "A conferir") e `quality`.

`ReportReview` = `{ operationId, revision, review, updatedAt }`. `review` = `{ reviewedBy, type, priority, demandAt, firstServiceAt, startedAt, endedAt, timingVerified, occurrences[], checklist[], materials[], evidence[], action }`.
`ReportNotes` = `{ customerId, startDate, endDate, revision, notes: { responsible, scope, summary, conclusion, reviewedBy }, updatedAt }`.

**Regras dos relatórios (B06):**
- **Período:** `from`/`to` (e `startDate`/`endDate` das notas) são dias `20AA-MM-DD` existentes, inclusivos, no fuso `AUVO_TIMEZONE`. Início ≤ fim ("O fim do período deve ser posterior ao início.") e no máximo 12 meses ("O período pode ter no máximo 12 meses."): o fim vai até o dia anterior ao mesmo dia, 12 meses depois. Data inválida → "Período inválido.".
- **Revisão (RF-41):** schemas portados de `lib/report-review.ts`, com os mesmos limites (RN-33) e mensagens. Diferenças: texto acima do limite, opção fora da lista e tipo errado → `400` (a versão Sites cortava ou trocava em silêncio); data vazia → `null`. Data e hora exigem fuso explícito e são gravadas em UTC. Linhas vazias de checklist, materiais e evidências são descartadas. Horário conferido no futuro → `400` "Horários confirmados de atendimento não podem estar no futuro.".
- **Concorrência:** sem `revision` cria (revisão ou nota já existente → `409 REVISION_CONFLICT`); com `revision` atualiza só se for a atual (senão `409`). A resposta traz a nova `revision`.
- **Revisão de qualquer atendimento da organização** (tarefa ou chamado), com ou sem cliente vinculado. `record_reviews.reviewed_by` guarda o usuário que salvou; `review.reviewedBy` é o nome de quem conferiu, informado pelo analista.
- **Notas (RF-42):** uma por cliente e período exato; outro intervalo é outra nota.
- **Auditoria:** `report.review_saved` (`entityType = "operation"`) e `report.notes_saved` (`entityType = "report_notes"`, `entityId = "{customerId}:{startDate}:{endDate}"`) gravam só a `revision` antes/depois e o período, nunca o texto (RNF-11).
- **Histórico carregado:** atendimentos do cliente com data de referência antes do fim do período, mais os sem data das competências do período. O histórico liga retornos, casos e ações anteriores; o que conta no período segue RN-36–39 e as regras de visita: realizada = data no período e já passada; programada = data futura no período; sem data = competência do período.
- **Chamados:** enquanto `needsMapping` (RN-27), o SLA de chamados fica "A conferir" e eles aparecem em `tickets.unknown`.
- **Cache (§9):** a chave do relatório inclui um resumo das versões do cliente (`report-customer:v1`) e de cada competência (`report-period:v1`), lidas antes dos dados. Salvar revisão ou notas troca a versão do cliente; sync e ficha técnica trocam a da competência. Leitura repetida em até 10 min com as mesmas versões vem do cache, com o mesmo `generatedAt`.
- **CSV (RF-43):** porte de `Zartic360UI.csv`, com as mesmas seções e colunas. UTF-8 com BOM, separador `;`, CRLF, todas as células entre aspas, prefixo `'` em célula que começa com `=`, `+`, `-`, `@`, tab ou CR. A OS aparece pelo número do Auvo. Datas na hora local (`AAAA-MM-DD HH:mm`) e horas com vírgula decimal. RNF-11: sem UUIDs, usuário, organização, contato ou documento do cliente, e sem o relato e o questionário completos da ficha. Arquivo `relatorio-{from}-{to}.csv`.

`ProcessSummary` = `{ id, templateId, templateName, sector, title, reference, revision, steps: ProcessStep[], createdAt, updatedAt }`. `Process` = `ProcessSummary` + `{ history: ProcessHistoryEntry[], files: ProcessFile[] }`.
`ProcessStep` = `{ id, title, suggestedRole, guidance, dependency, evidence, status, assignee, assigneeName, due, originalDue, notes, reason, hours, startedAt, completedAt, blockedAt, blockedMs }` (datas ISO-8601 UTC; `blockedMs` em milissegundos).
`ProcessHistoryEntry` = `{ at, actorId, actorName, action, stepId, before, after, reason }`, com `before`/`after` = `{ status, due, assignee, assigneeName, hours }` ou `null`.
`ProcessFile` = `{ id, stepId, name, mime, sizeBytes, uploadedBy, uploadedByName, createdAt }`.

**Regras de processos e anexos (B07):**
- **Catálogo (RF-50):** `process-catalog.json` da versão Sites, sem mudanças, validado por Zod no boot (JSON inválido impede a API de subir) e mantido em memória (§9). Ids de modelo e de etapa são únicos no catálogo. As etapas são copiadas para o processo na criação: mudar o catálogo não altera processos já iniciados. `templateId` inexistente → `400` "Modelo não encontrado.".
- **Criação:** `title` 1–180 e `reference` até 200 caracteres, aparados; texto acima do limite → `400` (a versão Sites cortava). Todas as etapas nascem "Não iniciada", sem responsável, prazo ou horas. O histórico começa com "Processo criado com responsáveis em aberto.".
- **Listagem:** ordem `(updatedAt desc, id desc)`; `limit` 1–100 (padrão 50); cursor opaco (adulterado → `400`); `sector` filtra por igualdade. Os itens trazem as etapas; histórico e anexos ficam no detalhe.
- **Acesso (RN-47):** o guard exige `processes:view`/`:edit`; o service confere o setor do registro. Sem `peopleProcesses:view`, os processos de DP ficam fora da lista e respondem `404` com a mesma mensagem de inexistente, inclusive nos anexos. Com `view` e sem `edit`, alterar etapa, anexar e remover → `403`. Criar processo de DP exige `peopleProcesses:edit` (`403`).
- **Etapa (RF-51):**
  - `PATCH` parcial: campo ausente fica como está; corpo sem nenhum campo da etapa → `400`. Exige a `revision` do processo. Ordem das checagens: `404` processo → RN-47 → `404` etapa → `409 REVISION_CONFLICT` → `400` → `422`;
  - `due`: data e hora com fuso, gravada em UTC; `null` remove o prazo. O primeiro prazo definido vira `originalDue` e é preservado (RN-43);
  - `reason` é a justificativa desta alteração, obrigatória ao entrar em "Bloqueada" (RN-42), ao alterar ou remover um prazo já definido (RN-43) e ao reabrir uma etapa concluída (RN-44). Faltou → `400` em `body.reason`. Fica gravada na etapa e no histórico. Etapa que já estava bloqueada não pede o motivo de novo;
  - concluir (ou manter concluída) sem anexo na etapa → `422 UNPROCESSABLE` (RN-41). Faltas que o próprio pedido corrige (`400`) vêm antes;
  - `startedAt` é marcado na primeira saída de "Não iniciada"; ao sair de "Bloqueada", o tempo desde `blockedAt` soma em `blockedMs` (RN-42); `completedAt` é preservado enquanto a etapa segue concluída;
  - `notes` até 3000 e `reason` até 1000 caracteres; `hours` número de 0 a 100000 (RN-45). Fora disso → `400`;
  - RN-48: `assignee` (UUID ou `null`) é conferido sempre que vem no corpo, mesmo igual ao atual. Convidado, suspenso, de outra organização ou inexistente → `400` "Selecione um usuário ativo ou deixe em aberto.". O proprietário vale mesmo antes de aceitar o convite. `assigneeName` guarda o nome na atribuição;
  - sem mudança efetiva → `200` com o registro atual, sem gravar nem auditar. Cada alteração entra no histórico do processo, que guarda as últimas 500 (a auditoria guarda todas).
- **Anexos (RF-52, RN-46):**
  - `multipart/form-data` com um arquivo no campo `file`; outros campos são ignorados. Sem multipart → `415`; corpo declarado acima de 11 MB → `413` antes da leitura. Limite de 30 envios por minuto por IP;
  - ordem: `404`/RN-47 → arquivo ausente ou vazio `400` → acima de 10 MB `413` → tipo fora de PDF/PNG/JPEG/WebP pelos primeiros bytes `415` → etapa com 30 anexos `422`;
  - o nome é só um rótulo: último segmento do caminho, sem caracteres de controle nem marcas de direção, até 180 caracteres (vazio → "Documento"). A chave é `processes/<org>/<run>/<fileId>`, só com IDs do servidor;
  - grava o objeto e depois, numa transação que trava o processo, reconta os anexos, grava `process_files` e a auditoria. Se a transação falhar, o objeto é apagado. Falha do armazenamento → `503`;
  - anexar e remover não mudam a `revision` do processo;
  - download: `Content-Type` de `process_files.mime` (o driver local não guarda o tipo), `Content-Disposition: attachment` com nome ASCII e `filename*` UTF-8, `nosniff` e `private, no-store`. Registro sem objeto → `404` "Documento não disponível." com log `process_file_object_missing`;
  - remoção: registro e auditoria numa transação com o processo travado; depois do commit, o objeto. Se apagar o objeto falhar, a remoção vale e o órfão fica no log (`process_file_object_delete_failed`). O último anexo de etapa concluída → `422` (RN-41).
- **Auditoria:** `process.created` (`entityType = process`; `after` = `templateId`, `sector`, `title`); `process.step_updated` (`before`/`after` com `stepId` e só o que mudou entre `status`, `due`, `assignee` e `hours`; notas e justificativas aparecem só como `notesChanged`/`reasonChanged`, RNF-11); `process.file_uploaded` e `process.file_deleted` (`entityType = process_file`; `runId`, `stepId`, `name`, `mime`, `sizeBytes`).
- **Migração (B10):** os payloads da versão Sites são convertidos para o formato de `storedRunPayloadSchema` (o responsável `owner` vira o UUID do proprietário; histórico com `actorName`). Payload ilegível responde `500`, com log `process_payload_unreadable` sem o conteúdo.

`RecruitmentItem` = um destes, pelo campo `kind`, todos com `{ kind, id, revision, createdAt, updatedAt }`:
- `RecruitmentCandidate` (`kind = "candidate"`, `id` UUID) = `{ origin: "import"|"manual", externalId, selection, name, email, location, summary, stability: 0|1|null, operations: 0–3, education: 0|1|2|null, sources: [{ url, subject, received, files }], text, preference, reviewStatus, notes, distance: { Olinda, Paiva }, distanceEvidence: { Olinda, Paiva }, history: [{ at, actor, action, status?, notes?, distance? }] }`. Texto sem valor vem `""` (como na versão Sites); `externalId` e `selection` vêm `null` no cadastro manual sem seleção; distância sem medição vem `null`.
- `RecruitmentAssessment` (`kind = "assessment"`, `id` = SHA-256 hex) = a análise da versão Sites: `{ response, name, role, title, schema, date, score, points, max, exact, totalQuestions, dimensions[], details[], open[], summary, notes, reviewStatus: "A revisar"|"Revisado", scope, importedAt, actor, reviewedBy, reviewedAt }`.
- `RecruitmentSelection` (`kind = "selection"`, `id` enviado pelo robô) = `{ title, since, periodLabel, messageCount, notes }`.
- `RecruitmentImportRun` (`kind = "run"`, `id` UUID) = `{ selection, added, existing, actor, at, source }`: o histórico de importações.

`RecruitmentSettings` = `{ Olinda, Paiva, radiusKm: 10, revision, updatedAt }` (`revision` e `updatedAt` `null` antes do primeiro `PUT`).

**Regras do recrutamento (B08):**
- **Porte:** `lib/recruitment.ts` e `lib/questionnaires.ts` da versão Sites, com a mesma análise de questionários. Os catálogos `questionnaire-catalog.json` e `finance-questionnaire-banks.json` são copiados sem mudanças, validados por Zod no boot (JSON inválido impede a API de subir) e mantidos em memória (§9). Diferença deliberada, como nos outros módulos: texto acima do limite → `400`; a versão Sites cortava.
- **Listagem (RF-60):** candidatos, avaliações, seleções e execuções, em ordem `(updatedAt desc, kind desc, id desc)`. As bases ficam fora (rota própria). `kind` filtra por tipo; `limit` 1–100 (padrão 50); cursor opaco; cursor adulterado → `400`.
- **Cadastro manual:** `name` 1–200 (obrigatório), `email` válido ou vazio (até 254), `location` até 200, `summary` até 10000, `text` até 60000, `preference` até 30, critérios opcionais (ausentes: `stability` e `education` a confirmar, `operations = 0`). `selection`, se vier, precisa existir na organização (`400` "Seleção não encontrada."). Nasce "A revisar", com `origin = manual` e sem fontes. Campo desconhecido → `400`.
- **Revisão do candidato (RN-51/52):** `PATCH` parcial, com a `revision` atual e ao menos um campo. Ordem: `404` → `409 REVISION_CONFLICT` → `400`. Etapas: "A revisar", "Solicitar informações", "Entrevistar", "Em entrevista", "Banco de talentos", "Não avançar", "Contratado". `notes` até 5000; distância em km de 0 a 20000 (`null` remove); evidência até 1000. As regras valem para o resultado (o que veio mais o que já estava): "Não avançar"/"Contratado" sem `notes` → `400` "Registre a justificativa da decisão humana."; distância sem evidência da mesma base → `400` "Informe a fonte/rota e a data da distância.". Cada revisão entra no histórico do candidato (últimas 100). Sem mudança efetiva → `200` sem gravar nem auditar. A revisão não muda os dados importados (nome, resumo, critérios).
- **Questionários (RN-50):** `responses` com 1 a 20 arquivos JSON exportados pelos questionários (V7, ZARTIC-360-1, FIN-1, FIN-2), em lote de até 4 MiB (`413` acima). Arquivo inválido → `400` com a mensagem da versão Sites e o número do arquivo ("Arquivo 2: …"); `details.fields` traz cada arquivo recusado (`body.responses.<índice>`). Nada é gravado. O mesmo arquivo duas vezes no lote conta uma vez. `ids` traz o id de cada arquivo, na ordem enviada.
- **Revisão da avaliação:** `reviewStatus` "A revisar" ou "Revisado", `notes` até 5000, `revision` atual. Ordem: `404` → `409` → `400` ("Revisado" sem `notes`: "Registre as evidências e a avaliação das respostas abertas."). Grava `reviewedBy` (nome) e `reviewedAt`. Sem mudança → `200` sem gravar.
- **Bases (settings):** `Olinda` e `Paiva` até 500 caracteres cada (vazio aceito). Sem `revision` cria; já existe → `409`. Com `revision` atualiza se for a atual; senão, ou se ainda não existe, `409`. O raio é fixo em 10 km.
- **Importação pelo robô (RF-61, RN-53):**
  - `access = { scopes: { allOf: ["recruitment:import"] }, principals: ["service"] }`: usuário, mesmo com `recruitment:edit`, recebe `403`; a conta de serviço recebe `403` nas rotas de usuário, mesmo que tenha escopos `recruitment:view`/`:edit` (RN-10). Sem cookie, CSRF ou Origin.
  - Corpo (estrito, até 4 MiB): `selection` = `{ id (letras sem acento, números, `.`, `:`, `-`, `_`; até 100), title (1–200), since (data `YYYY-MM-DD` ou data e hora com fuso), periodLabel? (≤ 120), messageCount? (≥ 0), notes? (≤ 2000) }`; `candidates` com 0 a 250 itens `{ id (`[-a-zA-Z0-9_:.@]`, até 200), name (1–200), email? (≤ 254), location? (≤ 200), summary (≤ 10000), stability (0, 1 ou null), operations (0–3), education (0, 1, 2 ou null), sources (1–40: `{ url (https://mail.google.com/…, ≤ 2000), subject? (≤ 300), received? (≤ 60), files? (até 20, ≤ 200 cada) }`), text? (≤ 60000), preference? (≤ 30) }`; `source?` (≤ 120, padrão "Importação assistida"). Mensagens da versão Sites ("Importe até 250 candidatos por lote.", "Seleção obrigatória.", "Nome e data inicial obrigatórios.", "Candidato inválido.", "Origem de e-mail inválida.", "Critérios inválidos.").
  - Id externo repetido no lote → `400` "O lote contém candidatos repetidos. Corrija antes de importar." com `details` = `{ duplicates (até 50), duplicateCount }` (a versão Sites ignorava o segundo).
  - O lote é validado inteiro antes de gravar e gravado numa transação: seleção (se nova), candidatos novos (os existentes ficam como estão) e uma execução no histórico (`kind = run`), mesmo sem candidato novo. O candidato nasce "A revisar", com o histórico "Análise importada" no nome da conta de serviço.
- **Auditoria:** `recruitment.candidate_created` (`after` = `origin`, `selection`, `reviewStatus`); `recruitment.candidate_updated` (`revision` e `reviewStatus` antes/depois; `notesChanged`, `distanceChanged`, `distanceEvidenceChanged`); `recruitment.questionnaires_imported` (`added`, `existing`, `total` e os ids inseridos); `recruitment.assessment_reviewed` (`revision`, `reviewStatus`, `notesChanged`); `recruitment.settings_updated` (endereços das bases e `revision`); `recruitment.candidates_imported` (`entityType = recruitment_selection`, `entityId` = id da seleção; `selectionCreated`, `added`, `existing`, `total`, `runId`, `source`). Sem nome, e-mail, texto, observações ou distâncias do candidato (RNF-11).
- **Payload ilegível** (migração, edição manual) → `500`, com log `recruitment_payload_unreadable` (tipo, id e caminhos dos campos, sem o conteúdo).
- **Migração (B10):** os itens da versão Sites mantêm o tipo e o payload, convertidos aos schemas de `recruitment.schemas.ts`: candidato com `origin = import`, `externalId` = parte do id antiga depois de `{seleção}:`, `id` = UUID derivado (`importedCandidateId`) e texto ausente como `""`; avaliações e seleções mantêm o id; execuções mantêm o UUID; `settings` mantém `Olinda` e `Paiva`.

`Overview` = `{ generatedAt, customers: { active }, operations: { period, tasks, tickets }, sync: { failed }, processes: { late } | null }`.

`Article` = `{ id, title, category, icon, color: "gold"|"mint"|null, minutes, summary, intro, sections: ({ title, text } | { title, items: string[] })[] }`.

**Regras dos artigos e da visão geral (B09):**
- **Artigos (RF-70):** porte de `lib/articles.ts` da versão Sites, com o mesmo texto, para `src/modules/articles/content/articles.json`. A seção em tupla vira objeto: `{ title, text }` (parágrafo) ou `{ title, items }` (lista). A cor vazia vira `null`. O arquivo é validado por Zod no boot: campo desconhecido, texto vazio ou longo demais e id repetido impedem a API de subir. Fica em memória e muda só com deploy (§9). A resposta traz todos os artigos, na ordem do arquivo.
- **Visão geral (RF-71):** só para usuários (`home:view`). Só números, nunca registros, nomes ou ids:
  - `customers.active`: clientes com `active = true`;
  - `operations`: tarefas e chamados com `source_period` = competência atual (`period`, no fuso `AUVO_TIMEZONE`);
  - `sync.failed`: pares (recurso, competência) cuja última sincronização falhou (`sync_state.status = failed`);
  - `processes.late`: processos com ao menos uma etapa não "Concluída" e com prazo vencido (regra "Atrasado" da versão Sites). Prazo fora do formato ISO-8601 UTC gravado pela API (`toISOString()`) não conta e não derruba a consulta. `null` sem `processes:view`; os do setor "DP e RH" só entram com `peopleProcesses:view` (RN-47).
- **Consulta:** uma só, com uma contagem por indicador, todas filtradas pela organização. O `EXPLAIN` (teste de integração) confere que cada tabela é lida por um índice que começa por `organization_id` (`ix_customers__organization_id_name`/`uq_customers__organization_id_id`, `ix_operations__organization_id_source_period`/`uq_operations__…`, `pk_sync_state`, `ix_process_runs__organization_id_sector`/`uq_process_runs__…`), com a organização na condição do índice e sem varredura completa. Nenhum índice novo.
- **Cache:** `overview:v1:{orgId}` guarda os agregados da organização inteira por 60 s; cada resposta filtra pelos escopos de quem pede. `generatedAt` diz quando os números foram calculados. Processos atrasados mudam com o relógio e com as etapas (B07) sem invalidação: valem pelo TTL.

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
| `principal:v1:{userId}` | status, permissões, `permission_version` | 60 s | Salvar usuário, aceitar convite, suspender |
| `session-revoked:v1:{familyId}` | marca de revogação | = TTL do access | Escrito em logout/reuso/suspensão |
| `overview:v1:{orgId}` | agregados da visão geral da organização, sem filtro por escopo (cada resposta filtra) | 60 s | Cadastro e importação de clientes; fim da sync, com sucesso ou falha. Processos: só o TTL |
| `report:v1:{orgId}:{customerId}:{from}:{to}:{versões}` | relatório completo (`Report`); `{versões}` = resumo (sha256) da versão do cliente e de cada competência coberta | 10 min | Troca de versão: revisão e notas (cliente); sync do período e ficha técnica (competência) |
| `report-customer:v1:{orgId}:{customerId}` | versão (aleatória) das revisões e notas do cliente | 24 h | Trocada após salvar revisão de atendimento do cliente ou notas |
| `report-period:v1:{orgId}:{period}` | versão (aleatória) dos dados da competência | 24 h (maior que a do relatório) | Trocada após sync do período e ficha técnica; relatórios com a versão antiga deixam de ser lidos, sem varrer chaves |
| Catálogos/artigos | JSON estático | memória do processo | Deploy |

Redis é obrigatório em produção. Falhas de cache são logadas e ignoradas (RNF-08).

---

## 10. Observabilidade

- **Logs:** pino JSON; campos fixos `time`, `level`, `msg`, `reqId`, `actor` (após autenticação). Redação de `authorization`, `cookie`, `set-cookie`, `password`, `token`, `apiKey`, `apiToken`. E-mails só mascarados; retenção de 30 dias (RNF-14).
- **Correlation ID:** `X-Request-Id` recebido (8–64 caracteres `[A-Za-z0-9._:-]`) ou UUID gerado; devolvido na resposta e propagado ao contexto (auditoria, chamadas Auvo).
- **Métricas:** `http_request_duration_seconds{method,route,status}`, `auvo_requests_total{resource,status}` (`resource` ∈ `login`, `customers`, `tickets`, `tasks`, `task`; `status` = HTTP, `timeout` ou `error`), `auvo_request_duration_seconds{resource}`, `cache_operations_total{op,result}`, `storage_operation_duration_seconds{op,result}` (porta `ObjectStorage`; `op` ∈ `put`, `get`, `delete`; `result` ∈ `ok`, `not_found`, `error`), métricas padrão do processo Node.
- **Healthchecks:** usados pelo Docker Compose e pelo proxy.

---

## 11. Migração da versão Sites (D1 → PostgreSQL)

1. Exportar o D1 (`wrangler d1 export`) para SQL/JSON.
2. Criar a organização preservando o `owner_id` antigo como `organizations.id` quando for UUID; caso contrário, gerar um novo e **recriptografar** `connection_secrets` (o AAD muda).
3. Proprietário: criar `users` com `role=owner`, `status=invited` e emitir convite via CLI (`owner:create`).
4. Membros (`system_members`): criar como `invited` com a mesma matriz; enviar convites.
5. Converter os `payload` em colunas + jsonb conforme §7.2; mapear `customer_id` texto (`auvo:123`) → UUID novo via tabela de correspondência.
6. Validar: contagem por tabela, amostra de 22 tarefas com vínculo de cliente (mesma checagem da versão atual), relatório de um mês comparado lado a lado.
7. D1 fica somente leitura até o aceite.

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
