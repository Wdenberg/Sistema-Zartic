# Revisão independente da correção: branch `feat/catalog-base` (B12)

**Commit revisado:** `35396ada03e06af07abf1b622d4565c13945c034` ("fix(access): read stored permissions written by another API version"), no contexto de `git diff origin/Developer...HEAD`.

**Motivo:** a correção do achado 1 do [relatório anterior](2026-12-25-feat-catalog-base.md) mexeu em autorização (`DEVELOPER.md` §7.3, item 4).

**Sessão:** nova, sem o histórico da conversa que escreveu o código.

## Resultado

- **Nenhum achado alto ou médio.** Nenhum caminho dá acesso a mais.
- Os três achados do relatório anterior e a nota 2 estão corrigidos, e a resposta do autor bate com o código.
- **Dois achados baixos:** parte da correção está sem teste, e o texto do rollback descreve só uma parte do erro.

## Achados

### 1. A normalização está sem teste em três dos cinco pontos de leitura (baixa)

**Onde:** `apps/api/src/modules/auth/auth.repository.ts:140` (`findUserById`) e `apps/api/src/modules/users/users.repository.ts:106` e `:149` (`findById` e `update`).

**Cenário:** tirei `withStoredPermissions` só desses três pontos, e a suíte inteira passou (1039 testes). O teste novo cobre o login e a lista. Se alguém remover a chamada num desses pontos, a renovação da sessão ou o `PATCH /api/admin/users/{id}` volta a dar 500 para matriz de outra versão, sem nenhum teste falhar. A renovação é um dos erros que o commit diz corrigir, e o `AGENTS.md` §5 pede teste para cada bug corrigido.

**Sugestão:** no teste de `migration-catalog.test.ts`, com o mesmo usuário, chamar também `POST /api/auth/refresh` e um `PATCH` só do nome.

### 2. O texto do rollback cita só o login (baixa)

**Onde:** `DEVELOPER.md:398`.

**Cenário:** na API da `Developer` com a 0012 aplicada, `GET /api/admin/users` também dá 500, inclusive para o proprietário, e a renovação da sessão falha para os demais (relatório anterior). Quem testar o rollback entrando como proprietário consegue entrar e pode concluir que o `UPDATE` não é necessário. A frase geral da linha 397 ("as migrations são compatíveis com a versão anterior") também não cita a exceção.

**Sugestão:** "o login e a renovação da sessão de quem não é proprietário, e a lista de usuários para todos, dão 500"; na linha 397, "salvo a exceção abaixo".

## Notas (sem ação obrigatória)

1. **Módulo desconhecido continua no banco.** Com `futuro: 'edit'` gravado, um `PATCH` com a matriz igual à exibida não grava nada, e a chave fica. Já um `PATCH` que muda outro módulo apaga a chave, e a auditoria não registra isso. Só importa num rollback a partir de uma versão futura com módulo novo, e nesta versão a chave não dá acesso. O passo de rollback daquela versão deve tratar o caso.
2. **Trava de categorias sem teste automático.** O PGlite tem uma conexão só e não reproduz a corrida. Conferi num PostgreSQL 16 (abaixo).
3. **Cursor:** um nome com 250 caracteres de controle gera 2.058 caracteres, acima do limite de 2.048. Não é um nome real. Com 250 ideogramas são 1.058.

## O que foi conferido

- **`storedPermissions`:** ausente ou `null` vira `none`, desconhecido some. Valor inesperado (`'admin'`, `true`, lista) não gera escopo; na resposta, continua dando 500, como antes. `home: 'edit'` só dá `home:view`.
- **Leituras de `users.permissions`:** só os repositórios de auth e users, além da importação do D1.
  - `insertInvited` não normaliza, mas devolve a matriz que o Zod acabou de validar.
  - A importação do D1 compara dados e não gera resposta nem escopo.
  - O principal em cache gravado pela versão anterior passa por `scopesFromMatrix`, que trata ausente como sem acesso.
- **Mudança e auditoria:** matriz igual à normalizada não grava, não muda `revision` nem `permission_version` e não audita. Conceder `catalog:view` a quem não tinha a chave audita `none` → `view` e incrementa `permission_version`.
- **Rollback:** o comando, copiado do `DEVELOPER.md`, rodou pelo `deploy/compose.sh` num PostgreSQL 16 próprio (`UPDATE 1`, saída 0) e tirou só as duas chaves. Na API da `Developer`, com as migrations 0011 e 0012:

  | | Login do membro | Login do proprietário | Lista de usuários |
  |---|---|---|---|
  | Antes do `UPDATE` | 500 | 200 | 500 |
  | Depois do `UPDATE` | 200 | 200 | 200 |

- **Trava de categorias:** 99 categorias e 10 criações simultâneas, no PostgreSQL 16. Com a trava, 1 criada e total 100, em 3 rodadas. Sem ela, o total chegou a 109.
- **Cursor:** o limite maior vale para todas as listas, e `decodeCursor` valida o conteúdo como antes. A maior chave de ordenação por nome tem 250 caracteres.
- **CNPJ:** `"..."` dá erro de validação; vazio e `null` continuam aceitos como sem CNPJ.
- **Contratos:** no `openapi.json` só mudou o `maxLength` do cursor (13 lugares). O `schema.d.ts` gerado de novo sai idêntico.
- **Testes novos:** com os cinco arquivos no estado do commit anterior, os quatro testes novos ou alterados falham pelo motivo esperado.

## Comandos rodados

Em cópias do código fora do repositório, já apagadas.

| Comando | Resultado |
|---|---|
| API: `tsc --noEmit` e `eslint .` | ok |
| API: `vitest run` | ok: 86 arquivos, 1039 passaram, 8 pulados |
| Testes novos sem a correção | 4 falhas, como esperado |
| `openapi-typescript` comparado com `schema.d.ts` | idêntico |

O contêiner e o volume usados foram criados para esta revisão e já removidos.

## Fora da revisão

- **E2E:** não rodado, porque outra execução estava em uso.
- **Front:** testes, lint e build não rodados. O commit não altera `apps/web`.
- **`deploy.sh` completo** e a troca real de versões num servidor.
- **Resto da branch:** usado só como contexto; vale o relatório anterior.

## Resposta do autor

- **Achado 1:** corrigido. O teste de `migration-catalog.test.ts` passou a cobrir também a renovação da sessão e o `PATCH` do nome.
- **Achado 2:** corrigido. O `DEVELOPER.md` §7.4 cita os três efeitos e a exceção à regra geral.
- **Notas:** sem mudança.

O commit que traz esta resposta só mexe em teste e documentação, então não precisa de nova revisão.
