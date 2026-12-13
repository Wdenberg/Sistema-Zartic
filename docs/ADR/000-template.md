# ADR-NNN — <Título curto no imperativo: "Usar X para Y">

| Campo | Valor |
|---|---|
| **Status** | Proposto · Aceito · Rejeitado · Substituído por ADR-NNN · Obsoleto |
| **Data** | AAAA-MM-DD |
| **Decisores** | Nomes/papéis de quem aprova |
| **Consultados** | Quem foi ouvido (opcional) |
| **Relacionados** | ADRs, seções do `SPEC.md`, issues/PRs |

> **Como usar este template**
> - Copie para `docs/ADR/NNN-titulo-em-kebab-case.md` com o próximo número livre (3 dígitos).
> - Um ADR registra **uma** decisão. Se houver duas, crie dois.
> - O texto de um ADR aceito **não é editado**. Correção de texto vai numa seção "Errata" no fim do arquivo, com um marcador "→ ver Errata En" em linha própria junto ao trecho corrigido (`docs/ADR/README.md`, "Como corrigir o texto de um ADR aceito"). Para mudar a decisão, crie um novo ADR e marque o antigo como "Substituído por ADR-NNN".
> - Escreva para quem chega daqui a 2 anos sem contexto: fatos, restrições e trade-offs, não opiniões.
> - Apague este bloco de instruções no ADR final.

## 1. Contexto

Qual problema ou força motivou a decisão? Inclua:
- situação atual e o que está ruim ou faltando;
- restrições (prazo, equipe, custo, infraestrutura, segurança, legislação);
- requisitos não funcionais relevantes (desempenho, disponibilidade, auditoria…).

## 2. Decisão

Declare a decisão em uma frase, no presente: **"Usamos X para Y."**

Em seguida, os detalhes necessários para executá-la sem ambiguidade (versões, configurações, limites, convenções).

## 3. Alternativas consideradas

| Alternativa | Prós | Contras | Motivo da rejeição |
|---|---|---|---|
| A (escolhida) | | | — |
| B | | | |
| C | | | |

## 4. Consequências

**Positivas**
- …

**Negativas / custos aceitos**
- …

**Riscos e mitigação**
| Risco | Probabilidade | Impacto | Mitigação |
|---|---|---|---|
| | Baixa/Média/Alta | Baixo/Médio/Alto | |

## 5. Implementação e verificação

- Passos ou PRs que materializam a decisão.
- Como saber que foi cumprida (teste, regra de lint, checagem no CI, métrica).
- Gatilhos de revisão: em que condição esta decisão deve ser reavaliada.

## 6. Referências

- Links para documentação, benchmarks e discussões.
