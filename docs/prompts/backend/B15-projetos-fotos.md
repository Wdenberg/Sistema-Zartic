# B15 — Fotos do projeto

**Pré-requisitos:** B14 e ADR de bibliotecas aprovado
**Leitura obrigatória do agente:** `docs/spec/catalogo-projetos.md` RF-140–142, RN-140–143, §5 (`project_photos`), §6.3; ADR-015

---

## Prompt

1. Migration de `project_photos`.
2. `POST /api/projects/{id}/photos` (multipart, 1 arquivo):
   - tipo por *magic bytes* (JPEG/PNG/WebP), até 10 MB;
   - limites de 200 fotos e 1 GB por projeto (RN-140), checados na mesma transação que reserva a vaga, para que dois envios simultâneos não ultrapassem o limite;
   - processamento (RN-141): rotação EXIF aplicada, **todos os metadados removidos (incluindo GPS)**, perfil de cor convertido para sRGB, miniatura WebP de até 400 px;
   - grava original e miniatura via `ObjectStorage` (driver local), depois o registro. Se o registro falhar, apaga os arquivos;
   - limite de pixels na decodificação, para recusar imagens gigantes que esgotariam a memória;
   - processamento com concorrência limitada no processo (ex.: 2 simultâneos), para 200 envios não travarem a API;
   - rate limit por usuário.
3. Rotas de marcar "incluir na proposta", reordenar (`PUT .../order` valida que a lista é exatamente o conjunto de fotos do projeto), remover (os dois arquivos) e baixar original e miniatura (`Cache-Control: private`).
4. Fotos editáveis também em projeto finalizado (RN-129). Integrar com o `DELETE` do projeto (B14): apagar o projeto remove todos os arquivos.
5. Auditoria `project.photo_uploaded` e `project.photo_deleted`, sem conteúdo.
6. **Testes:**
   - foto com GPS no EXIF → o arquivo gravado não tem nenhum metadado (verificar lendo o arquivo);
   - foto rotacionada pelo EXIF fica na orientação correta;
   - PNG renomeado para `.jpg` aceito como PNG; executável renomeado recusado;
   - 201ª foto → 422;
   - envios simultâneos não passam do limite;
   - isolamento entre organizações no download.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na especificação. Se alguma mudou requisito ou contrato, `docs/spec/catalogo-projetos.md` já deve estar atualizado no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Área sensível (`DEVELOPER.md` §7.3)? Se sim, a revisão independente da branch inteira é feita **antes** do PR.
Se algo neste prompt contradisser o `AGENTS.md`, o SPEC ou um ADR, **pare e pergunte** antes de implementar.
