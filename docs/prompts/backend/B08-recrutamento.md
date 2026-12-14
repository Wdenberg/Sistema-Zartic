# B08 — Recrutamento e importação por conta de serviço

**Pré-requisitos:** B02
**Leitura obrigatória do agente:** `SPEC.md` RF-60, RF-61, RN-50, RN-51; ADR-006; legado `lib/recruitment.ts`, `lib/questionnaires.ts`, `app/api/recruitment-service/route.ts` (paths `candidate`, `import`, `questionnaire-import`, `assessment-review`, `settings`)

---

## Prompt

1. Porte `lib/recruitment.ts` e `lib/questionnaires.ts` para `src/modules/recruitment/`, com validação Zod e a mesma análise de questionários.
2. Rotas para usuários:
   - `GET /api/recruitment` (`recruitment:view`, paginado);
   - `POST /api/recruitment/candidates` e `PATCH /api/recruitment/candidates/{id}` (`recruitment:edit`, com `revision`);
   - `POST /api/recruitment/questionnaires/import` (`recruitment:edit`, RN-50: 1–20 arquivos, lote até 4 MB, todos validados antes de gravar);
   - `POST /api/recruitment/assessments/{id}/review` (`recruitment:edit`).
3. **Novo endpoint** usado pelo legado (`settings`): `GET`/`PUT /api/recruitment/settings` (`recruitment:view`/`:edit`). **Adicione-o ao `SPEC.md` §8.6.**
4. **Importação por robô** (substitui `/api/recruitment-service`): `POST /api/recruitment/import` com `config.access = { scopes: { allOf: ['recruitment:import'] }, principals: ['service'] }`. Idempotente por id externo, auditado com ator `service`.
5. Auditoria `recruitment.*` para criação, alteração, importação e revisão.

### Testes obrigatórios
- Usuário com `recruitment:edit` não acessa `/api/recruitment/import` (403).
- Conta de serviço com `recruitment:import` não acessa rotas de usuário (403).
- Lote com 1 arquivo inválido não grava nenhum.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, o `SPEC.md` já deve estar atualizado no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.


O B08 está pronto na branch feat/recruitment, criada a partir da Developer, no commit ab9b406. Não fiz push.

- O que existe agora: o recrutamento da versão Sites (lib/recruitment.ts e lib/questionnaires.ts) roda na API, em src/modules/recruitment/. A análise dos questionários dá o mesmo resultado, e o id de cada avaliação é o mesmo SHA-256 do Sites.
- Rotas para usuários (9 no total, com a do robô): listagem paginada com filtro kind, catálogo de questionários, cadastro manual de candidato, revisão parcial do candidato com revision, importação de questionários e revisão de avaliação.
- Importação de questionários: de 1 a 20 arquivos, lote até 4 MiB. Todos os arquivos são analisados antes de qualquer gravação.
- Bases da vaga: GET/PUT /api/recruitment/settings, já documentado no SPEC §8.6.
- Robô: POST /api/recruitment/import aceita só conta de serviço com recruitment:import. Reimportar o mesmo candidato não duplica nem apaga a revisão humana.
- Auditoria: seis eventos recruitment.*, sem dados pessoais dos candidatos.
- Banco: não houve migration, porque a tabela recruitment_items já existia.
- Verificação:
  - typecheck e lint sem erros;
  - suíte inteira com 624 testes passando; os 12 ignorados já eram ignorados antes (permissões de arquivo no Windows e contrato S3 sem S3_TEST_*);
  - drizzle-kit check OK;
  - o build gera os dois catálogos JSON no dist.

Um problema que encontrei nos meus próprios testes: os testes obrigatórios de 403 passavam pelo motivo errado. Mesmo abrindo a rota do robô para usuários, eles continuavam verdes, porque a checagem de escopo também barrava. Reforcei os testes: a conta de serviço agora tem também os escopos de usuário, e o teste confere a mensagem específica da barreira de tipo de credencial. Refiz a checagem quebrando o código de propósito: cada um dos 3 testes obrigatórios agora falha quando a regra dele é removida.

2. Arquivos

Criados
- apps/api/src/modules/recruitment/:
  - questionnaire-catalog.json e finance-questionnaire-banks.json (cópias idênticas às do legado);
  - questionnaires.ts, recruitment.schemas.ts, recruitment.rules.ts, recruitment.repository.ts, recruitment.service.ts, recruitment.routes.ts;
  - testes: questionnaires.test.ts, recruitment.rules.test.ts, recruitment.service.test.ts.
- apps/api/test/fakes/recruitment-uow.ts
- apps/api/test/integration/recruitment.test.ts

Alterados
- apps/api/src/app.ts: registro do módulo.
- apps/api/src/modules/access/guard.plugin.ts: nova função requireService.
- SPEC.md: changelog em "Não lançado", RF-60/61 marcados como ✅, novas RN-52/53, auditoria (§6), modelo (§7.2), endpoints (§8.6) e regras do B08.

3. Decisões fora da documentação (todas já registradas no SPEC)

- Id público do candidato é um UUID. O robô usa ids externos que podem conter @ (e-mail), e esse id iria para a URL do PATCH, o que o AGENTS.md proíbe. Por isso:
  - candidato importado: UUID derivado de (organização, seleção, id externo), sempre o mesmo para o mesmo candidato;
  - candidato manual: UUID aleatório;
  - o id externo fica guardado só nos dados do candidato.
- POST /candidates cadastra um candidato por vez (o RF-60 fala em "cadastrar candidato", no singular). A tela do Sites deixava o usuário subir um lote de candidatos; agora só o robô importa em lote.
- Nova rota GET /api/recruitment/questionnaires. O Sites devolvia o catálogo junto com a lista; segui o precedente do catálogo de processos do B07.
- A listagem não traz as bases, que ganharam rota própria. O texto fixo integration que o Sites devolvia saiu da resposta.
- Revisão do candidato:
  - o PATCH é parcial e as regras valem para o resultado (o que veio no pedido mais o que já estava gravado);
  - só os campos da revisão humana são editáveis, como no Sites; nome, resumo e critérios não mudam;
  - pedido sem mudança devolve 200 sem gravar nem auditar.
- Divergências deliberadas do Sites:
  - texto acima do limite, ou mais de 40 origens por candidato, agora dá 400 (o Sites cortava em silêncio);
  - id externo repetido no lote do robô agora dá 400 (o Sites ficava com o primeiro).
- Comportamentos mantidos do Sites: a seleção guarda os dados da primeira importação, e um arquivo de questionário repetido no mesmo lote conta uma vez só.
- Erro em lote de questionários: a mensagem diz o número do arquivo ("Arquivo 2: …") e details.fields lista cada arquivo recusado.

4. Checklist do AGENTS.md §6

Build e qualidade
- ✅ typecheck
- ✅ lint
- ✅ test: 624 passando, 12 ignorados que já eram ignorados antes
- ✅ Sem console.log, sem any e sem TODO

Segurança
- ✅ As 9 rotas declaram config.access; a do robô é principals: ['service']
- ✅ Toda consulta filtra por organization_id, com teste de isolamento entre organizações
- ✅ Nenhum segredo nem dado pessoal de candidato em auditoria, log ou URL
- ✅ Validação Zod com limites em textos, listas e tamanho do lote

Banco
- N/A Migration: a tabela já existia no baseline
- N/A Nomes de constraints e índices: nenhum novo
- ✅ Importação do robô (seleção, candidatos, histórico e auditoria) numa única transação

Contratos e documentação
- ✅ Schemas de resposta declarados, com teste do /docs/json (incluindo a segurança da rota do robô)
- ✅ SPEC.md atualizado
- N/A ADR: nenhuma decisão arquitetural mudou
- N/A .env: nenhuma variável nova

Operação
- ✅ Auditoria das ações sensíveis
- N/A Métricas: não há integração externa nova; o payload ilegível gera log recruitment_payload_unreadable
- N/A Cache: o módulo não usa

5. Pendências e riscos

- Conflito com o B07: feat/processes ainda não está na Developer. Simulei o merge e há conflito no SPEC.md ("Não lançado" e tabela do §8.6) e no app.ts (registro dos módulos). É simples de resolver mantendo os dois lados; quem fizer o merge depois faz o rebase.
- Robô: precisa ser adaptado. Muda a URL, ele passa a usar chave Bearer (criada com service-account:create --scopes recruitment:import), e o contrato ficou estrito: campo desconhecido, id repetido ou id de seleção com @ ou espaço dão 400.
- F04 recrutamento (front): precisa trocar o caminho candidate por PATCH, enviar distâncias como número, paginar a lista, usar as rotas de bases e de questionários e remover o upload de lote de candidatos pelo usuário.
- B10 (migração D1): converter os ids antigos de candidato para o UUID derivado e tratar ids de seleção antigos fora do novo padrão.
- Limite de requisições: as rotas de lote ficam só no limite global; se precisar, ajustar no B11.
- docs/TAREFAS-RESTANTES.md: não mexi, porque é um arquivo seu fora do git.
