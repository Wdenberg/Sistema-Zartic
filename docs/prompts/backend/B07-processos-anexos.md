# B07 — Processos e anexos

**Pré-requisitos:** B02
**Leitura obrigatória do agente:** `SPEC.md` RF-50–52, RN-40–48; ADR-010 e ADR-015 (armazenamento); legado `lib/processes.ts`, `lib/process-catalog.json` (paths `create`, `run`, `step`, `upload`, `file`, `members`)

---

## Prompt

1. Porte `lib/processes.ts` para `src/modules/processes/` mantendo o catálogo (`process-catalog.json`, carregado em memória no boot e validado por Zod) e as regras RN-40–45 em funções puras (`step.rules.ts`).
2. Rotas:
   - `GET /api/processes`, `GET /api/processes/{id}` (`processes:view`);
   - `POST /api/processes` (`processes:edit`);
   - `PATCH /api/processes/{id}/steps/{stepId}` (`processes:edit`, com `revision`);
   - `POST /api/processes/{id}/steps/{stepId}/files` (`processes:edit`, multipart via `@fastify/multipart`, limite de 11 MB);
   - `GET /api/processes/files/{fileId}` (`processes:view`, stream da porta `ObjectStorage` com `Content-Type` de `process_files.mime`, `Content-Disposition: attachment` e nome sanitizado);
   - `DELETE /api/processes/files/{fileId}` (`processes:edit`).
   - RN-47: processo do setor "DP e RH" exige também `peopleProcesses:view`/`:edit`, checado no service. Sem acesso → 404, para não revelar a existência.
3. **Novo endpoint**, que o legado usa (`members`) e o SPEC ainda não lista: `GET /api/processes/assignees` (`processes:view`), com usuários `active` da organização + proprietário (RN-48). **Adicione-o ao `SPEC.md` §8.6.**
4. Anexos (RN-46):
   - tipo por magic bytes, até 10 MB, até 30 por etapa;
   - chave `processes/<org>/<run>/<fileId>` (formato validado pela porta; IDs gerados pelo servidor, nunca o nome do arquivo);
   - **use só a porta `ObjectStorage`**, injetada no service. Nunca importe um driver (`local-fs-storage`, `s3-storage`) nem leia `STORAGE_DRIVER`: o service não sabe se o arquivo está no disco ou no S3 (ADR-015);
   - o tipo do arquivo é o de `process_files.mime`: o driver local não guarda `Content-Type`, e `get` pode devolvê-lo `undefined`;
   - grave no storage e depois em `process_files`; se o insert falhar, apague o objeto;
   - concluir etapa exige anexo (RN-41) → 422 `UNPROCESSABLE`.
5. Auditoria: `process.created`, `process.step_updated` (before/after da etapa), `process.file_uploaded`, `process.file_deleted`.

### Testes obrigatórios
- Cada regra RN-40–48.
- PDF com extensão `.png` aceito como PDF; executável renomeado rejeitado.
- Acesso a processo de DP sem escopo → 404.
- Storage falso (porta `ObjectStorage` em memória) nos unitários. Na integração, pode usar o driver local numa pasta temporária.

### Teste opcional contra o R2 de homologação
- Continua opcional. Dev e produção usam o disco (ADR-015), e o R2 é o destino provável da migração para a nuvem. A suíte de contrato já roda contra o driver local e, com `S3_TEST_*`, contra o SeaweedFS, mas o comportamento S3 do R2 pode diferir.
- Crie `test/s3-staging/attachments.s3-staging.test.ts` reaproveitando `describeObjectStorageContract` (`test/contracts/object-storage.contract.ts`) com `createS3Storage` real contra um bucket R2 **de homologação**. Acrescente o que é próprio do S3: o `Content-Type` gravado volta igual no `get`.
- **Só roda quando** `S3_STAGING_ENDPOINT`, `S3_STAGING_BUCKET`, `S3_STAGING_ACCESS_KEY_ID` e `S3_STAGING_SECRET_ACCESS_KEY` estiverem definidas (`describe.skipIf`), por um script próprio (`test:s3-staging`). Fica **fora** do `pnpm test` e da CI padrão.
- Chaves sob o prefixo `test/<id-aleatório>/`, apagadas no `afterAll` mesmo em caso de falha. Nunca use o bucket de produção nem dados reais.
- Siga o roteiro já documentado no `DEVELOPER.md` §6.1. Ajuste-o se os nomes mudarem.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, o `SPEC.md` já deve estar atualizado no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.


## Relatório de entrega

A B07 está pronta em feat/processes (criada a partir da Developer), em dois commits. Typecheck, lint, db:check e a suíte inteira passam: 50 arquivos, 644 testes. Não fiz push.

1. Resumo

- Criei o módulo src/modules/processes/. O catálogo é validado por Zod no boot e fica em memória; as regras RN-40 a RN-45 são funções puras em step.rules.ts.
- Rotas novas em /api/processes: listagem paginada, catálogo, responsáveis (RN-48), criação, detalhe, alteração de etapa com revision, envio de anexo, download e remoção de anexo.
- RN-47 é conferida no service. Quem não tem peopleProcesses:view não vê o processo de DP e recebe 404. Quem só tem view recebe 403 ao tentar alterar.
- Os anexos usam só a porta ObjectStorage. O tipo é detectado pelos primeiros bytes. Se a gravação no banco falhar, o objeto já gravado é apagado. O Content-Type do download vem de process_files.mime.
- A auditoria grava process.created, process.step_updated, process.file_uploaded e process.file_deleted na mesma transação da alteração. Criei a métrica storage_operation_duration_seconds e um índice para a ordem da listagem.
- O teste opcional contra o R2 de homologação roda com pnpm --filter @zartic360/api test:s3-staging. Ele fica fora do pnpm test e da CI. Não o rodei contra um bucket real porque não há credenciais aqui; só confirmei que ele é pulado sem as variáveis.

2. Arquivos

Criados
- Módulo, em apps/api/src/modules/processes/: process-catalog.json (cópia exata do apps/web), process-catalog.ts, step.rules.ts, process-files.ts, processes.schemas.ts, processes.repository.ts, processes.service.ts, processes.routes.ts.
- Testes unitários: step.rules.test.ts, process-files.test.ts, process-catalog.test.ts, processes.service.test.ts e src/infra/observability/metrics.test.ts.
- Apoio aos testes: test/fakes/memory-storage.ts, test/fakes/processes-uow.ts, test/fixtures/processes/files.ts.
- Teste de integração: test/integration/processes.test.ts (driver local numa pasta temporária).
- Teste do R2: test/s3-staging/attachments.s3-staging.test.ts e vitest.s3-staging.config.ts.
- Migration: migrations/0005_process_runs_updated_at_index.sql e meta/0005_snapshot.json.

Alterados
- apps/api/src/app.ts, infra/observability/metrics.ts, infra/db/schema/workflows.ts.
- test/integration/helpers.ts (aceita um storage próprio).
- apps/api/package.json (dependência e script), tsconfig.json, migrations/meta/_journal.json, pnpm-lock.yaml.
- SPEC.md e DEVELOPER.md (§5 e §6.1).

3. Decisões que não estavam nos documentos

Todas, menos as duas últimas, já estão no SPEC.md (seção "Não lançado", RN-41, RN-47, §7.2, §8.6, §10).
- Endpoint GET /api/processes/catalog: a versão Sites devolvia modelos e indicadores junto com a lista; agora a lista é paginada e o catálogo tem rota própria.
- PATCH da etapa: é parcial (campo ausente fica como está). A falta de justificativa (bloqueio, mudança de prazo, reabertura) dá 400 em body.reason. O 422 fica só para RN-41, o limite de 30 anexos e a remoção do último anexo.
- RN-41 ampliada: o último anexo de uma etapa concluída não pode ser removido (422).
- Criar processo de DP exige peopleProcesses:edit.
- Responsáveis (RN-48): o proprietário é sempre um responsável válido, mesmo como convidado. O assignee é conferido sempre que vem no corpo.
- Anexos: tipo errado dá 415, acima de 10 MB dá 413, arquivo vazio dá 400. Limite de 30 envios por minuto por IP. Anexar e remover não mudam a revision do processo.
- Histórico: o histórico do processo guarda as últimas 500 alterações.
- Auditoria: não grava o texto de notas nem de justificativas, só notesChanged/reasonChanged (RNF-11).
- Erros e limites: falha do armazenamento dá 503. Título acima de 180 caracteres dá 400 (a versão Sites cortava o texto).
- Teste do R2: ele se recusa a rodar se S3_STAGING_BUCKET for igual a S3_BUCKET. Também criei a variável opcional S3_STAGING_FORCE_PATH_STYLE; as duas estão no DEVELOPER.md.
- Métrica de armazenamento: só a porta entregue ao módulo é medida. O health check continua usando o storage direto.

4. Checklist AGENTS.md §6

Build e qualidade
- ✅ typecheck sem erros.
- ✅ lint sem erros.
- ✅ test: 644 passaram. Os 12 pulados já existiam: 4 testes do driver local que só rodam no Linux e 8 do contrato S3 sem S3_TEST_*.
- ✅ Sem console.log, any ou TODO. O relógio entra por injeção.

Segurança
- ✅ As 9 rotas têm config.access: processes:view para leitura e :edit para escrita. O service confere DP de novo.
- ✅ Toda consulta filtra por organization_id do principal. Há teste de isolamento entre organizações.
- ✅ Nenhum segredo em resposta, log ou auditoria. As chaves de armazenamento só têm IDs do servidor e os testes usam *.invalid.
- ✅ Entradas com limite: textos 180/200/3000/1000, stepId por regex, arquivo de 10 MB, corpo de 11 MB, 30 anexos por etapa e limites de partes do multipart.

Banco
- ✅ A migration 0005 só cria um índice; uma migration seguinte o remove com DROP INDEX. db:check ok.
- ✅ O nome ix_process_runs__organization_id_updated_at_id segue o §4.3. Nenhuma FK nova.
- ✅ Escritas pelo uow, com auditoria na mesma transação. O armazenamento fica fora da transação, com compensação.

Contratos e documentação
- ✅ Schemas de resposta declarados. O /docs mostra escopos e erros, e o download aparece como binário por tipo.
- ✅ SPEC.md atualizado, sem mudar o número de versão.
- N/A ADR: usa a porta decidida no ADR-015, sem decisão arquitetural nova.
- N/A .env.example/env.ts: a API não tem variável nova. As S3_STAGING_* são só do teste opcional e estão documentadas no DEVELOPER.md §6.1.

Operação
- ✅ As quatro ações são auditadas com ator, antes/depois e contexto da requisição.
- ✅ Logs nas falhas externas (process_storage_failed, process_file_object_missing, process_file_orphan_cleanup_failed, process_file_object_delete_failed) e métrica do armazenamento.
- N/A Cache: o catálogo é uma constante carregada no boot; nenhum set novo na porta Cache.

5. Pendências e riscos

- B10: os payloads da versão Sites precisam ser convertidos para o formato de storedRunPayloadSchema. Em especial, o responsável owner gravado como texto vira o UUID do proprietário. Payload ilegível responde 500.
- Front: o apps/web/public/processes.js ainda usa o contrato antigo (lista com catálogo, members, gravação do processo inteiro). Fica para a tarefa do front.
- Objetos órfãos: se apagar um objeto falhar, ele fica no armazenamento e só aparece no log. Não há rotina de limpeza.
- Memória: o envio carrega o arquivo inteiro na memória (até 10 MB). O limite de 30 envios por minuto por IP reduz o risco, e ele depende do trustProxy estar certo atrás do proxy.
- Dependência, para justificar no PR: @fastify/multipart 10.1.9.
  - O que resolve: lê o multipart com limites por tamanho, por arquivo e por número de partes.
  - Alternativa nativa: escrever um parser de multipart à mão, o que é mais arriscado.
  - Licença e manutenção: MIT, mantido pela organização Fastify. Traz junto o @fastify/busboy.
- Próximos passos: o teste do R2 precisa ser rodado contra o bucket de homologação. A branch não foi enviada ao remoto; o PR para a Developer fica com você.
