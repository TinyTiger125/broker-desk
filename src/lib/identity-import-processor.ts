import { persistObjectImportJobExtraction, persistObjectReaderJobExtraction, markObjectImportJobFailed, ensureObjectImportTask } from "@/lib/object-import-processor-adapter";
import { parseObjectImportNotes, type ObjectImportMetadata } from "@/lib/object-import-contract";
import {
  addAuditLog,
  claimImportJobProcessing,
  listAttachments,
  listImportJobs,
  readPrivateAttachmentContent,
  updateObjectImportTarget,
  updateImportJobExecution,
  updateImportJobMapping,
  getObjectImportTargetByJob,
  getClientById,
  listObjectImportCandidates,
  autoSaveObjectImportCandidates,
} from "@/lib/data";
import { isLocalPrivateStoragePath, isPostgresPrivateStoragePath } from "@/lib/attachment-storage";
import { extractIdentityDocumentsFromFiles } from "@/lib/identity-document-extractor";
import type { InputFileExtractionResult } from "@/lib/input-file-extractor";
import { ProductionReadinessError } from "@/lib/production-readiness";
import { RemoteDocumentReaderError } from "@/lib/identity-reader-contract";
import { readObjectDocumentWithOpenAi, readObjectDocumentWithOpenAiForWorker } from "@/lib/openai-object-reader";
import type { ObjectReaderResponse } from "@/lib/object-reader-contract";
import { isStandaloneCustomerTarget } from "@/lib/customer-identity-field-catalog";
import type { Client } from "@/lib/data.memory";
import type { ObjectImportCandidateRecord, ObjectImportTargetRecord } from "@/lib/object-import-repository";

type IdentityImportPayload = {
  kind: "input_file_extraction";
  headers: string[];
  autoMapping: Record<string, string>;
  rows: Record<string, unknown>[];
  originalFilename: string;
  totalRows: number;
  inputExtraction?: InputFileExtractionResult;
  targetCaseId?: string;
  objectImport?: ObjectImportMetadata;
  objectReader?: ObjectReaderResponse;
  /** Bounded local history retained when an object source is explicitly retried. */
  objectReaderHistory?: Array<{ recordedAt: string; response: ObjectReaderResponse }>;
};

// Keep lightweight test/runtime adapters that only implement the original
// reader export compatible while production workers use bounded PDF windows.
const readObjectDocumentForWorker = readObjectDocumentWithOpenAiForWorker ?? readObjectDocumentWithOpenAi;

const CUSTOMER_NAME_FIELD_KEYS = new Set(["name", "nameLatin", "nameKanji", "nameKatakana"]);

function identityAnchorText(value: unknown): string {
  return typeof value === "string" ? value.normalize("NFKC").replace(/\s+/g, "").trim().toUpperCase() : "";
}

function clientBirthDateText(client: Client): string {
  if (!client.birthDate) return "";
  return client.birthDate instanceof Date ? client.birthDate.toISOString().slice(0, 10) : String(client.birthDate).slice(0, 10);
}

function clearIdentityAnchors(candidates: ObjectImportCandidateRecord[]) {
  const names = new Set<string>();
  const birthDates = new Set<string>();
  for (const candidate of candidates) {
    if (candidate.status !== "draft" || candidate.provenance.uncertainty !== "clear"
      || candidate.provenance.pageEvidenceVerified !== true || !candidate.candidateValue?.trim()) continue;
    if (CUSTOMER_NAME_FIELD_KEYS.has(candidate.fieldKey)) names.add(identityAnchorText(candidate.candidateValue));
    if (candidate.fieldKey === "birthDate") birthDates.add(identityAnchorText(candidate.candidateValue));
  }
  return { names, birthDates };
}

/**
 * A standalone customer may have one queued target per uploaded file. Every
 * queued target must carry a clear, page-consistent name and birth-date pair
 * that matches the complete persisted customer identity. An incomplete target
 * is never enough to prove same-person ownership, regardless of sibling count.
 */
async function standaloneCustomerAutoSaveAllowed(input: {
  tenantId: string;
  userId: string;
  target: ObjectImportTargetRecord;
}): Promise<boolean> {
  if (!isStandaloneCustomerTarget(input.target)) return true;
  const client = await getClientById(input.target.targetId, input.tenantId);
  if (!client) return false;
  const candidates = await listObjectImportCandidates({ tenantId: input.tenantId, userId: input.userId, targetId: input.target.id });
  const anchors = clearIdentityAnchors(candidates);
  if (anchors.names.size === 0 || anchors.birthDates.size === 0) return false;
  const clientNames = new Set([client.name, client.nameLatin, client.nameKanji, client.nameKatakana].map(identityAnchorText).filter(Boolean));
  const clientBirthDate = clientBirthDateText(client);
  if (clientNames.size > 0 && clientBirthDate) {
    return [...anchors.names].some((name) => clientNames.has(name)) && anchors.birthDates.has(clientBirthDate);
  }
  return false;
}

export type IdentityImportProcessResult =
  | { ok: true; status: "mapped" | "processing"; fieldCount: number; documentType: string; documentTypeLabel: string; fingerprintConfidence: number }
  | { ok: false; status: "failed"; error: "import_job_not_found" | "source_attachment_missing" | "identity_extraction_failed" | "identity_no_supported_fields" | "object_import_no_supported_fields" | "object_reader_no_readable_fields" | "object_reader_ambiguous_subject" | "object_import_retry_exhausted" };

export async function processIdentityImportJob(input: {
  tenantId: string;
  userId: string;
  jobId: string;
  /** Internal drain already owns the database processing lease. */
  processingPreclaimed?: boolean;
}): Promise<IdentityImportProcessResult> {
  const jobs = await listImportJobs(input.userId, 500, input.tenantId);
  const job = jobs.find((item) => item.id === input.jobId && item.sourceType === "scan");
  if (!job) return { ok: false, status: "failed", error: "import_job_not_found" };

  let objectTarget;
  try {
    objectTarget = await ensureObjectImportTask(job, input);
  } catch (error) {
    // The target bootstrap re-reads the immutable source attachment before the
    // main provider try/catch. Classify a missing/unreadable source here too;
    // otherwise a transient pre-read failure escapes as an unhandled worker
    // error and cannot be retried through the normal queued path.
    if (error instanceof Error && error.message === "object_import_source_attachment_unreadable") {
      await markFailed(input, "source_attachment_missing", "找不到已保存的本人资料原始文件，请重新上传。", { preserveObjectTarget: true });
      return { ok: false, status: "failed", error: "source_attachment_missing" };
    }
    throw error;
  }
  if (objectTarget?.status === "conflict") {
    const error = objectTarget.errorCode === "object_reader_ambiguous_subject" ? "object_reader_ambiguous_subject" : "identity_extraction_failed";
    if (job.status !== "failed") {
      await markFailed(input, error, "资料中的物件归属无法确认，未更新正式物件资料。请重新选择只包含一个物件的资料。", { preserveObjectTarget: true });
    }
    return { ok: false, status: "failed", error };
  }
  if (job.status === "mapped" || job.status === "completed") {
    const payload = parsePayload(job.notes);
    return {
      ok: true,
      status: "mapped",
      fieldCount: payload?.inputExtraction?.fields.length ?? payload?.objectReader?.candidates.length ?? 0,
      documentType: payload?.inputExtraction?.documentType ?? payload?.objectReader?.documentType ?? "identity_document",
      documentTypeLabel: payload?.inputExtraction?.documentTypeLabel ?? (payload?.objectReader ? "物件・賃貸資料" : "本人確認資料"),
      fingerprintConfidence: payload?.inputExtraction?.fingerprintConfidence ?? (payload?.objectReader ? 1 : 0),
    };
  }
  if (objectTarget && ["needs_review", "completed", "conflict"].includes(objectTarget.status)) {
    const payload = parsePayload(job.notes);
    return {
      ok: true,
      status: "mapped",
      fieldCount: payload?.inputExtraction?.fields.length ?? payload?.objectReader?.candidates.length ?? 0,
      documentType: payload?.inputExtraction?.documentType ?? payload?.objectReader?.documentType ?? "unknown_property_document",
      documentTypeLabel: payload?.inputExtraction?.documentTypeLabel ?? (payload?.objectReader ? "物件・賃貸資料" : "本人確認資料"),
      fingerprintConfidence: payload?.inputExtraction?.fingerprintConfidence ?? (payload?.objectReader ? 1 : 0),
    };
  }
  // A terminal failed job cannot have a concurrent active reader. Preserve
  // the bounded retry result for direct re-entry; a fresh processing job must
  // still pass through the CAS first so the losing request only observes it.
  if (objectTarget && objectTarget.attemptCount >= 2 && job.status !== "processing") {
    await markFailed(input, "object_import_retry_exhausted", "资料读取重试次数已用尽，请人工处理或重新上传原始资料。");
    return { ok: false, status: "failed", error: "object_import_retry_exhausted" };
  }
  const processingClaim = input.processingPreclaimed
    ? { job, claimed: true }
    : await claimImportJobProcessing(input);
  if (!processingClaim.claimed) {
    const payload = parsePayload(processingClaim.job?.notes);
    if (processingClaim.job?.status === "mapped" || processingClaim.job?.status === "completed") {
      return {
        ok: true,
        status: "mapped",
        fieldCount: payload?.inputExtraction?.fields.length ?? payload?.objectReader?.candidates.length ?? 0,
        documentType: payload?.inputExtraction?.documentType ?? payload?.objectReader?.documentType ?? "identity_document",
        documentTypeLabel: payload?.inputExtraction?.documentTypeLabel ?? (payload?.objectReader ? "物件・賃貸資料" : "本人確認資料"),
        fingerprintConfidence: payload?.inputExtraction?.fingerprintConfidence ?? (payload?.objectReader ? 1 : 0),
      };
    }
    if (processingClaim.job?.status === "failed") {
      return { ok: false, status: "failed", error: "identity_extraction_failed" };
    }
    return {
      ok: true,
      status: "processing",
      fieldCount: payload?.inputExtraction?.fields.length ?? payload?.objectReader?.candidates.length ?? 0,
      documentType: payload?.inputExtraction?.documentType ?? payload?.objectReader?.documentType ?? "identity_document",
      documentTypeLabel: payload?.inputExtraction?.documentTypeLabel ?? (payload?.objectReader ? "物件・賃貸資料" : "本人確認資料"),
      fingerprintConfidence: payload?.inputExtraction?.fingerprintConfidence ?? (payload?.objectReader ? 1 : 0),
    };
  }
  if (objectTarget && objectTarget.attemptCount >= 2) {
    await markFailed(input, "object_import_retry_exhausted", "资料读取重试次数已用尽，请人工处理或重新上传原始资料。");
    return { ok: false, status: "failed", error: "object_import_retry_exhausted" };
  }
  const attachments = await listAttachments({
    tenantId: input.tenantId,
    userId: input.userId,
    targetType: "import_job",
    targetId: input.jobId,
    limit: 10,
  });
  const sourceFiles = await Promise.all(attachments
    .filter((attachment) => (!objectTarget || attachment.id === objectTarget.sourceAttachmentId) && (isLocalPrivateStoragePath(attachment.storagePath) || isPostgresPrivateStoragePath(attachment.storagePath)))
    .map(async (attachment) => {
      const content = await readPrivateAttachmentContent({
        tenantId: input.tenantId,
        userId: input.userId,
        id: attachment.id,
      });
      return content ? { buffer: content, filename: attachment.fileName } : null;
    }));
  const readableSources = sourceFiles.filter((source): source is { buffer: Buffer; filename: string } => Boolean(source));
  if (readableSources.length === 0) {
    await markFailed(input, "source_attachment_missing", "找不到已保存的本人资料原始文件，请重新上传。");
    return { ok: false, status: "failed", error: "source_attachment_missing" };
  }

  try {
    // Count the attempt immediately before the provider call. This closes the
    // timeout/error path where persistence never runs, while the persistence
    // adapter deliberately leaves the count unchanged to avoid double-counting
    // successful and attribution-conflict responses.
    if (objectTarget && ["queued", "failed", "processing"].includes(objectTarget.status)) {
      const startedTarget = await updateObjectImportTarget({
        tenantId: input.tenantId,
        userId: input.userId,
        id: objectTarget.id,
        status: "processing",
        attemptCount: objectTarget.attemptCount + 1,
      });
      if (!startedTarget) throw new Error("object_import_target_attempt_claim_failed");
    }
    const previousPayload = parsePayload(job.notes);
    const objectImport = parseObjectImportNotes(job.notes);
    const objectReader = objectImport?.targetObjectType === "property"
      ? await readObjectDocumentForWorker({ buffer: readableSources[0].buffer, filename: readableSources[0].filename, documentType: objectTarget?.documentType })
      : undefined;
    const inputExtraction = objectReader ? undefined : await extractIdentityDocumentsFromFiles(readableSources, {
      requireModel: objectTarget?.targetType === "party" && !objectTarget.caseId,
      customerMode: objectTarget?.targetType === "party" && !objectTarget.caseId ? "queued" : undefined,
    });
    const payload: IdentityImportPayload = {
      kind: "input_file_extraction",
      headers: [],
      autoMapping: {},
      rows: [],
      originalFilename: job.title,
      totalRows: 0,
      inputExtraction,
      targetCaseId: parseQueuedMetadata(job.notes).targetCaseId,
    };
    if (objectImport) {
      payload.objectImport = objectImport;
      if (objectReader) {
        payload.objectReader = objectReader;
        const priorHistory = previousPayload?.objectReaderHistory ?? [];
        payload.objectReaderHistory = previousPayload?.objectReader
          ? [...priorHistory, { recordedAt: new Date().toISOString(), response: previousPayload.objectReader }].slice(-3)
          : priorHistory.length > 0 ? priorHistory.slice(-3) : undefined;
        const persisted = await persistObjectReaderJobExtraction({ job, ...input, response: objectReader });
        if (persisted?.target?.status === "conflict") {
          await markFailed(input, "object_reader_ambiguous_subject", "资料中的物件归属无法确认，未更新正式物件资料。请重新选择只包含一个物件的资料。", { preserveObjectTarget: true });
          return { ok: false, status: "failed", error: "object_reader_ambiguous_subject" };
        }
        if (persisted?.target?.status === "failed") {
          const errorCode = persisted.target.errorCode === "object_reader_no_readable_fields"
            ? "object_reader_no_readable_fields"
            : "object_import_no_supported_fields";
          await markFailed(input, errorCode, "资料中没有可填写的受支持内容，案件资料未更新。请使用受支持的物件或租赁格式后重新选择资料。");
          return { ok: false, status: "failed", error: errorCode };
        }
      } else if (inputExtraction) {
        const candidates = await persistObjectImportJobExtraction({ job, ...input, fields: inputExtraction.fields });
        if (candidates && !candidates.some((candidate) => Boolean(candidate.candidateValue?.trim()) && candidate.provenance.uncertainty !== "not_found")) {
          const identityNoFields = Boolean(objectTarget && isStandaloneCustomerTarget(objectTarget));
          const error = identityNoFields ? "identity_no_supported_fields" : "object_import_no_supported_fields";
          const summary = identityNoFields
            ? "未能从这份身份证明资料读取可用于客户记录的现有字段，正式客户资料未更新。请确认上传受支持的身份证明资料。"
            : "资料中没有可填写的受支持内容，案件资料未更新。请使用受支持的物件或租赁格式后重新选择资料。";
          await markFailed(input, error, summary);
          return { ok: false, status: "failed", error };
        }
      }
      const persistedTarget = await getObjectImportTargetByJob({ tenantId: input.tenantId, userId: input.userId, importJobId: job.id });
      if (persistedTarget?.status === "needs_review") {
        if (await standaloneCustomerAutoSaveAllowed({ tenantId: input.tenantId, userId: input.userId, target: persistedTarget })) {
          await autoSaveObjectImportCandidates({ tenantId: input.tenantId, userId: input.userId, targetId: persistedTarget.id });
        }
      }
    }
    const mappedJob = await updateImportJobMapping({
      tenantId: input.tenantId,
      userId: input.userId,
      jobId: input.jobId,
      mappingJson: {},
      notes: JSON.stringify(payload),
      status: "mapped",
    });
    if (!mappedJob) throw new Error("identity_import_job_not_found_after_processing");
    await addAuditLog({
      tenantId: input.tenantId,
      userId: input.userId,
      action: "identity_document_extraction_created",
      targetType: "import_job",
      targetId: input.jobId,
      message: `本人確認資料の読み取り完了: ${job.title}`,
      context: {
        documentType: objectReader?.documentType ?? inputExtraction?.documentType,
        fieldCount: objectReader?.candidates.length ?? inputExtraction?.fields.length ?? 0,
        extractionStatus: inputExtraction?.extractionStatus ?? "recognized",
        fileCount: readableSources.length,
      },
    });
    return {
      ok: true,
      status: "mapped",
      fieldCount: objectReader?.candidates.length ?? inputExtraction?.fields.length ?? 0,
      documentType: objectReader?.documentType ?? inputExtraction?.documentType ?? "unknown_property_document",
      documentTypeLabel: objectReader ? "物件・賃貸资料" : inputExtraction?.documentTypeLabel ?? "本人確認資料",
      fingerprintConfidence: inputExtraction?.fingerprintConfidence ?? 1,
    };
  } catch (error) {
    if (error instanceof ProductionReadinessError) {
      await markFailed(input, error.code, "资料读取服务尚未就绪，请联系管理员。");
      throw error;
    }
    if (error instanceof RemoteDocumentReaderError) {
      await markFailed(input, `remote_document_reader_${error.code}`, "远程资料读取失败，请稍后重试或改为手动录入。");
      return { ok: false, status: "failed", error: "identity_extraction_failed" };
    }
    await markFailed(
      input,
      "identity_extraction_failed",
      "文件已接收，但无法识别其中的身份资料。请确认图片或 PDF 清晰可读。",
    );
    return { ok: false, status: "failed", error: "identity_extraction_failed" };
  }
}

function parsePayload(value: string | undefined): IdentityImportPayload | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Partial<IdentityImportPayload>;
    return parsed.kind === "input_file_extraction" && (parsed.inputExtraction || parsed.objectReader)
      ? (parsed as IdentityImportPayload)
      : null;
  } catch {
    return null;
  }
}

function parseQueuedMetadata(value: string | undefined): { targetCaseId?: string } {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value) as { targetCaseId?: unknown };
    return typeof parsed.targetCaseId === "string" && parsed.targetCaseId.trim()
      ? { targetCaseId: parsed.targetCaseId.trim() }
      : {};
  } catch {
    return {};
  }
}

async function markFailed(
  input: { tenantId: string; userId: string; jobId: string },
  errorCode: string,
  errorSummary: string,
  options: { preserveObjectTarget?: boolean } = {},
) {
  await updateImportJobExecution({
    tenantId: input.tenantId,
    userId: input.userId,
    jobId: input.jobId,
    status: "failed",
    errorCode,
    errorSummary,
  });
  if (!options.preserveObjectTarget) await markObjectImportJobFailed(input, errorCode, errorSummary);
  await addAuditLog({
    tenantId: input.tenantId,
    userId: input.userId,
    action: "identity_document_extraction_failed",
    targetType: "import_job",
    targetId: input.jobId,
    message: "本人確認資料の読み取りに失敗しました",
    context: { errorCode },
  });
}
