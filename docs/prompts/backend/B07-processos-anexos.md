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
