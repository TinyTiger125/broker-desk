export type EntryPreviewReadStatus = "complete" | "partial" | "failed" | "empty";

export type EntryPreviewFileDiagnostics = {
  fileName: string;
  status: EntryPreviewReadStatus;
  totalPages?: number;
  readablePages: number[];
  failedPages: number[];
  emptyPages: number[];
  errorCode?: string;
};

export type EntryPreviewReadDiagnostics = {
  status: EntryPreviewReadStatus;
  totalPages: number;
  readablePages: number[];
  failedPages: number[];
  emptyPages: number[];
  files: EntryPreviewFileDiagnostics[];
};

type PageResult = {
  pageNumber: number;
  status: "readable" | "failed" | "empty";
  errorCode?: string;
};

function positivePage(value: unknown): number | undefined {
  const page = typeof value === "number" ? value : Number(value);
  return Number.isInteger(page) && page > 0 ? page : undefined;
}

function uniquePages(pages: readonly number[]): number[] {
  return [...new Set(pages.filter((page) => Number.isInteger(page) && page > 0))].sort((a, b) => a - b);
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function pageResultsFromDiagnostics(raw: unknown): { results: PageResult[]; totalPages?: number; errorCode?: string; status?: EntryPreviewReadStatus; hasPageEvidence: boolean } {
  const root = record(raw);
  if (!root) return { results: [], hasPageEvidence: false };
  const runtime = record(root.runtime_diagnostics);
  const r6 = record(root.r6) ?? record(root.read_diagnostics) ?? record(runtime?.r6) ?? root;
  // The fixed R6 reader emits `page_read_statuses` at the diagnostics root.
  // Keep the more compact pageResults spellings for local adapters, but never
  // infer a failed or blank page from an absent candidate list.
  const rawResults = Array.isArray(root.page_read_statuses)
    ? root.page_read_statuses
    : Array.isArray(root.pageReadStatuses)
      ? root.pageReadStatuses
      : Array.isArray(r6.pageResults)
        ? r6.pageResults
        : Array.isArray(r6.page_results)
          ? r6.page_results
          : [];
  const results: PageResult[] = rawResults.flatMap((item) => {
    const row = record(item);
    const pageNumber = positivePage(row?.pageNumber ?? row?.page ?? row?.page_number);
    if (!row || !pageNumber) return [];
    const rawStatus = String(row.status ?? row.result ?? "").toLowerCase();
    const status: PageResult["status"] = rawStatus === "failed" || rawStatus === "error" || rawStatus === "unreadable"
      || rawStatus === "render_failed" || rawStatus === "unresolved" || rawStatus === "image_nonempty_ocr_failed"
      || rawStatus === "ocr_success_no_text"
      ? "failed"
      : rawStatus === "empty" || rawStatus === "blank" || rawStatus === "no_content" || rawStatus === "physical_white"
        ? "empty"
        : "readable";
    const errorCode = typeof row.errorCode === "string"
      ? row.errorCode
      : typeof row.error_code === "string"
        ? row.error_code
        : rawStatus === "image_nonempty_ocr_failed"
          ? "image_nonempty_ocr_failed"
          : rawStatus === "render_failed" || rawStatus === "unresolved"
            ? rawStatus
            : undefined;
    return [{ pageNumber, status, ...(errorCode ? { errorCode } : {}) }];
  });
  const failed = [r6.failedPages, r6.failed_pages].find(Array.isArray);
  const empty = [r6.emptyPages, r6.empty_pages].find(Array.isArray);
  for (const page of (failed ?? [])) {
    const pageNumber = positivePage(page);
    if (pageNumber && !results.some((item) => item.pageNumber === pageNumber)) results.push({ pageNumber, status: "failed" });
  }
  for (const page of (empty ?? [])) {
    const pageNumber = positivePage(page);
    if (pageNumber && !results.some((item) => item.pageNumber === pageNumber)) results.push({ pageNumber, status: "empty" });
  }
  const rawPageCount = r6.totalPages ?? r6.total_pages ?? root.totalPages ?? root.total_pages ?? root.pages;
  const totalPages = positivePage(rawPageCount)
    ?? (Array.isArray(rawPageCount) && rawPageCount.length > 0 ? rawPageCount.length : undefined)
    ?? (results.length > 0 ? Math.max(...results.map((item) => item.pageNumber)) : undefined);
  const statusValue = String(r6.status ?? root.status ?? "").toLowerCase();
  const status = ["complete", "partial", "failed", "empty"].includes(statusValue) ? statusValue as EntryPreviewReadStatus : undefined;
  const errorCode = typeof r6.errorCode === "string" ? r6.errorCode : typeof r6.error_code === "string" ? r6.error_code : results.find((item) => item.errorCode)?.errorCode;
  return {
    results,
    ...(totalPages ? { totalPages } : {}),
    ...(errorCode ? { errorCode } : {}),
    ...(status ? { status } : {}),
    hasPageEvidence: results.length > 0 || Boolean(failed || empty),
  };
}

function deriveStatus(totalPages: number, readablePages: readonly number[], failedPages: readonly number[], emptyPages: readonly number[], explicit: EntryPreviewReadStatus | undefined, hasPageEvidence: boolean): EntryPreviewReadStatus {
  if (failedPages.length > 0) return readablePages.length > 0 ? "partial" : "failed";
  // A real white page is not a read failure. A file containing both readable
  // and physical-white pages is complete; only an explicitly observed file
  // whose every observed page is white may be classified as empty.
  if (hasPageEvidence && readablePages.length > 0) return "complete";
  if (hasPageEvidence && emptyPages.length > 0 && readablePages.length === 0 && (totalPages <= 0 || emptyPages.length === totalPages)) return "empty";
  // An explicit failure/partial status is authoritative even when a reader
  // did not provide per-page rows. An explicit empty status without page
  // evidence is not enough to infer a blank document.
  if (explicit === "failed" || explicit === "partial" || explicit === "complete") return explicit;
  return "complete";
}

export function summarizeEntryReaderPages(input: {
  fileName: string;
  pages?: readonly { pageNumber: number; lines: readonly string[] }[];
  candidates?: readonly { pageNumber?: number }[];
  diagnostics?: unknown;
  failureCode?: string;
}): EntryPreviewFileDiagnostics {
  const fromDiagnostics = pageResultsFromDiagnostics(input.diagnostics);
  const sourcePages = (input.pages ?? []).map((page) => positivePage(page.pageNumber)).filter((page): page is number => page !== undefined);
  const candidatePages = (input.candidates ?? []).map((candidate) => positivePage(candidate.pageNumber)).filter((page): page is number => page !== undefined);
  const explicitResults = fromDiagnostics.results;
  const totalPages = fromDiagnostics.totalPages ?? (sourcePages.length > 0 ? Math.max(...sourcePages) : undefined);
  const readablePages = uniquePages(explicitResults.filter((page) => page.status === "readable").map((page) => page.pageNumber));
  const failedPages = uniquePages(explicitResults.filter((page) => page.status === "failed").map((page) => page.pageNumber));
  const emptyPages = uniquePages(explicitResults.filter((page) => page.status === "empty").map((page) => page.pageNumber));
  // Once R6 emits page statuses, those statuses are authoritative. In
  // particular, a candidate attached to a failed page must not make that page
  // look readable. Candidate-page fallback is retained only for the legacy
  // reader path that supplied no page diagnostics at all.
  const fallbackReadablePages = fromDiagnostics.hasPageEvidence ? readablePages : uniquePages(candidatePages);
  const status = input.failureCode
    ? "failed"
    : deriveStatus(totalPages ?? 0, fallbackReadablePages, failedPages, emptyPages, fromDiagnostics.status, fromDiagnostics.hasPageEvidence);
  return {
    fileName: input.fileName,
    status,
    ...(totalPages ? { totalPages } : {}),
    readablePages: fallbackReadablePages,
    failedPages,
    emptyPages,
    ...(input.failureCode ? { errorCode: input.failureCode } : fromDiagnostics.errorCode ? { errorCode: fromDiagnostics.errorCode } : {}),
  };
}

/** Keep candidates only when their page is explicitly readable under R6. */
export function filterEntryReaderFieldsByDiagnostics<T extends { pageNumber?: number }>(fields: readonly T[], diagnostics: EntryPreviewFileDiagnostics | undefined): T[] {
  if (!diagnostics) return [...fields];
  const hasNonReadableEvidence = diagnostics.failedPages.length > 0
    || diagnostics.emptyPages.length > 0
    || diagnostics.status === "failed"
    || diagnostics.status === "partial"
    || diagnostics.status === "empty";
  if (!hasNonReadableEvidence) return [...fields];
  const readablePages = new Set(diagnostics.readablePages);
  if (readablePages.size === 0) return [];
  return fields.filter((field) => field.pageNumber !== undefined && readablePages.has(field.pageNumber));
}

export function isReusableEntryReaderCache(diagnostics: EntryPreviewFileDiagnostics): boolean {
  return diagnostics.status !== "failed" && diagnostics.status !== "partial" && diagnostics.failedPages.length === 0;
}

export function aggregateEntryReaderDiagnostics(files: readonly EntryPreviewFileDiagnostics[]): EntryPreviewReadDiagnostics | undefined {
  if (!files.length) return undefined;
  const statuses = files.map((file) => file.status);
  const status: EntryPreviewReadStatus = statuses.includes("partial") || (statuses.includes("complete") && statuses.includes("failed"))
    ? "partial"
    : statuses.includes("failed")
      ? "failed"
      : statuses.includes("empty") && !statuses.includes("complete")
        ? "empty"
        : "complete";
  return {
    status,
    totalPages: files.reduce((sum, file) => sum + (file.totalPages ?? 0), 0),
    readablePages: uniquePages(files.flatMap((file) => file.readablePages)),
    failedPages: uniquePages(files.flatMap((file) => file.failedPages)),
    emptyPages: uniquePages(files.flatMap((file) => file.emptyPages)),
    files: [...files],
  };
}
