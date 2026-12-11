-- Papel de aplicação do Zartic 360° (B11, SPEC §6 e RNF-09).
--
-- A API e os CLIs de rotina conectam com `zartic_app`. As migrations rodam com o dono das tabelas (POSTGRES_USER).
-- Assim a API lê e grava os dados de negócio, mas não altera nem apaga a auditoria (`audit_log` é append-only),
-- não mexe no histórico de migrations e não cria nem altera tabelas.
--
-- Rode como o dono das tabelas, DEPOIS das migrations: `deploy/db/provision-app-role.sh` (idempotente).
-- Os privilégios padrão abaixo valem para as tabelas que esse mesmo papel criar nas próximas migrations; o REVOKE da
-- auditoria precisa vir depois da criação dela, por isso o script roda a cada implantação, logo após o `migrate`.
-- A senha não fica aqui: o script a define a partir de POSTGRES_APP_PASSWORD.

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'zartic_app') THEN
    CREATE ROLE zartic_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
  EXECUTE format('GRANT CONNECT, TEMPORARY ON DATABASE %I TO zartic_app', current_database());
END
$$;

-- Dados de negócio: leitura e escrita. Sem CREATE no schema, sem TRUNCATE, REFERENCES ou TRIGGER.
REVOKE CREATE ON SCHEMA public FROM zartic_app;
GRANT USAGE ON SCHEMA public TO zartic_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO zartic_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO zartic_app;

-- Tabelas e sequências que as próximas migrations criarem (com o mesmo papel que roda este script).
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO zartic_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO zartic_app;

-- Auditoria append-only: a API só insere e lê.
REVOKE UPDATE, DELETE, TRUNCATE ON audit_log FROM zartic_app;

-- Histórico de migrations: só o dono mexe.
REVOKE ALL ON __drizzle_migrations FROM zartic_app;
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_class WHERE relname = '__drizzle_migrations_id_seq' AND relkind = 'S') THEN
    REVOKE ALL ON SEQUENCE __drizzle_migrations_id_seq FROM zartic_app;
  END IF;
END
$$;
