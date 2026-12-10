# ADR-014 — Usar SeaweedFS como S3 local no lugar do MinIO

| Campo | Valor |
|---|---|
| **Status** | Aceito · **parcialmente substituído pelo [ADR-015](015-armazenamento-disco-local.md)**: o padrão de dev e produção passa a ser o disco local; o SeaweedFS fica só no profile opcional `s3` do Compose, para exercitar o driver S3 |
| **Data** | 2026-12-05 |
| **Decisores** | Proprietário Zartic (produto), arquiteto responsável |
| **Relacionados** | Substitui parcialmente o [ADR-010](010-armazenamento-s3.md) (só a parte "MinIO local") · [ADR-011](011-implantacao-servidor-empresa.md) · `SPEC.md` RNF-09, RF-52, RN-46 |

## 1. Contexto
O ADR-010 definiu o acesso a arquivos pela API S3: MinIO no ambiente local e Cloudflare R2 em produção. A MinIO parou de publicar as imagens da edição community:
- `minio/minio` e `minio/mc` não existem mais no Docker Hub;
- `quay.io/minio/*` exige login.

O `docker compose up` do ambiente de desenvolvimento falhava no serviço `minio`, e não havia como fixar uma versão (pendência do B00/B01). A aplicação não depende do MinIO: ela fala S3 pela porta `ObjectStorage` (`@aws-sdk/client-s3`). Basta outro servidor S3 compatível para o ambiente local e para uma eventual instalação 100% local.

## 2. Decisão
**O armazenamento S3 local passa a ser o SeaweedFS (`chrislusf/seaweedfs`, versão fixada), num servidor único com o gateway S3. Produção continua no Cloudflare R2, sem mudança.**

- **Imagem oficial** `chrislusf/seaweedfs:4.56`, com versão fixada no `docker-compose.yml`. A atualização é deliberada, num PR próprio.
- **Servidor único:** `weed server -s3` (master + volume + filer no mesmo processo). Só a porta S3 (8333) é publicada, e só em desenvolvimento e em `127.0.0.1`. Master (9333), volume (8080) e filer (8888) ficam na rede interna do Compose.
- **Autenticação:** uma identidade S3 (`-s3.config`) com as credenciais `S3_ACCESS_KEY_ID`/`S3_SECRET_ACCESS_KEY` do `.env` da raiz, gerada pelo próprio Compose (`configs.content`), sem arquivo de segredo versionado. Não há identidade anônima, então requisição sem assinatura → 403.
- **Bucket:** o serviço de execução única `seaweedfs-init` (`amazon/aws-cli:2.43.2`, versão fixada) cria o bucket se ele não existir e ativa o versionamento (RNF-09). É idempotente.
- **Aplicação:** nenhuma mudança de código. `S3_ENDPOINT=http://localhost:8333` (ou `http://seaweedfs:8333` dentro do Compose) e `S3_FORCE_PATH_STYLE=true`.
- **Prontidão:** `/health/ready` continua checando o bucket com `HeadBucket` (bucket inexistente → 503 `storage`). O healthcheck do container usa `GET /healthz` do gateway.
- **Produção:** inalterada. Cloudflare R2, sem os serviços `seaweedfs`/`seaweedfs-init`. Se a política da empresa exigir os arquivos no próprio servidor, o caminho é este mesmo SeaweedFS, sem mudar código (antes era "MinIO no próprio servidor", no ADR-010 §4).

## 3. Alternativas consideradas
| Alternativa | Prós | Contras | Motivo da rejeição |
|---|---|---|---|
| **SeaweedFS (escolhida)** | Imagem oficial ativa e versionada no Docker Hub; Apache-2.0; S3 com assinatura e versionamento; servidor único simples | Projeto menor que o MinIO; flags próprias (`weed server -s3`) | — |
| MinIO de outro registro ou build próprio da fonte | Nenhuma mudança de serviço | Sem imagem oficial mantida; build e atualização de segurança por nossa conta; licença AGPL | Custo de manutenção |
| Garage | Leve, focado em S3 | Exige configurar layout e chaves por CLI antes do uso; mais passos no init | Setup local mais trabalhoso |
| LocalStack (S3) | Popular em testes | Voltado a emulação; persistência e versionamento limitados na edição gratuita | Não serve como armazenamento local real |
| Usar o R2 também em dev | Sem serviço local | Exige rede e credenciais reais em dev; mistura ambientes | Viola o isolamento de dev |

## 4. Consequências
**Positivas:**
- O `docker compose up` volta a funcionar.
- As versões ficam fixadas, e a instalação 100% local continua possível.
- Nenhum código mudou: os testes de integração seguem com o `fakeStorage`.

**Negativas:**
- A equipe passa a conhecer a operação básica do SeaweedFS (volume `seaweedfs-data`, `weed shell` para diagnóstico).
- O nome das variáveis do Compose mudou: `MINIO_ROOT_USER`/`MINIO_ROOT_PASSWORD` → `S3_ACCESS_KEY_ID`/`S3_SECRET_ACCESS_KEY`.

| Risco | Prob. | Impacto | Mitigação |
|---|---|---|---|
| Diferença de comportamento S3 entre SeaweedFS (dev) e R2 (produção) | Média | Médio | A API usa só `PutObject`, `GetObject`, `DeleteObject` e `HeadBucket`; testar o B07 também contra o R2 de homologação |
| Atualização da imagem quebrar flags | Baixa | Baixo | Versão fixada; atualizar em PR próprio, conferindo `docker compose up` e `/health/ready` |
| Volume `minio-data` antigo esquecido em alguma máquina | Baixa | Baixo | O serviço nunca subiu (imagem indisponível), então o volume, se existir, está vazio: `docker volume rm zartic360_minio-data` |

## 5. Implementação e verificação
- `docker-compose.yml` (`seaweedfs`, `seaweedfs-init`, `configs.seaweedfs-s3`), `docker-compose.override.yml` (porta `${S3_PORT:-8333}`), `.env.example` da raiz e `apps/api/.env.example`.
- Verificado em 2026-12-05:
  - o container fica `healthy`;
  - o init cria o bucket com versionamento `Enabled` e roda de novo sem erro;
  - acesso anônimo e chave errada → 403;
  - API real: `/health/ready` → 200 (`storage: ok`), e com bucket inexistente → 503 (`storage: error`);
  - `put`/`get`/`delete` pela porta `ObjectStorage` com o SDK padrão.
- As menções a MinIO no ADR-001 e no ADR-011 (aceitos e imutáveis) passam a ser lidas como "S3 local (SeaweedFS, ADR-014)".
