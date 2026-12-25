# F12 — Envio e organização das fotos

**Pré-requisitos:** B15 e F11
**Leitura obrigatória do agente:** `docs/spec/catalogo-projetos.md` RF-140–142, RN-140–143, §7

---

## Prompt

Tela `/projetos/:id/fotos` em `apps/web/src/modules/projects/photos/`:
- seleção múltipla e arrastar-e-soltar;
- validação no front antes de enviar: tipo (JPEG/PNG/WebP; HEIC com mensagem orientando a converter), 10 MB, vagas restantes;
- **fila de envio**: 3 simultâneos, progresso por foto, nova tentativa automática em falha de rede (até 3 vezes, com espera crescente), cancelamento; a tela continua usável durante os envios; aviso ao sair com envios pendentes;
- grade de **miniaturas** com carregamento sob demanda (lazy), reordenação (arrastar e por teclado), remover com confirmação e marcar "incluir na proposta";
- contador "N de 200", espaço usado e quantas fotos marcadas sairão no PDF (limite da premissa P1);
- fotos editáveis também em projeto finalizado.
- Testes: Vitest da fila (concorrência, nova tentativa, cancelamento) e Playwright enviando 10 fotos, reordenando e marcando 3.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na especificação. Se alguma mudou requisito ou contrato, `docs/spec/catalogo-projetos.md` já deve estar atualizado no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Área sensível (`DEVELOPER.md` §7.3)? Se sim, a revisão independente da branch inteira é feita **antes** do PR.
Se algo neste prompt contradisser o `AGENTS.md`, o SPEC ou um ADR, **pare e pergunte** antes de implementar.
