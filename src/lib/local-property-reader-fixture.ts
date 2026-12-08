import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { summarizeEntryReaderPages, type EntryPreviewFileDiagnostics } from "@/lib/entry-preview-diagnostics";

export type LocalReaderCandidate = {
  fieldKey: string;
  value: string;
  uncertainty: "clear" | "unclear";
  pageNumber: number;
  sourceText: string;
  subjectKey?: string;
  subjectLabel?: string;
  land_row_id?: string;
};

/**
 * A local reader is opt-in and receives the exact bytes selected for this
 * request.  The normal provider path is unchanged unless the developer has
 * explicitly set both BROKER_DESK_LOCAL_RUNTIME=1 and
 * BROKER_DESK_LOCAL_READER_COMMAND.  The command is executed without a shell,
 * and receives the temporary PDF path through {pdf} or
 * BROKER_DESK_LOCAL_READER_INPUT.  Its JSON output is either an array of
 * candidates or { fields, diagnostics, pages }.
 *
 * No fixture, customer document, answer table, machine path, or sidecar is
 * bundled with the application.  This adapter is intentionally generic so a
 * local QA runner can supply a reader executable without changing product
 * code or making the local reader available to ordinary users.
 */
export function localPropertyReaderFixture(buffer: Buffer, filename: string): LocalReaderCandidate[] | null {
  return localPropertyReaderFixtureWithDiagnostics(buffer, filename)?.fields ?? null;
}

export function localPropertyReaderFixtureWithDiagnostics(
  buffer: Buffer,
  filename: string,
): { fields: LocalReaderCandidate[]; diagnostics?: EntryPreviewFileDiagnostics } | null {
  if (process.env.BROKER_DESK_LOCAL_RUNTIME !== "1") return null;
  const command = process.env.BROKER_DESK_LOCAL_READER_COMMAND?.trim();
  if (!command) return null;

  const tempRoot = mkdtempSync(join(tmpdir(), "broker-desk-reader-"));
  const pdfPath = join(tempRoot, "input.pdf");
  const outputPath = join(tempRoot, "result.json");
  writeFileSync(pdfPath, buffer, { mode: 0o600 });
  try {
    const configuredArgs = process.env.BROKER_DESK_LOCAL_READER_ARGS;
    let args: string[];
    if (configuredArgs) {
      const parsed = JSON.parse(configuredArgs) as unknown;
      if (!Array.isArray(parsed) || parsed.some((item) => typeof item !== "string")) {
        throw new Error("BROKER_DESK_LOCAL_READER_ARGS must be a JSON string array");
      }
      args = parsed as string[];
    } else {
      args = ["--pdf", "{pdf}"];
    }
    args = args.map((arg) => arg
      .replaceAll("{pdf}", pdfPath)
      .replaceAll("{output}", outputPath)
      .replaceAll("{filename}", filename));
    const stdout = execFileSync(command, args, {
      cwd: process.env.BROKER_DESK_LOCAL_READER_CWD || process.cwd(),
      encoding: "utf8",
      timeout: Number(process.env.BROKER_DESK_LOCAL_READER_TIMEOUT_MS || 55_000),
      maxBuffer: 8 * 1024 * 1024,
      env: {
        ...process.env,
        BROKER_DESK_LOCAL_READER_INPUT: pdfPath,
        BROKER_DESK_LOCAL_READER_OUTPUT: outputPath,
        BROKER_DESK_LOCAL_READER_FILENAME: filename,
      },
    });
    const rawJson = existsSync(outputPath) ? readFileSync(outputPath, "utf8") : stdout;
    const payload = JSON.parse(rawJson) as unknown;
    const record = payload && typeof payload === "object" && !Array.isArray(payload)
      ? payload as Record<string, unknown>
      : undefined;
    const rawFields = Array.isArray(payload)
      ? payload
      : Array.isArray(record?.fields)
        ? record.fields
        : Array.isArray(record?.candidates)
          ? record.candidates
          : [];
    const fields = rawFields.flatMap((item): LocalReaderCandidate[] => {
      if (!item || typeof item !== "object") return [];
      const row = item as Record<string, unknown>;
      const fieldKey = String(row.fieldKey ?? row.key ?? "").trim();
      const value = String(row.value ?? "").trim();
      const pageNumber = Number(row.pageNumber ?? row.page ?? row.page_number);
      if (!fieldKey || !value || !Number.isInteger(pageNumber) || pageNumber < 1) return [];
      const uncertainty = row.uncertainty === "clear" ? "clear" : "unclear";
      return [{
        fieldKey,
        value,
        uncertainty,
        pageNumber,
        sourceText: String(row.sourceText ?? row.source_text ?? "").trim(),
        ...(row.subjectKey ? { subjectKey: String(row.subjectKey) } : {}),
        ...(row.subjectLabel ? { subjectLabel: String(row.subjectLabel) } : {}),
        ...(row.land_row_id ? { land_row_id: String(row.land_row_id) } : {}),
      }];
    });
    const diagnostics = summarizeEntryReaderPages({
      fileName: filename,
      pages: Array.isArray(record?.pages) ? record.pages.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const row = item as Record<string, unknown>;
        const pageNumber = Number(row.pageNumber ?? row.page ?? row.page_number);
        return Number.isInteger(pageNumber) && pageNumber > 0 ? [{ pageNumber, lines: [] }] : [];
      }) : undefined,
      candidates: fields,
      diagnostics: record?.diagnostics ?? record?.runtime_diagnostics,
      failureCode: typeof record?.errorCode === "string" ? record.errorCode : undefined,
    });
    return { fields, diagnostics };
  } catch {
    return { fields: [], diagnostics: { fileName: filename, status: "failed", readablePages: [], failedPages: [], emptyPages: [], errorCode: "local_reader_failed" } };
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
}

/**
 * Keep only one clear value per field.  Physical-row identifiers are part of
 * the identity for land-area candidates, so equal values from two rows cannot
 * silently fill one single-value control.
 */
export function selectAutoReadablePredictionRows(
  rawPredictions: readonly Record<string, unknown>[],
): Record<string, unknown>[] {
  const byKey = new Map<string, Array<Record<string, unknown>>>();
  for (const row of rawPredictions) {
    const key = String(row.key ?? "").replace(/^businessFields\./, "").trim();
    const value = String(row.value ?? "").trim();
    if (!key || !value) continue;
    const rows = byKey.get(key) ?? [];
    rows.push(row);
    byKey.set(key, rows);
  }
  return [...byKey.entries()].flatMap(([key, rows]) => {
    const values = [...new Set(rows.map((row) => String(row.value ?? "").trim()).filter(Boolean))];
    if (values.length !== 1 || !rows.some((row) => row.uncertainty === "clear")) return [];
    if (key === "c3_027") {
      const rowIds = new Set(rows.map((row) => String(row.land_row_id ?? "").trim()).filter(Boolean));
      if (rowIds.size !== 1 || rows.some((row) => !String(row.land_row_id ?? "").trim())) return [];
    }
    return rows;
  });
}
