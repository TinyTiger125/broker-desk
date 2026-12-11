# Property reading runtime fixes

The new-property and property-edit pages allow 300 seconds for server actions.
Property entry previews share a 270-second absolute deadline across their files,
with at most 240 seconds per provider request. Other reader callers retain the
50-second default. Model selection, prompts, schema and field mapping are unchanged.

## Required cloud configuration

Set `BROKER_DESK_ENTRY_PREVIEW_SIGNING_KEY` as a server-only Secret before deploying
to each Vercel environment that uses entry preview reading. Its value must be
32 cryptographically random bytes encoded as 64 hexadecimal characters. Use a
different value per environment; all instances in one environment must share it.
Never prefix it with `NEXT_PUBLIC_`, print it, commit it, or reuse a provider key.

This replaces a process-local random signing key that prevented a save action in
another serverless instance from validating an otherwise valid reading receipt.
Signature, user/tenant/context/file-digest binding and the two-hour expiry remain
enforced. Missing or invalid cloud configuration fails closed. Local development
without configuration retains ephemeral process-local receipts.

Deploying this change or rotating the key invalidates outstanding previews signed
with the previous key; users must read the selected document again before saving.
Saved records are unaffected. Provision independent keys for Preview or another
linked project before testing entry reading there; production configuration is
not automatically inherited by those environments.

## Verification

- `node scripts/test-object-reader-timeout.mjs`
- `node scripts/test-entry-preview-proof-instances.mjs`
- `node scripts/test-entry-preview-backend.mjs`
- `node scripts/test-unified-entry-actions.mjs`

Real-document accuracy and persistence results belong in private QA evidence,
not in this public repository. A successful provider call is not an accuracy pass.
