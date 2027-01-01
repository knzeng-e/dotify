-- Operator-only, once per dedicated database. Supply psql variables
-- namespace (literal) and reader (existing isolated SELECT-only role).
-- The view owner must see the selected namespace in the W36 tables.
-- Do not grant the reader access to either underlying table.
BEGIN;
SET LOCAL search_path = pg_catalog;
CREATE VIEW public.dotify_artist_catalog_v1 WITH (security_barrier = true) AS
SELECT i.namespace,
       i.identity->'version' AS version,
       i.identity->'chainId' AS chain_id,
       i.identity->>'directory' AS directory,
       c.value AS content,
       p.value AS progress
  FROM public.dotify_state_identity AS i
  JOIN public.dotify_state_documents AS c ON c.namespace=i.namespace AND c.name='catalog-v1'
  JOIN public.dotify_state_documents AS p ON p.namespace=i.namespace AND p.name='catalog-checkpoint-v1'
 WHERE i.namespace=:'namespace'
   AND jsonb_typeof(i.identity)='object'
   AND i.identity - ARRAY['version','chainId','directory','sessionEpoch']::text[] = '{}'::jsonb
   AND i.identity->'version'='1'::jsonb
   AND jsonb_typeof(i.identity->'chainId')='number'
   AND jsonb_typeof(i.identity->'directory')='string'
   AND jsonb_typeof(i.identity->'sessionEpoch')='string'
   AND length(i.identity->>'sessionEpoch') BETWEEN 16 AND 128;
REVOKE ALL ON public.dotify_artist_catalog_v1 FROM PUBLIC;
-- A default grant to another named role survives REVOKE ... FROM PUBLIC.
-- Refuse that installation transaction, leaving the operator to resolve it.
SELECT set_config('dotify.catalog_reader', :'reader', true) IS NOT NULL AS reader_supplied;
DO $check$
DECLARE
  selected oid;
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
    WHERE c.oid = 'public.dotify_artist_catalog_v1'::regclass
      AND a.grantee <> c.relowner
  ) THEN
    RAISE EXCEPTION 'Unexpected default privileges on the catalog view';
  END IF;

  SELECT oid INTO selected FROM pg_roles
   WHERE rolname = current_setting('dotify.catalog_reader')
     AND rolname <> current_user AND rolcanlogin AND NOT rolsuper
     AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls;
  IF selected IS NULL
     OR EXISTS (SELECT 1 FROM pg_auth_members WHERE selected IN (roleid, member))
     OR NOT has_database_privilege(selected, current_database(), 'CONNECT')
     OR NOT has_schema_privilege(selected, 'public', 'USAGE')
     OR EXISTS (
       SELECT 1 FROM (VALUES ('public.dotify_state_identity'), ('public.dotify_state_documents'),
                             ('public.dotify_state_nonces'), ('public.dotify_state_revocations')) AS t(relation)
        WHERE has_table_privilege(selected, relation, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
           OR has_any_column_privilege(selected, relation, 'SELECT,INSERT,UPDATE,REFERENCES')
     ) THEN
    RAISE EXCEPTION 'Use a separate, restricted catalog reader';
  END IF;
END
$check$;
GRANT SELECT ON public.dotify_artist_catalog_v1 TO :"reader";
COMMIT;
