# Public table security contract

The second ACL batch is deliberately narrow:

- `20261221_003_public_table_default_acl_guard.sql` changes only default table ACLs in the current database's `public` schema.
- It targets only the `postgres` creator's future `public` table defaults, and revokes only `PUBLIC`, `anon`, `authenticated`, and `service_role` when those grantee roles exist.
- `supabase_admin` and every other creator/principal are explicitly excluded: 003 performs no default-privilege write for them. Their defaults are not claimed safe by this guard.
- It does not create roles, change role membership or attributes, touch other schemas, sequences, functions, existing table ACLs, or deployment settings.
- A missing `postgres` creator or API role is an expected local condition and is skipped with a warning. A present `postgres` creator that the migration executor cannot modify is a hard `42501` failure; the migration runner must roll back the transaction without a ledger row or partial default-ACL change.

## Preflight

Before any non-local application, record the current database identity and the `public` rows in `pg_default_acl` for `postgres` and excluded creators such as `supabase_admin`. Confirm that the migration executor can alter only the `postgres` creator. Do not create a platform role or change a platform membership to make the preflight pass.

## Future-table gate

`npm run test:public-table-security-contract` scans only migrations after the second-batch guard. Every future `public` table must explicitly qualify `public`, declare both `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY`, and contain exact table-level `REVOKE ALL` coverage for `PUBLIC`, `anon`, `authenticated`, and `service_role`. The checker resolves quoted identifiers, single and multiple tables/roles, and revocations placed in later statements. Direct grants of any privilege, including column-level grants, are rejected for the three API roles. Dynamic SQL, `ALL TABLES IN SCHEMA`, unqualified privilege targets, and other unrecognized table-privilege forms are rejected rather than assumed safe. The gate includes in-memory positive and negative fixtures, independent of future migration files. If no migration exists after the guard, it reports `scannedMigrations: []` with `scanStatus: not_applicable` and exits successfully; the normal repository state must not be blocked. Once a future migration exists, it is scanned and violations fail the gate.

The PostgreSQL probes are local-only. They reject command-line target overrides, ambient PostgreSQL target variables, non-numeric/non-loopback hosts, URL query overrides, and non-test/non-maintenance database names. They do not read `.env` files or print connection credentials. In default mode they use a fresh PG17 cluster under `/private/tmp`; optional `BD_ACL_LDEV_OWNER_URL` mode is accepted only for a dedicated numeric-loopback LQA maintenance database. Only databases successfully created by the current process are eligible for cleanup.

`scripts/test-public-default-acl-postgres.mjs` verifies three separate boundaries: an ordinary local run without `supabase_admin`, a provider-like run where `supabase_admin` is present but unchanged, and a restricted migration executor that must fail with `42501`, leave the default ACL snapshot unchanged, and avoid recording migration `003`. It creates a future table as `postgres` and checks that the API roles inherit no direct table privileges; the excluded `supabase_admin` path is checked to remain unchanged. Default ACLs do not replace the explicit RLS gate: a future table still needs its own reviewed migration declarations.

`scripts/test-calendar-system-table-acl-postgres.mjs` continues to cover the first-batch table owner/RLS/API/runtime/publication behavior in both missing-API-role and provider-like states. In supplied maintenance mode it never creates cluster-global roles; provider-role coverage therefore requires those roles to pre-exist in the isolated LQA cluster.

## Rollback

Do not edit an applied migration or use `CASCADE`. If this migration blocks because a platform-owned creator role is not modifiable, stop before retrying and preserve the failed transaction evidence; the local regression must prove that the default ACL snapshot and migration ledger are unchanged. If a successfully applied change must be reverted, use a separately reviewed forward migration based on the captured preflight ACL snapshot to restore only the exact prior entries for the same creator/schema/object type. A local-only rollback is to drop only the disposable `bd_acl_ldev_*` databases successfully created by the current test process.
