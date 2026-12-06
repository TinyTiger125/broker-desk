import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { addAuditLog, cleanupEntryPreviewReviewArtifacts, createEntryPreviewReviewGraph, upsertObjectImportCandidate } from "@/lib/data";
import { entryFileKey, safeEntryPreviewCandidates, selectableEntryPreviewCandidates, type EntryPreviewCandidate } from "@/lib/entry-preview";
import type { TenantSession } from "@/lib/tenant-session";
import { createRequestContext } from "@/lib/visibility-resolver";
import { resolveObjectImportTarget } from "@/lib/object-import-target-service";

type PreviewSession = Pick<TenantSession, "tenant" | "user">;
export type EntryPreviewChunkManifestItem = {
  pageCount: number;
  chunkCount: number;
  chunkPages: number;
  chunkIndex: number;
  pageStart: number;
  pageEnd: number;
  subjectKey?: string;
  subjectLabel?: string;
};
export type EntryPreviewProofPayload = {
  tenantId: string;
  userId: string;
  fileKey: string;
  digest: string;
  kind: "customer" | "property";
  context: "entry" | "case";
  expiresAt: number;
  candidates: EntryPreviewCandidate[];
  chunk?: EntryPreviewChunkManifestItem;
  chunkManifest?: EntryPreviewChunkManifestItem[];
  subjectKey?: string;
  subjectLabel?: string;
};

/**
 * Derive the payload fingerprint used to prove that a retry carries the same
 * request body.  This is deliberately not the idempotency key: a user may
 * intentionally create two records from the same files and values, while a
 * retry of one intent must keep its original id.
 */
export async function buildEntryRequestPayloadDigest(input: {
  targetType: "party" | "property" | "case";
  files: File[];
  proofs: ReadonlyMap<string, EntryPreviewProofPayload>;
  formData?: FormData;
}): Promise<string> {
  const digests: string[] = [];
  for (const file of input.files) {
    const proof = input.proofs.get(entryFileKey(file));
    digests.push(proof?.digest ?? createHash("sha256").update(Buffer.from(await file.arrayBuffer())).digest("hex"));
  }
  const volatileFields = new Set([
    "uploadFile", "caseUploadFile", "entryStagedFiles", "entryReadProofs", "entryReadFileKeys",
    "entryPreviewDecisions", "entryPreviewFileIndex", "entryPreviewChunkIndex", "entryPreviewChunkProofs", "entryIntentId", "entryRequestKey", "entryPayloadDigest", "entryClaimToken", "caseDraftReturn", "returnTo",
    "submitReturnTo", "afterSave",
  ]);
  const formValues = input.formData
    ? [...input.formData.entries()]
      .filter(([field, value]) => !volatileFields.has(field) && typeof value === "string")
      .map(([field, value]) => [field, String(value)] as const)
      .sort(([aField, aValue], [bField, bValue]) => aField.localeCompare(bField) || aValue.localeCompare(bValue))
      .map(([field, value]) => `${field}=${value}`)
      .join("&")
    : "";
  return createHash("sha256").update(`${input.targetType}|${[...digests].sort().join("|")}|${formValues}`).digest("hex");
}

export function readEntryIntentId(formData: FormData): string {
  const value = String(formData.get("entryIntentId") ?? "").trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error("entry_intent_id_invalid");
  }
  return value.toLowerCase();
}

// Temporary previews intentionally expire with this runtime. A restart cannot
// turn an unverified browser claim into permission to skip document reading.
const runtime = globalThis as typeof globalThis & { __brokerDeskEntryProofKey?: Buffer };
const key = runtime.__brokerDeskEntryProofKey ??= randomBytes(32);
const signature = (payload: string) => createHmac("sha256", key).update(payload).digest();

export function signEntryPreviewProof(input: Omit<EntryPreviewProofPayload, "expiresAt">, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ ...input, expiresAt: now + 2 * 60 * 60 * 1000 })).toString("base64url");
  return `${payload}.${signature(payload).toString("base64url")}`;
}

function isValidChunkItem(item: unknown): item is EntryPreviewChunkManifestItem {
  if (!item || typeof item !== "object") return false;
  const candidate = item as EntryPreviewChunkManifestItem;
  if (![candidate.pageCount, candidate.chunkCount, candidate.chunkPages, candidate.chunkIndex, candidate.pageStart, candidate.pageEnd]
    .every((value) => Number.isInteger(value))) return false;
  if (candidate.pageCount < 1 || candidate.chunkCount < 2 || candidate.chunkPages < 1
    || candidate.chunkIndex < 0 || candidate.chunkIndex >= candidate.chunkCount
    || candidate.pageStart < 1 || candidate.pageEnd < candidate.pageStart || candidate.pageEnd > candidate.pageCount
    || Math.ceil(candidate.pageCount / candidate.chunkPages) !== candidate.chunkCount) return false;
  if (candidate.pageStart !== candidate.chunkIndex * candidate.chunkPages + 1
    || candidate.pageEnd !== Math.min((candidate.chunkIndex + 1) * candidate.chunkPages, candidate.pageCount)) return false;
  return typeof candidate.subjectKey === "string" && candidate.subjectKey.trim().length > 0;
}

function isValidChunkManifest(value: unknown): value is EntryPreviewChunkManifestItem[] {
  if (!Array.isArray(value) || value.length < 2) return false;
  const first = value[0];
  if (!isValidChunkItem(first) || value.length !== first.chunkCount) return false;
  return value.every((item, index) => isValidChunkItem(item)
    && item.pageCount === first.pageCount
    && item.chunkCount === first.chunkCount
    && item.chunkPages === first.chunkPages
    && item.chunkIndex === index
    && item.subjectKey === first.subjectKey);
}

export function readEntryPreviewDecisions(formData: FormData): Record<string, "confirmed" | "rejected" | "auto_saved"> {
  try {
    const parsed: unknown = JSON.parse(String(formData.get("entryPreviewDecisions") ?? "{}"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter(([, value]) => value === "confirmed" || value === "rejected" || value === "auto_saved"));
  } catch { return {}; }
}

export async function verifyEntryPreviewProofToken(input: {
  token: string;
  fileKey: string;
  file: File;
  session: PreviewSession;
  kind?: "customer" | "property";
  context: "entry" | "case";
}): Promise<EntryPreviewProofPayload> {
  if (typeof input.token !== "string" || input.token.length > 200_000) throw new Error("entry_preview_proof_invalid");
  const [encoded, supplied, extra] = input.token.split(".");
  if (!encoded || !supplied || extra) throw new Error("entry_preview_proof_invalid");
  const expected = signature(encoded);
  const actual = Buffer.from(supplied, "base64url");
  if (actual.length !== expected.length || !timingSafeEqual(expected, actual)) throw new Error("entry_preview_proof_invalid");
  let payload: EntryPreviewProofPayload;
  try { payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")); } catch { throw new Error("entry_preview_proof_invalid"); }
  if (payload.tenantId !== input.session.tenant.id || payload.userId !== input.session.user.id || payload.context !== input.context || (input.kind && payload.kind !== input.kind) || payload.fileKey !== input.fileKey || payload.expiresAt <= Date.now() || !Array.isArray(payload.candidates)) throw new Error("entry_preview_proof_invalid");
  if (entryFileKey(input.file) !== input.fileKey || createHash("sha256").update(Buffer.from(await input.file.arrayBuffer())).digest("hex") !== payload.digest) throw new Error("entry_preview_proof_invalid");
  if (payload.chunk !== undefined && !isValidChunkItem(payload.chunk)) throw new Error("entry_preview_proof_invalid");
  if (payload.chunkManifest !== undefined && !isValidChunkManifest(payload.chunkManifest)) throw new Error("entry_preview_proof_invalid");
  if (payload.chunkManifest !== undefined && payload.chunk !== undefined) throw new Error("entry_preview_proof_invalid");
  return payload;
}

/** Validate automatic and explicit candidate decisions against signed proofs. */
export function validateEntryPreviewDecisions(formData: FormData, proofs: ReadonlyMap<string, EntryPreviewProofPayload>): boolean {
  if (formData.get("entryAutoSave") !== "1") return true;
  if (proofs.size === 0) return false;
  let decisions: Record<string, unknown>;
  try { decisions = JSON.parse(String(formData.get("entryPreviewDecisions") ?? "{}")) as Record<string, unknown>; }
  catch { return false; }
  const candidates = [...proofs.values()].flatMap((proof) => proof.candidates);
  const safe = new Map(safeEntryPreviewCandidates(candidates).map((candidate) => [candidate.id, candidate]));
  const selectable = new Map(selectableEntryPreviewCandidates(candidates).map((candidate) => [candidate.id, candidate]));
  let applied = 0;
  for (const [id, decision] of Object.entries(decisions)) {
    const candidate = decision === "auto_saved" ? safe.get(id) : decision === "confirmed" ? selectable.get(id) : undefined;
    if (!candidate || String(formData.get(candidate.key) ?? "") !== candidate.value) return false;
    applied += 1;
  }
  return applied > 0;
}

export async function verifyEntryPreviewProofs(input: { formData: FormData; files: File[]; session: PreviewSession; kind?: "customer" | "property"; context: "entry" | "case" }): Promise<Map<string, EntryPreviewProofPayload>> {
  const result = new Map<string, EntryPreviewProofPayload>();
  let raw: unknown;
  try { raw = JSON.parse(String(input.formData.get("entryReadProofs") ?? "{}")); } catch { throw new Error("entry_preview_proof_invalid"); }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("entry_preview_proof_invalid");
  for (const [fileKey, token] of Object.entries(raw)) {
    const matching = input.files.filter((file) => entryFileKey(file) === fileKey);
    if (matching.length !== 1) throw new Error("entry_preview_proof_invalid");
    const payload = await verifyEntryPreviewProofToken({ token: String(token), fileKey, file: matching[0], session: input.session, kind: input.kind, context: input.context });
    if (input.kind === "property" && payload.chunk !== undefined && payload.chunkManifest === undefined) {
      throw new Error("entry_preview_proof_incomplete");
    }
    result.set(fileKey, payload);
  }
  // A browser cannot replace a signed proof with a bare filename claim.
  let claimed: unknown;
  try { claimed = JSON.parse(String(input.formData.get("entryReadFileKeys") ?? "[]")); } catch { throw new Error("entry_preview_proof_invalid"); }
  if (!Array.isArray(claimed) || claimed.some((fileKey) => typeof fileKey !== "string" || !result.has(fileKey))) throw new Error("entry_preview_proof_invalid");
  return result;
}

export async function persistEntryPreviewAudit(input: { session: PreviewSession; targetType: "party" | "property" | "case"; targetId: string; attachmentId: string; proof: EntryPreviewProofPayload; formData: FormData; finalValues?: Record<string, unknown> }) {
  const decisions = readEntryPreviewDecisions(input.formData);
  await addAuditLog({
    tenantId: input.session.tenant.id, userId: input.session.user.id,
    action: "entry_preview_reviewed", targetType: input.targetType, targetId: input.targetId,
    message: "資料の候補確認と原本の保存を記録しました。",
    context: {
      attachmentId: input.attachmentId, fileDigest: input.proof.digest,
      ...(input.formData.get("entryRequestKey") ? { entryRequestKey: String(input.formData.get("entryRequestKey")) } : {}),
      ...(input.formData.get("entryPayloadDigest") ? { entryPayloadDigest: String(input.formData.get("entryPayloadDigest")) } : {}),
      source: "unified_entry_preview", kind: input.proof.kind,
      review: input.proof.candidates.map((candidate) => ({
        fieldKey: candidate.key, sourceKey: candidate.sourceKey,
        candidateValue: candidate.value, decision: decisions[candidate.id] ?? "undecided",
        savedValue: input.finalValues?.[candidate.key],
        ...(candidate.rawValue ? { rawCandidateValue: candidate.rawValue } : {}),
        pageNumber: candidate.pageNumber, sourceText: candidate.sourceText?.slice(0, 1000),
        uncertainty: candidate.uncertainty,
      })),
    },
  });
}

function isPlaceholderAddress(value: string) {
  return /^(?:住所|住居地)?(?:未定|未確認|不明|なし|n\/a|-)$/i.test(value.trim().replace(/\s+/g, ""));
}

/**
 * Direct entry has already archived the original against the new client. Keep
 * the same attachment and put the non-autosaved reader candidates into the
 * existing object-import review tables so they survive redirect/reopen.
 *
 * The synthetic completed import job is metadata only: it is never queued for
 * another model read. The migration guard permits this one marker to pair a
 * party-owned archived attachment with the review target; all normal import
 * targets still require an import-job attachment.
 */
export async function persistEntryPreviewReviewTarget(input: {
  session: TenantSession;
  targetId: string;
  attachmentId: string;
  proof: EntryPreviewProofPayload;
  entryRequestKey?: string;
}): Promise<{ persisted: boolean; targetId?: string; reason?: "no_review_candidates" }> {
  const reviewCandidates = input.proof.candidates.filter((candidate) => {
    if (!candidate.value.trim()) return false;
    if ((candidate.key === "currentAddress" || candidate.key === "applicant.currentAddress") && isPlaceholderAddress(candidate.value)) return false;
    const safe = safeEntryPreviewCandidates(input.proof.candidates).some((item) => item.id === candidate.id);
    return !safe || candidate.key === "currentAddress" || candidate.key === "applicant.currentAddress";
  });
  if (reviewCandidates.length === 0) return { persisted: false, reason: "no_review_candidates" };

  const resolved = await resolveObjectImportTarget({
    context: createRequestContext(input.session),
    targetType: "party",
    targetId: input.targetId,
  });
  if (!resolved.ok) throw new Error("entry_preview_review_target_invalid");

  // import_jobs with upload_lifecycle_version=1 are guarded by the existing
  // pre-import trigger and must carry a JSON object. Keep the direct-review
  // marker structured so it is auditable without weakening that guard.
  const marker = JSON.stringify({
    kind: "entry_preview_review",
    marker: "brokerdesk:entry-preview-review",
    targetId: input.targetId,
    attachmentId: input.attachmentId,
  });
  const idempotencyKey = `entry-preview-review:${input.targetId}:${input.entryRequestKey?.trim() || "no-key"}:${input.proof.digest}`;
  let jobId = "";
  let targetId = "";
  let createdJob = false;
  let createdTarget = false;
  try {
    const graph = await createEntryPreviewReviewGraph({
      tenantId: input.session.tenant.id,
      userId: input.session.user.id,
      targetId: input.targetId,
      targetVersion: resolved.targetVersion,
      attachmentId: input.attachmentId,
      marker,
      idempotencyKey,
      title: "本人確認資料候補",
    });
    jobId = graph.job.id;
    targetId = graph.target.id;
    createdJob = graph.createdJob;
    createdTarget = graph.createdTarget;
    const target = graph.target;

    for (const candidate of reviewCandidates) {
      const fieldKey = candidate.key;
      const status = candidate.uncertainty === "conflict"
        ? "conflict"
        : candidate.uncertainty === "clear" && candidate.pageEvidenceVerified === true
          ? "draft"
          : "low_confidence";
      await upsertObjectImportCandidate({
        id: `${target.id}:${fieldKey}`,
        tenantId: input.session.tenant.id,
        targetId: target.id,
        fieldKey,
        candidateValue: candidate.value,
        ...(typeof candidate.confidence === "number" ? { confidence: candidate.confidence } : {}),
        provenance: {
          source: "unified_entry_preview",
          sourceAttachmentId: input.attachmentId,
          sourceFileHash: input.proof.digest,
          pageEvidenceVerified: candidate.pageEvidenceVerified === true,
          ...(candidate.pageNumber !== undefined ? { pageNumber: candidate.pageNumber } : {}),
          ...(candidate.sourceText ? { sourceText: candidate.sourceText.slice(0, 1000) } : {}),
          ...(candidate.rawValue ? { rawValue: candidate.rawValue } : {}),
          ...(candidate.fileKey ? { sourceFileKey: candidate.fileKey } : {}),
          ...(candidate.uncertainty ? { uncertainty: candidate.uncertainty } : {}),
          ...(input.entryRequestKey ? { entryRequestKey: input.entryRequestKey } : {}),
        },
        status,
      });
    }
    return { persisted: true, targetId: target.id };
  } catch (error) {
    // A replay may point at an already persisted graph. Never delete that
    // graph merely because a later idempotent upsert failed; only the graph
    // created by this attempt is eligible for cleanup. The database helper
    // locks the target and rechecks human decisions before deleting it.
    // A graph is owned by this attempt only when both rows were inserted by
    // this transaction. A repaired/replayed partial graph may report only a
    // newly inserted target; never delete its pre-existing job on failure.
    if (createdJob && createdTarget && jobId && targetId) {
      let cleaned = false;
      try {
        cleaned = await cleanupEntryPreviewReviewArtifacts({
          tenantId: input.session.tenant.id,
          userId: input.session.user.id,
          importJobId: jobId,
          targetId,
          partyId: input.targetId,
          attachmentId: input.attachmentId,
        });
      } catch {
        cleaned = false;
      }
      if (!cleaned) throw new Error("entry_preview_review_cleanup_failed", { cause: error });
    }
    throw error;
  }
}
