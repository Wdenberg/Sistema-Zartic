# Zartic 360° — gestão interna

Site privado do proprietário. O AuvoDesk permanece como canal do cliente; o Zartic consolida clientes, atendimentos e relatórios mensais.

## Funções

- Painel interno e base demonstrativa explicitamente fictícia.
- Base real persistente em D1, com dados separados pelo identificador de usuário injetado pela hospedagem.
- Cadastro manual e importação CSV com conferência e atualização por ID. `auvo_id` mantém o vínculo com o Auvo; CNPJ igual não mescla unidades.
- Conector Auvo somente de leitura para clientes, tickets e tarefas; a única chamada POST externa é a autenticação `/v2/login`.
- Configuração de API Key + API Token pelo formulário privado, com teste de autenticação e consulta de clientes antes de salvar.
- Credenciais criptografadas com AES-256-GCM, IV aleatório e associação ao usuário. A chave de proteção `INTEGRATION_VAULT_KEY` fica como segredo do runtime Sites, fora da base e do código. Nunca rotacioná-la sem recriptografar os registros existentes.
- JWT mantido apenas em memória no Worker, renovado com 2 minutos de antecedência. Em 401, renova e repete a consulta somente uma vez. Credenciais nunca entram em URLs ou respostas ao navegador.
- Relatório por cliente/competência com lista de visitas/tarefas, OS, data programada, descrição, tipo, responsável e situação na extração. Inclui programação futura do mês e identifica atividades sem data. Chamados, encerramentos, saldo anterior e SLA com denominador explícito permanecem separados. Impressão/PDF e CSV de conferência.
- Artigos 360 internos.

## Ativação

1. Acessar o Site privado com a conta proprietária.
2. Integrações → Configurar Auvo.
3. Copiar API Key e API Token de Menu → Integração da conta Auvo. Usar o API Token de integração, não o JWT temporário.
4. Testar e salvar a conexão no formulário privado.
5. Consultar clientes Auvo, conferir e importar.
6. Sincronizar atendimentos → escolher competência e recursos → iniciar. Chamados e visitas têm consultas e resultados independentes. Uma falha não bloqueia o outro recurso.

A ativação não depende de contato prévio com o suporte. Usar o suporte se a API recusar o acesso ou se houver campos indisponíveis.

## Limites atuais

A autenticação real, a importação de 205 clientes e a extração mensal de tarefas já foram confirmadas. A conta recebeu 481 tarefas na consulta de outubro e 722 na de setembro de 2026; ambas as consultas de tickets foram concluídas com zero registros. O relatório passou a detalhar as tarefas mesmo sem tickets. Uma amostra de 22 tarefas reais tem vínculo válido por ID com os clientes cadastrados. Os testes de interface e de regressão usam dados fictícios. Os campos de primeiro atendimento, classificação e encerramento do AuvoDesk precisam de validação com registros reais; não são inferidos de check-out ou `finished` de tarefa. Registros não conciliados ficam como `A conferir`, sem percentual de SLA inventado. Os relatórios reais permanecem como prévias de conferência.

A extração de operações é paginada, limitada a 40 páginas por recurso e competência nesta versão, idempotente por tipo/ID e sem escrita externa. O estado de cada consulta é persistido separadamente; falha ou consulta pendente não representa zero registros. O relatório e o CSV identificam a cobertura da competência. Uma tarefa não é um chamado. Dados de moradores, segredos e anotações internas não entram no relatório. Não há disparo de e-mail, convites a clientes, sincronização agendada ou integração OMIE ativa.

## Verificação

- `node tests/core.cjs`
- `node tests/reporting.cjs`
- `node tests/report-view.cjs`
- `node tests/auvo.mjs`
- `node tests/api.mjs`
- `node node_modules/typescript/bin/tsc --noEmit`
- Build pelo helper Sites.

Os testes exercitam SQL em SQLite e simulações HTTP; nenhum deles envia credenciais de teste à Auvo. Segredos não são retornados ao navegador. O preview local não simula autenticação ChatGPT no perfil managed-linux; writes autenticados são verificados pelo harness da API. As migrações SQL em `drizzle/` são schema-only e aplicadas pela hospedagem na publicação.


## Relatório técnico baseado nos modelos operacionais — revisão 5

O relatório combina a organização por sistema e por local/equipamento dos dois modelos Muro Alto com o roteiro de preenchimento técnico enviado. A seleção aceita mês ou intervalo de datas, inclusive mais de uma competência. A cobertura das consultas é verificada para cada mês abrangido.

- Identificação, endereço disponível, responsável técnico e período.
- Resumo por tipo de OS, status Auvo e condição técnica documentada, com pontos de atenção e necessidade de conferência.
- OS únicas separadas dos itens/equipamentos e das menções a sistemas. Classificação textual explicitamente sugerida; a análise humana pode corrigi-la e desdobrar uma OS em vários equipamentos/locais.
- Ficha por OS: problema, diagnóstico, intervenção, testes, resultado normalizado/parcial/pendente, horários reais, checklist preventivo, materiais e referências fotográficas antes/depois.
- Plano de ações com motivo, responsável, prazo e situação. Pendências anteriores com prazo até o fim do período são incluídas separadamente dos totais de OS.
- Tempo médio até primeiro atendimento e duração média de visita somente com horários conferidos. Percentual de SLA apresenta amostra explícita e exige prioridade contratual confirmada; não é calculado com a data de programação.
- Revisão de resumo, conclusão e escopo por cliente/período. Estes textos não são assinatura eletrônica ou laudo automatizado.
- Consulta individual de GET /tasks/{id} a partir de uma OS pertencente ao usuário/cliente. Perguntas reconhecidas e relato da origem apoiam a revisão. Sugestões não sobrescrevem campos preenchidos e exigem conferência antes de salvar; respostas ambíguas não são copiadas automaticamente. O retorno real da ficha/questionários ainda depende de validação na conta Auvo.
- `record_reviews` e `report_notes` mantêm as análises fora do payload de importação. Uma nova sincronização preserva as análises e o detalhe técnico já consultado. Não há escrita no Auvo.

As fotografias são referências HTTPS vinculadas pelo analista, sem upload ou cópia automática de imagens. Diagnóstico, resultados, materiais, tempos e fotografias ausentes são apresentados como não documentados. A classificação textual não comprova uma falha, causa raiz ou resolução. O CSV inclui fichas, inspeções, materiais, evidências e plano de ação; a impressão usa o relatório completo.

Teste adicional: `node tests/report360.cjs`.


## Administração de usuários e permissões — revisão 6

Menu Administração → Usuários e permissões. O proprietário cadastra nome/e-mail, escolhe um perfil inicial (Administrador, Gestor, Analista de relatórios ou Somente consulta), ajusta a matriz e suspende/reativa usuários. Editar implica visualizar; áreas sem marcação ficam bloqueadas. Visão geral e Artigos são somente de leitura nesta etapa. Atendimentos permite consultar a operação e atualizar a ficha de origem; o Auvo continua sem escrita externa.

Os registros são persistidos em `system_members`, com histórico transacional em `system_access_audit` e conflitos de edição por revisão. A conta proprietária preserva acesso completo, não é editável ou suspensível pelo menu; administradores delegados não podem alterar a própria conta. E-mails duplicados são bloqueados e permanecem fixos após o cadastro.

O login utiliza a identidade ChatGPT fornecida pela hospedagem. O primeiro acesso vincula o usuário pendente por e-mail à identidade estável do Site. Visitas seguintes usam a identidade vinculada; outra identidade com o mesmo e-mail não assume a conta. Não há senhas locais ou envio automático de convites. O compartilhamento privado do Site é uma autorização adicional e não é alterado pelo cadastro interno. A publicação permanece exclusiva do proprietário; é necessário autorizar cada pessoa também no compartilhamento antes de ela entrar.

A autorização é verificada no servidor em todas as operações. Membros usam a carteira da organização proprietária, preservando a conexão criptografada e os dados existentes. Visitantes sem cadastro não recebem um novo workspace ou privilégios de administrador. O proprietário anterior é reconhecido apenas quando sua identidade autenticada já possui dados persistidos, e então é registrado em `system_workspaces`; as migrações não fazem backfill ou seed de dados.

O retorno operacional é reduzido conforme as permissões: visão geral isolada recebe agregados sem clientes ou registros; relatórios autorizados incluem os dados necessários dos clientes/atendimentos; histórico de importações e configuração só aparecem para quem pode ver Integrações. Os artigos internos saíram dos arquivos públicos e são entregues por uma rota autorizada. Credenciais nunca são retornadas.

O modo de demonstração da Administração é explícito e usa apenas dados fictícios em memória, sem criar usuários reais. Administração real é independente do seletor de demonstração operacional. Testes de interface usam essa simulação; os testes de API/SQLite exercitam os cadastros persistentes, o vínculo de identidade, os bloqueios reais, a suspensão, a auditoria e o isolamento entre organizações.
