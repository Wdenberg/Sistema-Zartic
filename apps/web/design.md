# ZARTIC 360° | Sistema visual da gestão interna

## Marca

A interface serve à operação de segurança eletrônica: leitura rápida de prazos, clientes e prioridades. Preservar a identidade azul-marinho e amarela da v13, o Z estilizado e a assinatura ZARTIC 360°. A referência implementada está em public/favicon.svg e public/styles.css. Os tokens de contraste, tema escuro e medidas abaixo são especificações de evolução.

| Aplicação | Especificação |
|---|---|
| Símbolo compacto | Usar o favicon existente. SVG viewBox 0 0 64 64, quadrado marinho #11284B com raio 16, traço amarelo #FFD34F de largura 7. Caminho M18 18h30L22 46h26 |
| Assinatura horizontal em fundo claro | Símbolo preservado e wordmark marinho. Manrope 800; manter o 360° legível. Usar arquivo oficial da marca quando disponível |
| Assinatura em fundo escuro | Símbolo com Z amarelo, wordmark branco. Na barra lateral, preservar posição e proporções do conjunto |
| Respiro e mínimos propostos | Reservar metade da altura do símbolo em cada lado. Símbolo isolado a partir de 20 px na UI, favicon a 16 px. Assinatura a partir de 120 px de largura. Omitir slogan quando ilegível |
| Usos proibidos | Esticar, inclinar o conjunto, aplicar sombras, recolorir por status, usar amarelo como texto sobre branco ou colocar o wordmark sobre fotografia sem fundo uniforme |

## Tokens de cor

Primária para navegação e ação principal, secundária para hierarquia auxiliar, acento para seleção. Usar os tons semânticos como texto ou ícone sobre surface. Em botões amarelos usar tinta fixa marinho.

```css
:root {
  --color-primary: #11284B;
  --color-secondary: #1D3C65;
  --color-accent: #FFD34F;
  --color-canvas: #F5F7FA;
  --color-surface: #FFFFFF;
  --color-text: #182B47;
  --color-muted: #4E6076;
  --color-border: #6C7C90;
  --color-focus: #1D5D9B;
  --color-success: #14644C;
  --color-warning: #795100;
  --color-error: #A52E3B;
  --color-info: #235989;
  --color-on-accent: #11284B;
}
[data-theme="dark"] {
  --color-primary: #C1D8FB;
  --color-secondary: #A9BCD6;
  --color-accent: #FFD34F;
  --color-canvas: #101B2B;
  --color-surface: #192B43;
  --color-text: #F5F7FA;
  --color-muted: #BAC8D9;
  --color-border: #8FA1B8;
  --color-focus: #FFD34F;
  --color-success: #80DAB2;
  --color-warning: #FFD477;
  --color-error: #FFA4AA;
  --color-info: #9CCCFB;
  --color-on-accent: #11284B;
}
```

### Contraste nos pares definidos

| Primeiro plano sobre surface | Claro | Escuro |
|---|---:|---:|
| text | 14.23:1 | 13.33:1 |
| muted | 6.44:1 | 8.41:1 |
| primary | 14.70:1 | 9.87:1 |
| secondary | 11.13:1 | 7.39:1 |
| success | 7.10:1 | 8.58:1 |
| warning | 7.02:1 | 10.17:1 |
| error | 6.88:1 | 7.59:1 |
| info | 7.34:1 | 8.48:1 |
| focus | 6.79:1 | 10.00:1 |
| border | 4.27:1 | 5.42:1 |

Tinta #11284B sobre o acento #FFD34F: 10.28:1. Valores calculados com luminância relativa sRGB.

Para texto normal, exigir 4,5:1 (AA) ou 7:1 (AAA). Para texto grande, 3:1 (AA) ou 4,5:1 (AAA). Texto grande começa em 24 CSS px regular ou aproximadamente 18,67 CSS px em negrito. Contornos necessários para identificar controles e indicadores de estado precisam de 3:1 contra o entorno. Validar o par efetivamente renderizado, inclusive hover, foco e fundos alternados. Um par aprovado não certifica toda a interface.

[WCAG 2.2 · Contraste mínimo](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) · [Contraste aprimorado](https://www.w3.org/WAI/WCAG22/Understanding/contrast-enhanced.html) · [Contraste não textual](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)

## Tipografia

Preservar Manrope para títulos e marca, DM Sans para corpo e controles, com system-ui de fallback. Para números técnicos, logs e IDs usar ui-monospace, SFMono-Regular, Consolas, monospace. Base de 16 px. Valores em px abaixo são referências; usar rem para tamanho e permitir zoom.

| Estilo | Família | Tamanho | Entrelinha | Peso | Espaçamento |
|---|---|---:|---:|---:|---:|
| h1 · página | Manrope | 30 | 38 | 800 | -0,035em |
| h2 · seção | Manrope | 24 | 32 | 750 | -0,025em |
| h3 · cartão | Manrope | 20 | 28 | 700 | -0,02em |
| h4 | Manrope | 18 | 26 | 700 | -0,01em |
| h5 | Manrope | 16 | 24 | 700 | 0 |
| h6 | Manrope | 14 | 20 | 700 | 0,01em |
| Corpo | DM Sans | 16 | 24 | 400 | 0 |
| Tabela / controle | DM Sans | 14 | 22 | 500 | 0 |
| Label / botão | DM Sans | 14 | 20 | 700 | 0,01em |
| Caption | DM Sans | 12 | 18 | 500 | 0,01em |
| Code | Monoespaçada | 13 | 20 | 400 | 0 |

## Composição e componentes

Usar incrementos de 4 px para espaçamento, 16–24 px entre grupos e 8 px entre label e campo. Ordem de foco acompanha ordem visual. No celular, abrir navegação por botão identificado, devolver o foco ao fechar e manter ações essenciais visíveis. Tabelas largas podem rolar dentro de um contêiner rotulado; preservar cabeçalhos, unidade, competência e estado da OS.

| Componente | Aparência e interação | Comportamento e acessibilidade |
|---|---|---|
| Botão | Primário com fundo marinho e texto branco em tema claro, fundo primário claro e tinta marinho no escuro. Secundário com borda. Acento amarelo indica seleção da navegação | Exibir rótulo com verbo, foco de 3 px e offset. Enquanto salva, manter largura e texto “Salvando…”, impedir nova submissão. Exclusão usa diálogo com o nome do item |
| Input com Zod | Label persistente; ajuda abaixo. Erro associa borda e mensagem específica, como “Informe o mês de competência” | Validar ao sair e ao enviar. Ligar aria-invalid e aria-describedby, preservar valor, focar o primeiro campo inválido e apresentar também erros de servidor |
| Badge de perfil ou status | Rótulos como “Somente consulta”, “Suspenso” e “Prazo vencido”. Usar palavra e ícone além da cor | Badge descreve acesso. Botão separado altera permissão. Deixar explícito quando um dado de SLA está “A conferir” |
| TanStack Query | Carga inicial com esqueleto estável e aria-busy, lista vazia com motivo, erro com ação “Tentar novamente” | Durante refetch manter última leitura e indicar atualização. Em falha parcial distinguir chamados e visitas. Mensagem de conclusão em região de status discreta |
| Relatórios e tabelas | Identificar cliente, período, unidade e amostra; alinhar números por coluna | Em PDF e impressão manter rótulos sem depender de cor, repetir cabeçalho da tabela e preservar o vínculo de itens com sua OS |

## Aceite visual
Conferir navegação por teclado, leitor de tela, zoom de 200%, tela estreita, tema claro/escuro e impressão. Cobrir um formulário inválido, uma consulta sem dados, uma falha parcial, sessão expirada e usuário sem permissão. Usar somente dados fictícios nas capturas de referência.
