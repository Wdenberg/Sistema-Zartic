# ADR-010 — Armazenar arquivos via API S3 (MinIO local, Cloudflare R2 em produção)

| Campo | Valor |
|---|---|
| **Status** | Aceito · **substituído pelo [ADR-015](015-armazenamento-disco-local.md) no local de armazenamento** (disco local em produção e em dev; S3/R2 só na migração para a nuvem). Continuam valendo a porta `ObjectStorage`, o formato da chave, o upload/download pela API e a detecção por *magic bytes*. Antes, parcialmente substituído pelo [ADR-014](014-s3-local-seaweedfs.md) (S3 local com SeaweedFS) |
| **Data** | 2026-12-02 |
| **Decisores** | Proprietário Zartic (produto), arquiteto responsável |
| **Relacionados** | `SPEC.md` RF-52, RN-46 · [ADR-011](011-implantacao-servidor-empresa.md) |

## 1. Contexto
Os anexos de processos estão no R2 via binding `env.BUCKET` do Workers, inacessível fora da plataforma. O R2 oferece API compatível com S3.

## 2. Decisão
**Acessamos arquivos pela porta `ObjectStorage`, implementada com `@aws-sdk/client-s3`: MinIO no ambiente local, Cloudflare R2 em produção (mantendo o bucket atual).**

- Só a configuração muda entre ambientes (`S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, credenciais, `S3_FORCE_PATH_STYLE`).
- Chave do objeto: `processes/<organizationId>/<runId>/<fileId>`, sem nome original nem dado pessoal.
- **Upload:** o tipo é detectado por *magic bytes* (PDF, PNG, JPEG, WebP), com limite de 10 MB; a API grava o objeto e depois o registro em `process_files` (uma limpeza periódica remove objetos órfãos).
- **Download:** sempre pela API (stream), com checagem de escopo e organização. Sem URLs públicas; URLs pré-assinadas curtas são uma otimização futura.
- Bucket privado, com versionamento ativado para recuperação de exclusões.

## 3. Alternativas consideradas
| Alternativa | Prós | Contras | Motivo da rejeição |
|---|---|---|---|
| **S3 API: MinIO/R2 (escolhida)** | Portável; reaproveita os dados no R2; sem custo de egress no R2 | Dependência externa em produção | — |
| Sistema de arquivos local | Simples | Backup e escala manuais; não portável para a nuvem | Reavaliar só se a empresa exigir os dados 100% locais |
| `bytea` no PostgreSQL | Transacional | Infla o banco e os backups | Inadequado para arquivos |

## 4. Consequências
**Positivas:** mesma implementação em todos os ambientes; migração para outra nuvem só por configuração.

**Negativas:** em produção os arquivos ficam fora do servidor da empresa (R2). Se a política exigir dados locais, trocar para MinIO no próprio servidor, sem mudar código.

## 5. Implementação e verificação
- `infra/storage/object-storage.ts`; `/health/ready` checa o bucket (`HeadBucket`).
- Testes: magic bytes rejeitam extensão falsa; acesso a arquivo de outra organização → 404.
