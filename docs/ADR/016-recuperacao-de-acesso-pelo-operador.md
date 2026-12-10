# ADR-016 — Recuperar o acesso por link reemitido pelo operador do servidor (CLI `user:reinvite`)

| Campo | Valor |
|---|---|
| **Status** | Aceito |
| **Data** | 2026-12-10 |
| **Decisores** | Mantenedor do repositório (decisão tomada na auditoria do ADR-003) |
| **Relacionados** | [ADR-003](003-autenticacao-email-senha-convite.md) (substitui parcialmente: recuperação de acesso) · [ADR-004](004-sessao-jwt-refresh-cookies.md) · `SPEC.md` §1.3, RF-06, RF-07, RF-15, RN-02, §6, §8.4 |

## 1. Contexto

O ADR-003 aceitou ficar sem "esqueci minha senha" na v1 porque "o administrador reemite o convite". O SPEC, porém, só permite reemitir o convite de usuários `invited` (RF-07, `POST /api/admin/users/{id}/invitations`). A auditoria do ADR-003 encontrou dois casos sem saída:

- **Membro ativo que esqueceu a senha.** O administrador não consegue reemitir o convite (o status é `active`). Como o e-mail é único e imutável (RN-01), também não dá para criar outro usuário com o mesmo e-mail.
- **Proprietário.** O menu não alcança o proprietário (RN-03). Se o convite inicial de 72 h vence antes do aceite, ou se o proprietário esquece a senha, nada no sistema resolve, e `owner:create` falha por e-mail duplicado.

Restrições: não há SMTP confiável na v1 (por isso o link mágico foi rejeitado no ADR-003), e o sistema roda na rede da empresa com acesso ao servidor restrito à equipe de operação.

## 2. Decisão

**O operador do servidor reemite o link de acesso de qualquer usuário `invited` ou `active` pelo CLI `user:reinvite`. Para um usuário `active`, o link redefine a senha e encerra todas as sessões.**

- **Comando:** `pnpm --filter @zartic360/api user:reinvite -- --email <e-mail>`. Ele imprime o link `${PUBLIC_APP_URL}/convite#token=…`, com o mesmo formato, a mesma validade (`INVITE_TTL_SECONDS`, padrão 72 h) e o mesmo token de 256 bits guardado só como SHA-256 do convite. Nenhuma senha passa pela linha de comando.
- **Alcance:** qualquer organização, inclusive o proprietário, porque o e-mail é único no sistema. Os links pendentes do usuário são revogados. Usuário `suspended` → erro (`422`): reativar é decisão do administrador (RF-11), não do link.
- **Aceite:** o mesmo `POST /api/auth/invitations/accept`, com a mesma política de senha (RNF-02).
  - `invited` → `active`, como antes.
  - `active` → senha trocada, falhas e bloqueio zerados, `permission_version` incrementada, todas as famílias de refresh revogadas (`password_changed`) e sessão nova aberta, tudo na mesma transação. As marcas `session-revoked` vão para o cache depois do commit.
  - A senha antiga vale até o link ser usado: emitir o link não tira o acesso de ninguém.
- **Suspensão:** suspender um usuário revoga os links pendentes dele, para que uma reativação posterior não ressuscite um link de redefinição.
- **Auditoria:** a emissão grava `user.invitation_resent` com ator `system` (`cli:user:reinvite`), a organização do usuário e `after.status`. A redefinição grava `user.password_reset` com `after.revokedSessions`. Nenhum token entra na trilha.
- **Sem mudança na API HTTP:** o administrador continua reemitindo só convites de `invited` (RF-07).

## 3. Alternativas consideradas

| Alternativa | Prós | Contras | Motivo da rejeição |
|---|---|---|---|
| **CLI do operador para qualquer usuário (escolhida)** | Cobre o proprietário e o membro ativo; sem nova superfície HTTP; exige acesso ao servidor | Depende da equipe de operação; o link segue por canal manual | — |
| Rota HTTP de redefinição para o administrador + CLI só para o proprietário | O administrador resolve sem a operação | Um administrador (ou uma sessão dele roubada) passa a poder trocar a senha de outra pessoa e agir em nome dela | Superfície maior para um caso raro no volume interno |
| Só documentar a limitação | Nenhum código | Proprietário pode ficar sem acesso sem caminho suportado; correção manual no banco | Risco operacional alto |
| "Esqueci minha senha" por e-mail | Autoatendimento | Exige SMTP confiável e anti-enumeração no envio | Fora do escopo da v1 (SPEC §1.3) |

## 4. Consequências

**Positivas**
- Todo usuário tem um caminho suportado e auditado para recuperar o acesso.
- A redefinição encerra sessões possivelmente comprometidas e invalida access tokens pelo `permission_version`, mesmo se o Redis perder as marcas de revogação.

**Negativas / custos aceitos**
- Recuperar o acesso depende de quem opera o servidor.
- O front mostra a mesma tela de `/convite` para primeiro acesso e redefinição. O texto da tela precisa servir para os dois casos (F03).

**Riscos e mitigação**
| Risco | Probabilidade | Impacto | Mitigação |
|---|---|---|---|
| Link de redefinição vazado | Baixa | Alto | 72 h, uso único, revogado ao emitir outro ou ao suspender; auditado na emissão e no uso |
| Operador emite link para a pessoa errada | Baixa | Médio | O CLI mostra o id, o papel e o status antes do link; a senha atual segue valendo até o uso |

## 5. Implementação e verificação

- `src/cli/reinvite-user.ts` → `BootstrapService.reissueAccess` (repositório `bootstrap`); aceite em `AuthService.acceptInvitation`; revogação na suspensão em `UsersService.update`.
- Testes: `bootstrap.service.test.ts` (emissão, revogação dos anteriores, `422` suspenso, `404`), `auth.service.test.ts` (redefinição revoga sessões, zera bloqueio, política de senha, suspenso recusado) e `test/integration/access-reissue.test.ts` (proprietário com convite vencido, proprietário ativo, suspensão mata o link).
- **Reavaliar** ao expor o sistema fora da rede da empresa, ao adotar SSO ou quando houver SMTP confiável (autoatendimento com 2FA).
