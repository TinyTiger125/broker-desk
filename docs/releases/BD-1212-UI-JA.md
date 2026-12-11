# BD-1212 UI and Japanese copy release

## Scope

- Apply the accepted Ant Design desktop controls, navigation, recent records, property identity search, and shared automatic/manual form density.
- Persist property review flags, group locks, and independent road rows through save/reopen. Add nullable `properties.review_state` via `20261211_001_property_review_state.sql`; retain existing RLS.
- Unify Japanese interface terminology and messages without rewriting user data, source documents, or extraction model settings.
- Refresh obsolete UI/copy test expectations while retaining behavior and permission assertions.

## Pre-release validation

- Full `npm run prebuild`: passed.
- Clean lockfile install and `next build --webpack`: passed, including TypeScript.
- Source diff whitespace check: passed. Credential-pattern scan reviewed; matches were synthetic test URLs only.
- Production migration ledger checksum: `8beb48a5d98b4607052e5fd19c35bc5376b82836043451aec77c72f90d51758e`.

## Production verification boundary

The earlier 101/124 local extraction baseline used the local reader. This release does not enable that macOS reader or its fixture flags in production. Production extraction and save/reopen results must be measured separately; pre-release checks do not establish equivalent extraction accuracy.

The source PDF and field-by-field evidence are private and are not part of this repository release.
