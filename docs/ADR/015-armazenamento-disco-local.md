# ADR-015 — Armazenar arquivos em disco local no servidor da empresa (S3 só na migração para a nuvem)

| Campo | Valor |
|---|---|
| **Status** | Aceito |
| **Data** | 2026-12-07 |
| **Decisores** | Proprietário Zartic (produto), arquiteto responsável |
| **Relacionados** | Substitui o [ADR-010](010-armazenamento-s3.md) e o [ADR-014](014-s3-local-seaweedfs.md) no que conflitar · [ADR-011](011-implantacao-servidor-empresa.md) · `SPEC.md` RNF-09, RF-52, RN-46, RF-90 |

## 1. Contexto
- O ADR-010 definiu o acesso a arquivos pela API S3: MinIO no desenvolvimento e Cloudflare R2 em produção. O ADR-014 trocou o MinIO pelo SeaweedFS no desenvolvimento.
- O ADR-011 implanta tudo num **servidor único da empresa**, com Docker Compose, uma réplica da API e backup diário do banco.
- Com o R2 em produção:
  - os anexos ficam fora do servidor da empresa (a própria consequência negativa registrada no ADR-010 §4);
  - a produção passa a depender de rede externa e de credenciais de terceiros para uma função interna;
  - o backup fica dividido entre o `pg_dump` local e o bucket remoto, sem um ponto de restauração comum.
- No desenvolvimento, o SeaweedFS (master + volume + filer, mais o `seaweedfs-init` e as credenciais S3) só existe para emular o S3.
- O volume esperado é pequeno: anexos de até 10 MB, até 30 por etapa (RN-46). Cabe no disco do servidor.
- Os módulos já falam só com a porta `ObjectStorage`. Trocar onde o arquivo mora não muda nenhum caso de uso.

## 2. Decisão
**Usamos o disco local, atrás da porta `ObjectStorage`, para guardar arquivos em produção (servidor da empresa) e em desenvolvimento. O driver S3 continua no código e passa a ser o caminho da migração para a nuvem.**

- **Porta inalterada.** `put`, `get`, `delete` e `ping` mantêm a assinatura. O resto do sistema continua sem saber onde o arquivo está.
- **Seleção do driver:** `STORAGE_DRIVER=local|s3`, com padrão `local`, validado no `config/env.ts` por uma união discriminada do Zod:
  - `STORAGE_LOCAL_ROOT` é obrigatória com `local`. Em produção precisa ser um caminho absoluto;
  - `S3_*` são obrigatórias só com `s3`.
- **Driver local** (`infra/storage/local-fs-storage.ts`):
  - **Raiz:** `STORAGE_LOCAL_ROOT`. Em dev, `./uploads` (no `.gitignore`). Em produção, `/data/uploads`, um volume nomeado do Docker (`uploads-data`) que pertence ao usuário `node` do container, com modo `0700`. A raiz é criada no boot se não existir; se não der, a API não sobe.
  - **Chave = caminho relativo à raiz**, idêntica à chave S3 (`processes/<org>/<run>/<fileId>`, ADR-010). Os dois drivers validam a chave com a mesma regra: segmentos só com `[A-Za-z0-9._-]`, separados por `/`, sem `..`, sem segmento `.`, sem caminho absoluto, até 1024 caracteres. O driver local confere ainda que o `path.resolve` fica dentro da raiz. Chave inválida é erro de programação: lança `InvalidObjectKeyError` (vira 500) e não toca no disco.
  - **Gravação atômica:** grava um arquivo temporário no mesmo diretório, com um nome fora do alfabeto das chaves (`.<nome>~<aleatório>.tmp`), faz `fsync` e `rename` para o nome final e depois `fsync` do diretório (fora do Windows). Em caso de falha, apaga o temporário. Quem lê nunca vê um arquivo pela metade.
  - **Permissões:** diretórios com modo `0700` e arquivos com `0600`.
  - **Leitura:** `get` devolve o stream e o tamanho. O driver não guarda `Content-Type` nem metadados: o tipo vem do banco (`process_files.mime`), e `contentType` volta `undefined`. Chave inexistente → `null`.
  - **Exclusão idempotente:** apagar uma chave inexistente não é erro.
  - **`ping`:** a raiz existe, é um diretório e aceita leitura e escrita. Se não, `/health/ready` responde 503 com `storage: error`. Isso cobre volume desmontado e disco remontado como somente leitura.
- **Driver S3** (`infra/storage/s3-storage.ts`): o comportamento não muda, e a validação de chave é a mesma. O SeaweedFS sai do setup padrão e fica no profile opcional `s3` do Compose, só para exercitar esse driver localmente.
- **Nunca servido diretamente.** O proxy e o servidor do front não montam nem expõem `/data/uploads`. O download continua só pela API, com checagem de escopo e de organização (ADR-010 §2).
- **Backup** (detalhado no B11):
  - O volume de uploads entra no mesmo ciclo diário do `pg_dump`, com a mesma retenção (14 dias), cópia fora do servidor e teste de restauração mensal dos dois juntos.
  - O `pg_dump` roda primeiro e a cópia dos arquivos logo depois. Como o arquivo é gravado antes da linha em `process_files`, todo registro do dump tem o arquivo na cópia. A exceção é uma exclusão feita entre os dois passos, rara, e o teste de restauração confere isso.
  - O versionamento do bucket (RNF-09) só se aplica com `STORAGE_DRIVER=s3`.
- **Migração para a nuvem.** O CLI `storage:migrate --from local --to s3 [--dry-run]` (`src/cli/storage-migrate.ts`) copia todas as chaves sem mudá-las e confere tamanho e SHA-256 de cada uma.
  - Ele relata as divergências. Nunca sobrescreve no destino um objeto diferente nem apaga a origem.
  - Rodar de novo pula o que já está idêntico.
  - Roteiro:
    1. `--dry-run`;
    2. cópia com a API no ar;
    3. janela curta sem uploads e nova execução;
    4. `STORAGE_DRIVER=s3` e reinício;
    5. o volume fica guardado como reserva até o próximo ciclo de backup.
- **Gatilhos para mudar para S3** (revisão desta decisão):
  - mais de uma réplica da API, porque o disco local não é compartilhado;
  - migração para a nuvem;
  - volume de arquivos acima da capacidade do servidor, quando o alerta de disco do B11 apontar crescimento que o servidor não comporta.

## 3. Alternativas consideradas
| Alternativa | Prós | Contras | Motivo da rejeição |
|---|---|---|---|
| **Disco local atrás da porta (escolhida)** | Nenhum serviço a mais; arquivos no servidor da empresa; backup junto com o banco; dev sobe só PostgreSQL e Redis | Sem escala horizontal; sem versionamento; capacidade e backup por nossa conta | — |
| R2 em produção (ADR-010) | Durabilidade gerenciada; versionamento | Arquivos fora do servidor; dependência de rede e de credenciais externas; backup dividido | Não combina com a implantação em servidor único (ADR-011) |
| SeaweedFS no servidor (ADR-014 §2) | API S3 local; versionamento | Mais um serviço com estado para operar, atualizar e incluir no backup | Complexidade sem ganho com uma réplica |
| `bytea` no PostgreSQL | Transacional; um backup só | Infla o banco e os dumps | Já rejeitado no ADR-010 |

## 4. Consequências
**Positivas**
- O ambiente de desenvolvimento sobe só `postgres` e `redis`. Não há bucket, credencial S3 nem init container para preparar.
- Os arquivos ficam no servidor da empresa, sem dependência externa nem custo de terceiros.
- Banco e arquivos têm um ponto de restauração comum.
- Nenhum módulo muda. A ida para S3 é configuração + `storage:migrate`.

**Negativas / custos aceitos**
- Não há versionamento. Um anexo apagado só volta pelo backup diário (retenção de 14 dias).
- A API fica presa a uma réplica enquanto o driver for `local`.
- A equipe passa a acompanhar o espaço em disco (alerta no B11).
- Os anexos legados da versão Sites estão no R2. A migração de dados (B10) precisa lê-los pelo driver S3 e gravá-los pelo driver local, remapeando as chaves para o formato novo.

**Riscos e mitigação**
| Risco | Probabilidade | Impacto | Mitigação |
|---|---|---|---|
| Disco cheio | Média | Alto | Alerta de disco (B11); limite de 10 MB por arquivo; gatilho de mudança para S3 |
| Perda do disco ou do servidor | Baixa | Alto | Backup diário fora do servidor e teste mensal de restauração (RNF-09) |
| *Path traversal* pela chave | Baixa | Alto | Chaves geradas pelo servidor (UUIDs); regex + checagem da raiz; testes com `../x`, `/etc/passwd`, `a/../../b` e chave vazia |
| Proxy servir a pasta por engano | Baixa | Alto | O volume só é montado no serviço `api`; regra explícita no B11 |
| Comportamento diferente entre os drivers | Média | Médio | A mesma suíte de contrato roda contra os dois (S3 quando as variáveis `S3_TEST_*` estão definidas) |
| Permissão errada no volume (*bind mount* em vez do volume nomeado) | Baixa | Médio | `/health/ready` → 503 `storage`; `DEVELOPER.md` documenta o `chown` para o UID do `node` |

## 5. Implementação e verificação
- Código:
  - `infra/storage/object-storage.ts`: porta, validação de chave e `ObjectStorageInventory` (listagem, só para manutenção);
  - `infra/storage/local-fs-storage.ts` e `infra/storage/s3-storage.ts`: os dois drivers;
  - `infra/storage/storage-factory.ts`: escolha do driver pelo ambiente;
  - `infra/storage/storage-migration.ts` e `cli/storage-migrate.ts`: cópia entre drivers.
- Infraestrutura:
  - `docker-compose.yml`: volume `uploads-data` em `/data/uploads` no serviço `api`; `seaweedfs` e `seaweedfs-init` no profile `s3`;
  - `apps/api/Dockerfile`: cria `/data/uploads` com dono `node` e modo `0700`.
- Testes:
  - suíte de contrato em `test/contracts/object-storage.contract.test.ts`: local numa pasta temporária; S3 quando `S3_TEST_*` está definida;
  - testes do driver local (modos, gravação atômica, raiz) e do `storage-migration`.
- `/health/ready` checa o driver ativo (`storage`).
- As menções a MinIO/R2 no ADR-001 e no ADR-011 (aceitos e imutáveis) passam a ser lidas conforme este ADR. O Compose de produção inclui o volume `uploads-data`, e o backup do ADR-011 inclui esse volume.
- Gatilhos de revisão: ver §2, "Gatilhos para mudar para S3".

## 6. Referências
- ADR-010, ADR-011 e ADR-014.
- Docker: volumes nomeados herdam dono e permissões do diretório da imagem no primeiro uso.
