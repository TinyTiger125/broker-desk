import { AiResponseError, AiRuntimeUnavailableError, createAiResponse } from "@/lib/ai/responses-client";
import { resolveAiRuntimeConfig, resolveAiTaskRoute } from "@/lib/ai/model-routing";
import { PDFDocument } from "pdf-lib";
import { logOperationalEvent } from "@/lib/operational-logging";
import {
  ObjectReaderContractError,
  normalizeObjectReaderPageIndex,
  parseObjectReaderResponse,
  OBJECT_READER_MAX_PAGES,
  OBJECT_READER_LEGACY_MAX_CANDIDATES,
  OBJECT_READER_SPARSE_MAX_CANDIDATES,
  PROPERTY_BUSINESS_FIELD_KEYS,
  PROPERTY_BUSINESS_FIELD_PROMPT,
  type ObjectReaderMode,
  type PropertyDocumentType,
  type ObjectReaderResponse,
} from "@/lib/object-reader-contract";

// Keep existing queue callers within their own shorter execution limits.
const OBJECT_READER_TIMEOUT_MS = 50_000;
// Interactive property reads explicitly opt into the longer page budget.
const ENTRY_PROPERTY_READER_TIMEOUT_MS = 240_000;
export const ENTRY_PROPERTY_READER_BUDGET_MS = 270_000;
// The reader returns only source lines that support a proposed candidate. It
// does not need a second transcription of every page or one `not_found`
// object for every catalog row. Keep the ceiling high enough for a dense
// important-matters document, while the sparse evidence contract keeps the
// normal response materially smaller.
const OBJECT_READER_MAX_OUTPUT_TOKENS = 12_000;

export type ObjectReaderDiagnostics = {
  requestId?: string;
  fileIndex?: number;
};
export const OBJECT_READER_FIELD_KEYS = [
  "property.furigana", "property.name", "property.roomNumber", "property.postalCode", "property.address", "property.usage",
  "lease.contractType", "lease.contractStartDate", "lease.contractEndDate", "lease.moveInDate", "lease.rent",
  "lease.commonFee", "lease.parkingFee", "lease.waterTownFee", "lease.otherMonthlyFee", "lease.monthlyRentTotal",
  "lease.deposit", "lease.keyMoney", "lease.insuranceFee", "lease.keyExchangeFee", "lease.cancellationDeduction",
  "lease.initialCostTotal", "lease.paymentMethod", "lease.rentPaymentDay",
  "property.area", "property.sizeSqm", "property.listingPrice", "property.listingRent", "property.listingCommonFee",
  "property.managementFee", "property.repairFee", "property.notes",
  ...PROPERTY_BUSINESS_FIELD_KEYS,
] as const;

export const OBJECT_READER_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    documentType: { type: "string", enum: ["registry", "important_matters", "sale_contract", "seller_disclosure", "property_lease_document", "unknown_property_document"] },
    pages: {
      type: "array",
      items: {
        type: "object", additionalProperties: false,
        properties: { pageNumber: { type: "integer", minimum: 1 }, lines: { type: "array", items: { type: "string" } } },
        required: ["pageNumber", "lines"],
      },
    },
    candidates: {
      type: "array",
      items: {
        type: "object", additionalProperties: false,
        properties: {
          fieldKey: { type: "string", enum: [...OBJECT_READER_FIELD_KEYS] },
          value: { type: "string" }, pageNumber: { type: "integer", minimum: 0 }, sourceText: { type: "string" },
          uncertainty: { type: "string", enum: ["clear", "unclear", "conflict", "not_found"] },
          subjectKey: { type: "string", minLength: 1, maxLength: 100 }, subjectLabel: { type: "string", minLength: 1, maxLength: 100 },
          sourceLocation: {
            type: ["object", "null"], additionalProperties: false,
            properties: {
              lineIndex: { type: ["integer", "null"], minimum: 0 }, x: { type: ["number", "null"], minimum: 0 }, y: { type: ["number", "null"], minimum: 0 },
              width: { type: ["number", "null"], minimum: 0 }, height: { type: ["number", "null"], minimum: 0 },
            },
            required: ["lineIndex", "x", "y", "width", "height"],
          },
        },
        required: ["fieldKey", "value", "pageNumber", "sourceText", "uncertainty", "subjectKey", "subjectLabel", "sourceLocation"],
      },
    },
  },
  required: ["documentType", "pages", "candidates"],
} satisfies Record<string, unknown>;

function mimeTypeForFilename(filename: string) {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  throw new ObjectReaderContractError("unsupported object document mime type");
}

async function completePdfPageIndex(value: unknown, buffer: Buffer): Promise<unknown> {
  if (!value || typeof value !== "object" || !Array.isArray((value as { pages?: unknown }).pages)) return value;
  let pageCount: number;
  try {
    pageCount = (await PDFDocument.load(buffer, { ignoreEncryption: true })).getPageCount();
  } catch {
    return value;
  }
  return Number.isInteger(pageCount) && pageCount >= 1 && pageCount <= 64
    ? normalizeObjectReaderPageIndex(value, pageCount)
    : value;
}

export function buildOpenAiObjectReaderInput(
  buffer: Buffer,
  filename: string,
  documentType: PropertyDocumentType = "unknown_property_document",
  mode: ObjectReaderMode = "legacy",
) {
  const mimeType = mimeTypeForFilename(filename);
  const dataUrl = `data:${mimeType};base64,${buffer.toString("base64")}`;
  const evidenceInstructions = mode === "sparse_evidence"
    ? [
      "Do not guess. Omit an absent, unreadable, or unmapped field entirely; do not emit one not_found candidate per catalog row. Never emit clear or unclear with an empty value.",
      "Use a real original page number (1 or greater) for every visible candidate. The server fills the complete page index after the response, so do not emit blank pages merely to enumerate the document.",
      "The pages array is a sparse evidence index, not a transcription. Include only pages and exact source lines needed by at least one clear, unclear, or conflict candidate, and include each identical evidence line once. For every such candidate, copy sourceText character-for-character from one line in the cited page's lines array; do not paraphrase, normalize whitespace, synthesize labels, or cite a line that is not present. If you cannot copy an exact line excerpt, omit that candidate.",
      "Preserve visible checkbox and option state exactly: distinguish checked yes, checked no, unmarked, not-applicable and ambiguous marks when the source supports that distinction. Never infer a no from an unmarked or unreadable box; use unclear/conflict or omit the candidate when the state cannot be established.",
    ]
    : [
      "Do not guess. For an absent field, emit value=\"\", sourceText=\"\", uncertainty=not_found. Never emit clear or unclear with an empty value.",
      "Use pageNumber=0 for not_found candidates because they have no source page; use a real original page number (1 or greater) for every visible candidate.",
      "The pages array is the only evidence index. For every clear, unclear, or conflict candidate, copy sourceText character-for-character from one line in the cited page's lines array; do not paraphrase, normalize whitespace, synthesize labels, or cite a line that is not present. If you cannot copy an exact line excerpt, emit not_found.",
    ];
  const instructions = [
    `Read this Japanese property document as an assistive extraction step. The uploaded source category is ${documentType}.`,
    "Return only the requested structured schema and never write business facts.",
    `For the 211-row 重要事項説明書 business catalog, use the exact canonical c3_* key shown below when a source fact matches one of those rows. The catalog is: ${PROPERTY_BUSINESS_FIELD_PROMPT}.`,
    "The legacy property.* keys remain accepted for compatibility with older reader outputs; do not substitute a legacy key when a matching c3_* key is available.",
    "Use only keys explicitly enumerated in the schema (legacy property-profile keys, c3_* catalog keys, and lease.* case keys). Do not invent document-derived fields, and do not put unmapped clauses into property.notes.",
    "Keep property profile fields (name, furigana, region, address, room, postal code, usage, size, listing price and existing fee fields) separate from existing lease terms.",
    "Use one stable subjectKey for the same visible object across pages; when multiple objects appear, use different keys.",
    "When the source presents one unique unit together with the building or land that contains and contextualizes that unit, use one shared subjectKey for that unit and its containing building/land context; preserve each fact's original source wording and do not merge genuinely independent units.",
    "Never map a whole-building total area or a parcel area to the unit's property.sizeSqm. Only map property.sizeSqm from the unique unit or exclusive-area basis; keep other area bases as source evidence without inventing a field. If the source clearly describes two or more independent units or objects, keep separate subjectKeys and leave attribution ambiguous so automatic mapping is blocked.",
    "subjectLabel must identify the visible object as 物件, 物件1, property, or building; lease terms for that object must reuse its subjectKey.",
    ...evidenceInstructions,
    "Only propose property.listingPrice when the source clearly identifies a property price; it is still a review candidate and must not be treated as proof of a contract price or payment. For property.sizeSqm, preserve the source basis in source evidence and mark candidates unclear or conflict when the basis is not explicit; never silently choose between area bases.",
    "Facts without a matching existing key remain in the original source document. Do not create registry, transaction, disclosure, structure, parcel, date, or area-basis fields.",
    "When the source visibly gives a page region, include sourceLocation; otherwise set sourceLocation to null. Preserve conflicts as separate candidates with uncertainty=conflict rather than choosing one silently.",
    "All results remain human-reviewable suggestions and must not overwrite existing saved case facts.",
  ].join(" ");
  return [{
    role: "user",
    content: [
      { type: "input_text", text: instructions },
      mimeType === "application/pdf"
        ? { type: "input_file", filename, file_data: dataUrl, detail: "high" }
        : { type: "input_image", image_url: dataUrl, detail: "high" },
    ],
  }];
}

export async function readObjectDocumentWithOpenAi(input: { buffer: Buffer; filename: string; documentType?: PropertyDocumentType; signal?: AbortSignal; diagnostics?: ObjectReaderDiagnostics; mode?: ObjectReaderMode; deadlineAt?: number }): Promise<ObjectReaderResponse> {
  // The entry action shares one absolute deadline across its sequential files.
  // Never start a provider call after that budget has already expired.
  const timeoutMs = input.deadlineAt === undefined
    ? OBJECT_READER_TIMEOUT_MS
    : Math.min(ENTRY_PROPERTY_READER_TIMEOUT_MS, input.deadlineAt - Date.now());
  if (timeoutMs <= 0) throw new ObjectReaderContractError("timeout");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const signal = input.signal ? AbortSignal.any([input.signal, controller.signal]) : controller.signal;
  const startedAt = Date.now();
  const diagnostics = input.diagnostics;
  const baseDetail = {
    ...(diagnostics?.fileIndex === undefined ? {} : { fileIndex: diagnostics.fileIndex }),
    documentType: input.documentType ?? "unknown_property_document",
    sourceBytes: input.buffer.byteLength,
  };
  logOperationalEvent({ event: "property_reader_started", requestId: diagnostics?.requestId, detail: baseDetail });
  try {
    // Reject an oversized PDF before the paid provider call. The response
    // parser remains defensive, but it must never be the first page bound.
    if (mimeTypeForFilename(input.filename) === "application/pdf") {
      let pageCount: number;
      try {
        pageCount = (await PDFDocument.load(input.buffer, { ignoreEncryption: true })).getPageCount();
      } catch {
        logOperationalEvent({ event: "property_reader_pdf_rejected", requestId: diagnostics?.requestId, outcome: "failed", detail: { ...baseDetail, failureStage: "pdf_parse", failureCode: "invalid_pdf" } });
        throw new ObjectReaderContractError("invalid_pdf");
      }
      logOperationalEvent({ event: "property_reader_pdf_validated", requestId: diagnostics?.requestId, outcome: "accepted", detail: { ...baseDetail, pageCount } });
      if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > OBJECT_READER_MAX_PAGES) {
        logOperationalEvent({ event: "property_reader_pdf_rejected", requestId: diagnostics?.requestId, outcome: "failed", detail: { ...baseDetail, pageCount, failureStage: "pdf_page_limit" } });
        throw new ObjectReaderContractError("too many pages");
      }
    }
    const aiConfig = resolveAiRuntimeConfig();
    const route = resolveAiTaskRoute("property_lease_document_extraction_assist", aiConfig);
    const mode = input.mode ?? "legacy";
    const readerInput = buildOpenAiObjectReaderInput(input.buffer, input.filename, input.documentType, mode);
    const inputBytes = Buffer.byteLength(JSON.stringify(readerInput));
    logOperationalEvent({
      event: "property_reader_provider_started",
      requestId: diagnostics?.requestId,
      detail: {
        ...baseDetail,
        inputBytes,
        aiEnabled: aiConfig.enabled,
        hasApiKey: aiConfig.hasApiKey,
        ...(aiConfig.disabledReason ? { disabledReason: aiConfig.disabledReason } : {}),
        model: route.model,
        maxOutputTokens: OBJECT_READER_MAX_OUTPUT_TOKENS,
        ...(mode === "sparse_evidence" ? { outputMode: "sparse_evidence" } : {}),
      },
    });
    let response;
    try {
      response = await createAiResponse<ObjectReaderResponse>({
        taskId: "property_lease_document_extraction_assist",
        input: readerInput,
        jsonSchema: { name: "property_lease_reader", schema: OBJECT_READER_SCHEMA, strict: true },
        maxOutputTokens: OBJECT_READER_MAX_OUTPUT_TOKENS,
        metadata: { brokerDeskReaderVersion: mode === "sparse_evidence" ? "openai_object_v2_sparse_evidence" : "openai_object_v1" },
      }, { signal });
      logOperationalEvent({
        event: "property_reader_provider_completed",
        requestId: diagnostics?.requestId,
        outcome: "ready",
        detail: {
          durationMs: Date.now() - startedAt,
          outputChars: response.outputText.length,
          parsed: Boolean(response.parsed),
          model: response.model,
        },
      });
    } catch (error) {
      const failureCode = error instanceof AiResponseError
        ? `openai_http_${error.status}`
        : error instanceof AiRuntimeUnavailableError
          ? error.reason ?? "ai_runtime_unavailable"
          : error instanceof DOMException && error.name === "AbortError"
            ? "timeout"
            : error instanceof SyntaxError
              ? "structured_output_invalid"
              : "request_failed";
      logOperationalEvent({ event: "property_reader_provider_failed", requestId: diagnostics?.requestId, outcome: "failed", detail: { durationMs: Date.now() - startedAt, failureStage: "provider_request_or_response", failureCode } });
      throw error;
    }
    let parsed;
    try {
      parsed = parseObjectReaderResponse(await completePdfPageIndex(response.parsed, input.buffer), {
        maxCandidates: mode === "sparse_evidence" ? OBJECT_READER_SPARSE_MAX_CANDIDATES : OBJECT_READER_LEGACY_MAX_CANDIDATES,
      });
      logOperationalEvent({ event: "property_reader_output_accepted", requestId: diagnostics?.requestId, outcome: "ready", detail: { durationMs: Date.now() - startedAt, pageCount: parsed.pages.length, candidateCount: parsed.candidates.length } });
    } catch (error) {
      const failureCode = error instanceof ObjectReaderContractError ? error.reason : "invalid_object_reader_response";
      logOperationalEvent({ event: "property_reader_output_rejected", requestId: diagnostics?.requestId, outcome: "failed", detail: { durationMs: Date.now() - startedAt, failureStage: "structured_output_validation", failureCode } });
      throw error;
    }
    const raw = response.raw && typeof response.raw === "object" ? response.raw as Record<string, unknown> : {};
    const usage = raw.usage && typeof raw.usage === "object" ? raw.usage as Record<string, unknown> : undefined;
    return {
      ...parsed,
      processingMetadata: {
        provider: "openai_responses",
        model: response.model,
        taskId: response.taskId,
        reasoningEffort: response.reasoningEffort,
        ...(usage ? { usage } : {}),
      },
    };
  } catch (error) {
    if (error instanceof ObjectReaderContractError) {
      logOperationalEvent({ event: "property_reader_failed", requestId: diagnostics?.requestId, outcome: "failed", detail: { durationMs: Date.now() - startedAt, failureStage: "reader", failureCode: error.reason } });
      throw error;
    }
    if (error instanceof AiResponseError) throw new ObjectReaderContractError(`openai_http_${error.status}`);
    if (error instanceof AiRuntimeUnavailableError) throw new ObjectReaderContractError(error.reason ?? "ai_runtime_unavailable");
    if (error instanceof DOMException && error.name === "AbortError") throw new ObjectReaderContractError("timeout");
    throw new ObjectReaderContractError(error instanceof SyntaxError ? "structured_output_invalid" : "request_failed");
  } finally {
    clearTimeout(timer);
  }
}
