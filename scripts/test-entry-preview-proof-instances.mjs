import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const source = readFileSync(new URL('../src/lib/entry-preview-proof.ts', import.meta.url), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const keyName = 'BROKER_DESK_ENTRY_PREVIEW_SIGNING_KEY';
const fixtureKey = 'ab'.repeat(32);
const fileKey = file => `${file.name.normalize('NFC').trim()}:${file.size}`;
function instance(env) {
  const sandbox = { exports: {}, Buffer, process: { env }, require(name) {
    if (name === 'node:crypto') return require(name);
    if (name === '@/lib/entry-preview') return { entryFileKey: fileKey };
    return {};
  } };
  vm.runInNewContext(code, sandbox);
  return sandbox.exports;
}
const file = new File(['synthetic document'], 'test.pdf', { type: 'application/pdf' });
const session = { tenant: { id: 'test-tenant' }, user: { id: 'test-user' } };
const payload = { tenantId: session.tenant.id, userId: session.user.id, fileKey: fileKey(file), digest: createHash('sha256').update(Buffer.from(await file.arrayBuffer())).digest('hex'), kind: 'property', context: 'entry', candidates: [] };
const reader = instance({ VERCEL: '1', [keyName]: fixtureKey });
const saver = instance({ VERCEL: '1', [keyName]: fixtureKey });
function request(token) {
  const formData = new FormData();
  formData.set('entryReadProofs', JSON.stringify({ [fileKey(file)]: token }));
  formData.set('entryReadFileKeys', JSON.stringify([fileKey(file)]));
  return { formData, files: [file], session, kind: 'property', context: 'entry' };
}
const token = reader.signEntryPreviewProof(payload);
assert.equal((await saver.verifyEntryPreviewProofs(request(token))).size, 1, 'a separate cloud instance must verify the same proof');
await assert.rejects(() => instance({ VERCEL: '1', [keyName]: 'cd'.repeat(32) }).verifyEntryPreviewProofs(request(token)), /entry_preview_proof_invalid/);
await assert.rejects(() => saver.verifyEntryPreviewProofs(request(reader.signEntryPreviewProof(payload, Date.now() - 3 * 60 * 60 * 1000))), /entry_preview_proof_invalid/);
await assert.rejects(() => saver.verifyEntryPreviewProofs({ ...request(token), session: { ...session, tenant: { id: 'other' } } }), /entry_preview_proof_invalid/);
await assert.rejects(() => saver.verifyEntryPreviewProofs({ ...request(token), session: { ...session, user: { id: 'other' } } }), /entry_preview_proof_invalid/);
await assert.rejects(() => saver.verifyEntryPreviewProofs({ ...request(token), context: 'case' }), /entry_preview_proof_invalid/);
await assert.rejects(() => saver.verifyEntryPreviewProofs({ ...request(token), files: [new File(['changed document!!'], 'test.pdf')] }), /entry_preview_proof_invalid/);
const [body, signature] = token.split('.');
const tampered = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), candidates: [{ value: 'forged' }] })).toString('base64url');
await assert.rejects(() => saver.verifyEntryPreviewProofs(request(`${tampered}.${signature}`)), /entry_preview_proof_invalid/);
assert.throws(() => instance({ VERCEL: '1' }).signEntryPreviewProof(payload), /entry_preview_signing_key_missing/);
assert.throws(() => instance({ VERCEL: '1', [keyName]: 'short' }).signEntryPreviewProof(payload), /entry_preview_signing_key_invalid/);
const local = instance({});
assert.equal((await local.verifyEntryPreviewProofs(request(local.signEntryPreviewProof(payload)))).size, 1);
console.log('PASS: independent instance verification, expiry, tenant/user/context/file binding, tamper rejection, cloud fail-closed, local fallback');
