# B07 — Processos e anexos

**Pré-requisitos:** B02
**Leitura obrigatória do agente:** `SPEC.md` RF-50–52, RN-40–48; ADR-010; legado `lib/processes.ts`, `lib/process-catalog.json` (paths `create`, `run`, `step`, `upload`, `file`, `members`)

---

## Prompt

1. Porte `lib/processes.ts` para `src/modules/processes/` mantendo o catálogo (`process-catalog.json`, carregado em memória no boot e validado por Zod) e as regras RN-40–45 em funções puras (`step.rules.ts`).
2. Rotas:
   - `GET /api/processes`, `GET /api/processes/{id}` (`processes:view`);
   - `POST /api/processes` (`processes:edit`);
   - `PATCH /api/processes/{id}/steps/{stepId}` (`processes:edit`, com `revision`);
   - `POST /api/processes/{id}/steps/{stepId}/files` (`processes:edit`, multipart via `@fastify/multipart`, limite de 11 MB);
   - `GET /api/processes/files/{fileId}` (`processes:view`, stream do S3 com `Content-Disposition: attachment` e nome sanitizado);
   - `DELETE /api/processes/files/{fileId}` (`processes:edit`).
   - RN-47: processo do setor "DP e RH" exige também `peopleProcesses:view`/`:edit`, checado no service. Sem acesso → 404, para não revelar a existência.
3. **Novo endpoint**, que o legado usa (`members`) e o SPEC ainda não lista: `GET /api/processes/assignees` (`processes:view`), com usuários `active` da organização + proprietário (RN-48). **Adicione-o ao `SPEC.md` §8.6.**
4. Anexos (RN-46):
   - tipo por magic bytes, até 10 MB, até 30 por etapa;
   - chave `processes/<org>/<run>/<fileId>`;
   - grave no S3 e depois em `process_files`; se o insert falhar, apague o objeto;
   - concluir etapa exige anexo (RN-41) → 422 `UNPROCESSABLE`.
5. Auditoria: `process.created`, `process.step_updated` (before/after da etapa), `process.file_uploaded`, `process.file_deleted`.

### Testes obrigatórios
- Cada regra RN-40–48.
- PDF com extensão `.png` aceito como PDF; executável renomeado rejeitado.
- Acesso a processo de DP sem escopo → 404.
- Storage falso (porta `ObjectStorage` em memória).

### Teste opcional contra o R2 de homologação
- O SeaweedFS (ADR-014) cobre o dev, mas o comportamento S3 do R2 pode diferir.
- Crie `test/s3-staging/attachments.s3-staging.test.ts`: upload → download (conteúdo, `Content-Type` e tamanho iguais) → delete → `get` devolve `null`, usando `createS3Storage` real contra um bucket R2 **de homologação**.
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
