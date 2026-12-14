<!-- Modelo do DEVELOPER.md §7.3. Título no padrão Conventional Commits. Os dois arquivos mudam juntos. -->

## O que muda
<resumo e motivação; link para RF/RN em docs/spec/ ou no SPEC.md>

## Como testar
<passos ou testes automatizados que cobrem>

## Impacto
- [ ] Migration de banco (descrever e se é reversível)
- [ ] Contrato de API alterado (front ajustado no mesmo PR?)
- [ ] Nova variável de ambiente (.env.example atualizado)
- [ ] Nova dependência (justificativa)

## Checklist (AGENTS.md §6)
<!-- Item que não se aplica: troque "- [ ]" por "- N/A: <motivo>", sem marcar a caixa. -->
- [ ] typecheck · lint · test verdes
- [ ] config.access com menor escopo suficiente; consultas filtram organization_id
- [ ] Auditoria das ações sensíveis; nenhum segredo em log/resposta
- [ ] Especificação (docs/spec/ ou SPEC.md) e ADR atualizados quando aplicável; fragmento em docs/changelog/unreleased/

## Revisão independente
Área sensível (DEVELOPER.md §7.3 item 4: autenticação, autorização, criptografia, sessão e cookies do front, migrations destrutivas, dados de produção)? sim / não
Se sim, obrigatório antes do merge:
- [ ] Relatório em `docs/reviews/<AAAA-MM-DD>-<branch>.md`, com link aqui e o commit revisado
- [ ] Revisão da branch inteira (`origin/Developer...HEAD`; no hotfix, `origin/main...HEAD`), feita por uma sessão nova
- [ ] Achados altos e médios corrigidos antes de abrir o PR; cada um dos outros corrigido ou justificado
- [ ] Commits feitos depois do revisado listados, com o motivo de não precisarem de nova revisão
