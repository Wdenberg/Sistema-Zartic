-- Módulos novos `catalog` e `projects` na matriz de permissões (docs/spec/catalogo-projetos.md §2): `none` para todos os
-- usuários existentes, então ninguém ganha acesso com a migration. O proprietário tem todos os escopos pelo papel
-- (RN-03), não pela matriz gravada. Chave que já existir é mantida. Os escopos de ninguém mudam, por isso
-- `permission_version` e `revision` ficam como estão e as sessões continuam valendo.
-- A versão anterior da API recusa as chaves novas: no rollback, rode a linha abaixo (DEVELOPER.md §7.4).
-- Para desfazer: UPDATE "users" SET "permissions" = "permissions" - 'catalog' - 'projects';
UPDATE "users" SET "permissions" = '{"catalog":"none","projects":"none"}'::jsonb || "permissions";
