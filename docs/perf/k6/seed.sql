-- Massa FICTÍCIA para o teste de carga (B11, RNF-07). Nunca rode em produção: só num banco de ensaio.
--
--   psql -v org=<uuid da organização> -v hash='<argon2id da senha de carga>' -f seed.sql
--
-- Volume, pensado acima do esperado para a empresa:
--   1.500 clientes; 36 meses de atendimentos, cerca de 2.500 por mês (90 mil); um cliente antigo com 60 meses de
--   histórico, 60 atendimentos por mês e ficha técnica completa (3.600); 100 mil registros de auditoria;
--   200 usuários ativos com a mesma senha de carga (o hash entra por parâmetro, a senha nunca fica no arquivo).
-- E-mails em *.invalid e nomes genéricos (AGENTS.md §2.4).
\set ON_ERROR_STOP on
select setseed(0.42);
begin;

insert into customers (organization_id, source, source_id, name, city, contact, email, phone)
select :'org', 'auvo', 'perf-c-' || g, 'Cliente Fictício ' || lpad(g::text, 4, '0'), 'Cidade ' || (g % 40),
       'Contato ' || g, 'contato' || g || '@cliente.invalid', '(00) 0000-0000'
from generate_series(1, 1500) g;

insert into customers (organization_id, source, source_id, name, city)
values (:'org', 'auvo', 'perf-antigo', 'Cliente Fictício Antigo', 'Cidade Antiga');

-- Atendimentos gerais: 36 meses até dez/2026, 1.800 tarefas e 700 chamados por mês.
insert into operations (organization_id, customer_id, kind, source, source_id, source_period, status, scheduled_at, closed_at, payload)
select :'org', c.id, k.kind, 'auvo', 'perf-' || k.kind || '-' || m || '-' || n, to_char(t.at, 'YYYY-MM'),
       'Finalizada', t.at, t.at + interval '2 hours',
       jsonb_build_object(
         'customerSourceId', c.source_id, 'title', 'Atendimento fictício ' || n, 'owner', 'Técnico ' || (n % 12),
         'system', (array['CFTV','Alarme','Controle de acesso','Incêndio'])[1 + n % 4], 'finished', true,
         'needsMapping', false, 'openedAt', to_char(t.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
         'firstAt', to_char((t.at + interval '30 minutes') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
         'slaDue', to_char((t.at + interval '1 day') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
         'priority', 'Média', 'linkedTaskIds', '[]'::jsonb)
from generate_series(0, 35) m
cross join lateral (values ('task', 1800), ('ticket', 700)) k(kind, total)
cross join lateral generate_series(1, k.total) n
cross join lateral (select (timestamptz '2024-01-01 00:00:00+00' + (m || ' months')::interval
                            + (random() * 27 || ' days')::interval + (random() * 12 + 8 || ' hours')::interval) as at) t
join customers c on c.organization_id = :'org' and c.source_id = 'perf-c-' || (1 + (n * 7919 + m * 104729) % 1500);

-- Cliente antigo: 60 meses até dez/2026, 45 tarefas com ficha técnica e 15 chamados por mês.
insert into operations (organization_id, customer_id, kind, source, source_id, source_period, status, scheduled_at, closed_at, payload, technical_detail)
select :'org', c.id, k.kind, 'auvo', 'perf-antigo-' || k.kind || '-' || m || '-' || n, to_char(t.at, 'YYYY-MM'),
       'Finalizada', t.at, t.at + interval '3 hours',
       jsonb_build_object(
         'customerSourceId', c.source_id, 'title', 'Visita fictícia ' || n, 'owner', 'Técnico ' || (n % 6),
         'system', (array['CFTV','Alarme','Controle de acesso','Incêndio'])[1 + n % 4], 'finished', true,
         'needsMapping', false, 'openedAt', to_char(t.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
         'firstAt', to_char((t.at + interval '40 minutes') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
         'slaDue', to_char((t.at + interval '1 day') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
         'priority', (array['Baixa','Média','Alta'])[1 + n % 3], 'linkedTaskIds', '[]'::jsonb),
       case when k.kind = 'task' then jsonb_build_object(
         'collectedAt', to_char((t.at + interval '4 hours') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
         'report', repeat('Relato técnico fictício do atendimento, com a descrição do serviço executado. ', 8),
         'answers', (select jsonb_agg(jsonb_build_object('question', 'Pergunta fictícia ' || q, 'answer', 'Resposta fictícia ' || q))
                     from generate_series(1, 8) q),
         'times', jsonb_build_array(
           jsonb_build_object('label', 'Check-in', 'value', to_char(t.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
           jsonb_build_object('label', 'Check-out', 'value', to_char((t.at + interval '3 hours') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))))
       end
from generate_series(0, 59) m
cross join lateral (values ('task', 45), ('ticket', 15)) k(kind, total)
cross join lateral generate_series(1, k.total) n
cross join lateral (select (timestamptz '2022-01-01 00:00:00+00' + (m || ' months')::interval
                            + (random() * 27 || ' days')::interval + (random() * 10 + 8 || ' hours')::interval) as at) t
join customers c on c.organization_id = :'org' and c.source_id = 'perf-antigo';

insert into sync_state (organization_id, resource, period, status, count, started_at, finished_at)
select :'org', r, to_char(timestamptz '2022-01-01 00:00:00+00' + (m || ' months')::interval, 'YYYY-MM'), 'succeeded', 100, now(), now()
from generate_series(0, 59) m cross join unnest(array['tasks', 'tickets']) r
on conflict do nothing;

insert into users (organization_id, name, email, password_hash, role, status, permissions)
select :'org', 'Usuário Carga ' || lpad(g::text, 3, '0'), 'carga-' || lpad(g::text, 3, '0') || '@perf.invalid', :'hash',
       'member', 'active', (select permissions from users where organization_id = :'org' and role = 'owner' limit 1)
from generate_series(1, 200) g;

insert into audit_log (organization_id, actor_type, actor_id, actor_name, action, entity_type, entity_id, after, request_id, ip, created_at)
select :'org', 'user', (select id from users where organization_id = :'org' and role = 'owner' limit 1), 'Pessoa Ensaio',
       (array['customer.updated','operation.reviewed','process.step_updated','auth.login_succeeded'])[1 + g % 4],
       (array['customer','operation','process','user'])[1 + g % 4], 'perf-' || g,
       jsonb_build_object('campo', 'valor fictício ' || g), 'perf-req-' || g, '10.0.0.1',
       timestamptz '2026-01-01 00:00:00+00' + (g * 5 || ' minutes')::interval
from generate_series(1, 100000) g;

commit;
analyze;
select (select count(*) from customers) customers, (select count(*) from operations) operations,
       (select count(*) from audit_log) audit_log, (select count(*) from users) users,
       pg_size_pretty(pg_database_size(current_database())) db_size;
