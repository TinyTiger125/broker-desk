#!/usr/bin/env node

/*
 * Offline bridge for the generic BROKER_DESK_LOCAL_READER_COMMAND adapter.
 *
 * This file deliberately contains no sample path, document value, expected
 * table, or network call. Every input dependency is supplied as an argument
 * or environment variable. The PDF is read once, keyed by its SHA-256, and
 * all generated files remain below the private runtime directory.
 */

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const argv = process.argv.slice(2);
function arg(name, envName) {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : process.env[envName];
}

const pdf = arg("--pdf", "BROKER_DESK_LOCAL_READER_INPUT");
const output = arg("--output", "BROKER_DESK_LOCAL_READER_OUTPUT");
const runtimeRoot = arg("--runtime-root", "BROKER_DESK_PORTABLE_READER_ROOT");
const readerRoot = arg("--reader-root", "BROKER_DESK_PORTABLE_READER_ROOT_PATH");
const catalog = arg("--catalog", "BROKER_DESK_PORTABLE_READER_CATALOG");
const semantics = arg("--semantics", "BROKER_DESK_PORTABLE_SEMANTICS");
const ruleTextRoot = arg("--ruletext-root", "BROKER_DESK_PORTABLE_RULETEXT_ROOT") ?? readerRoot;
const pdftotext = arg("--pdftotext", "BROKER_DESK_PORTABLE_PDFTOTEXT");
const python = arg("--python", "BROKER_DESK_PORTABLE_READER_PYTHON") ?? "python3";

const missing = [
  ["--pdf", pdf],
  ["--output", output],
  ["--runtime-root", runtimeRoot],
  ["--reader-root", readerRoot],
  ["--catalog", catalog],
  ["--semantics", semantics],
  ["--ruletext-root", ruleTextRoot],
  ["--pdftotext", pdftotext],
].filter(([, value]) => !value).map(([name]) => name);
if (missing.length) throw new Error(`missing explicit local arguments: ${missing.join(", ")}`);

function requireFile(path, label) {
  if (!existsSync(path)) throw new Error(`${label} does not exist: ${path}`);
  return path;
}

requireFile(pdf, "PDF");
requireFile(readerRoot, "reader root");
requireFile(catalog, "catalog");
requireFile(semantics, "semantics source");
requireFile(ruleTextRoot, "rule-text root");
requireFile(pdftotext, "pdftotext");

const input = readFileSync(pdf);
const inputSha256 = createHash("sha256").update(input).digest("hex");
const runRoot = join(runtimeRoot, inputSha256);
mkdirSync(runRoot, { recursive: true, mode: 0o700 });

const r4 = requireFile(join(readerRoot, "extract_r4_reader.py"), "R4 reader");
const native = requireFile(join(readerRoot, "r7_native.py"), "R7 native reader");
const text = requireFile(join(readerRoot, "r7_text.py"), "R7 text reader");
const option = requireFile(join(readerRoot, "r7_option.py"), "R7 option reader");
const road = requireFile(join(readerRoot, "r7_road.py"), "R7 road reader");
const roadNotes = requireFile(join(readerRoot, "r7_road_notes.py"), "R7 road-notes reader");
const ruleText = requireFile(join(ruleTextRoot, "pdf_ruletext_geometry.py"), "R8 rule-text reader");
const helper = join(readerRoot, "c3-local-extract");
requireFile(helper, "compiled OCR helper");

const sidecarDir = join(runRoot, ".r4-runtime-ocr");
const sidecar = join(sidecarDir, "independent-extraction.json");
const r4Out = join(runRoot, "predictions.json");
const r4Diag = join(runRoot, "diagnostics.json");
const roadsOut = join(runRoot, "road_rows.json");

function run(program, args, label) {
  try {
    execFileSync(program, args, {
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
      timeout: 300_000,
      stdio: "pipe",
    });
  } catch (error) {
    throw new Error(`${label} failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function readJson(path, fallback) {
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : fallback;
}

const diagnostics = {};
run(python, [
  r4,
  "--pdf", pdf,
  "--catalog", catalog,
  "--output", r4Out,
  "--diagnostics", r4Diag,
  "--coverage", join(runRoot, "coverage.json"),
  "--road-rows", roadsOut,
  "--section-fields", join(runRoot, "section_fields.json"),
  "--page-status", join(runRoot, "page_status.json"),
], "R4 reader");
Object.assign(diagnostics, readJson(r4Diag, {}));

const fields = [];
const subject = `r8-upload-${inputSha256.slice(0, 16)}`;

function pushPredictionRows(raw, subjectKey = subject, requireClear = false) {
  const rows = Array.isArray(raw)
    ? raw
    : Array.isArray(raw?.predictions) ? raw.predictions : [];
  const groups = new Map();
  for (const row of rows) {
    const key = String(row.key ?? row.fieldKey ?? "").replace(/^businessFields\./, "").trim();
    const value = String(row.value ?? "").trim();
    const page = Number(row.page ?? row.pageNumber ?? 0);
    const evidence = String(row.evidence ?? row.sourceText ?? "").trim();
    const uncertainty = String(row.uncertainty ?? "");
    if (!key || !value || !Number.isInteger(page) || page < 1 || !evidence) continue;
    if (requireClear && uncertainty !== "clear") continue;
    if (requireClear && row.confidence !== undefined && Number(row.confidence) < 0.9) continue;
    const group = groups.get(key) ?? [];
    group.push({ key, value, page, evidence, uncertainty });
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    if (new Set(group.map((row) => row.value)).size !== 1) continue;
    if (requireClear && !group.some((row) => row.uncertainty === "clear")) continue;
    for (const row of group) {
      fields.push({
        fieldKey: row.key,
        value: row.value,
        uncertainty: row.uncertainty === "clear" ? "clear" : "unclear",
        pageNumber: row.page,
        sourceText: row.evidence,
        subjectKey,
        subjectLabel: "物件",
      });
    }
  }
}

function pushR4RoadRows(raw) {
  const rows = Array.isArray(raw) ? raw : [];
  const fieldKeys = {
    "接道方向": "c3_077",
    "公・私道の別": "c3_078",
    "接面道路の種類": "c3_079",
    "幅員": "c3_080",
    "接道長さ": "c3_081",
    "接道の長さ": "c3_081",
    "指定番号（年月日）": "c3_082",
    "指定番号（第　号）": "c3_083",
    "道路中心線からの後退距離": "c3_084",
    "私道の変更・廃止": "c3_085",
  };
  for (const row of rows) {
    const rowId = String(row.road_row_id ?? row.row_id ?? "").trim();
    const page = Number(row.page ?? row.pageNumber ?? 0);
    const values = row.fields && typeof row.fields === "object" ? row.fields : {};
    if (!rowId || !Number.isInteger(page) || page < 1) continue;
    const entries = Object.entries(values);
    if (entries.length === 1 && typeof entries[0][1] === "string" && /側.*約[^\n]*m.*約[^\n]*m/u.test(entries[0][1])) continue;
    for (const [label, rawValue] of entries) {
      const key = fieldKeys[label];
      const value = typeof rawValue === "string"
        ? rawValue.trim()
        : rawValue && typeof rawValue === "object" ? String(rawValue.value ?? "").trim() : "";
      const evidence = rawValue && typeof rawValue === "object" ? String(rawValue.evidence ?? value).trim() : value;
      if (!key || !value || !evidence) continue;
      fields.push({ fieldKey: `roadRows.${rowId}.${key}`, value, uncertainty: "clear", pageNumber: page, sourceText: evidence, subjectKey: `road-${inputSha256.slice(0, 16)}`, subjectLabel: "物件" });
    }
  }
}

run(python, [native, "--catalog", catalog, "--pdf", pdf, "--source", sidecar, "--output", join(runRoot, "native.json"), "--diagnostics", join(runRoot, "native-diagnostics.json")], "R7 native reader");
run(python, [road, "--sidecar", sidecar, "--image-dir", sidecarDir, "--output", join(runRoot, "road.json")], "R7 road reader");
run(python, [roadNotes, "--sidecar", sidecar, "--image-dir", sidecarDir, "--catalog", catalog, "--pdf", pdf, "--output", join(runRoot, "road-notes.json"), "--diagnostics", join(runRoot, "road-notes-diagnostics.json")], "R7 road-notes reader");
run(python, [text, "--sidecar", sidecar, "--image-dir", sidecarDir, "--catalog", catalog, "--output", join(runRoot, "text.json"), "--diagnostics", join(runRoot, "text-diagnostics.json")], "R7 text reader");
run(python, [option, "--sidecar", sidecar, "--image-dir", sidecarDir, "--catalog", catalog, "--keys", "c3_109", "c3_124", "--output", join(runRoot, "option.json"), "--diagnostics", join(runRoot, "option-diagnostics.json")], "R7 option reader");
run(python, [ruleText, "--catalog", catalog, "--pdf", pdf, "--pdftotext", pdftotext, "--output", join(runRoot, "rule-text.json"), "--diagnostics", join(runRoot, "rule-text-diagnostics.json")], "R8 rule-text reader");

pushPredictionRows(readJson(r4Out, []), `r4-upload-${inputSha256.slice(0, 16)}`, true);
pushR4RoadRows(readJson(roadsOut, []));
pushPredictionRows(readJson(join(runRoot, "native.json"), []), subject, true);
pushPredictionRows(readJson(join(runRoot, "text.json"), []), subject, true);
pushPredictionRows(readJson(join(runRoot, "option.json"), []), subject, true);

const roadJson = readJson(join(runRoot, "road.json"), { rows: [] });
const noteJson = readJson(join(runRoot, "road-notes.json"), { rows: [] });
const roadKeys = { direction: "c3_077", kind: "c3_078", width: "c3_080", length: "c3_081", "接道方向": "c3_077", "公・私道の別": "c3_078", "幅員": "c3_080", "接道長さ": "c3_081", "接道の長さ": "c3_081", "接面道路の種類": "c3_079" };
for (const row of [...(roadJson.rows ?? []), ...(noteJson.rows ?? [])]) {
  const rowId = String(row.road_row_id ?? row.row_id ?? "").trim();
  const page = Number(row.page ?? row.pageNumber ?? 0);
  if (!rowId || page < 1) continue;
  for (const [label, raw] of Object.entries(row.fields ?? {})) {
    const value = typeof raw === "string" ? raw.trim() : String(raw?.value ?? "").trim();
    const evidence = typeof raw === "object" ? String(raw?.evidence ?? value).trim() : value;
    const key = roadKeys[label];
    if (key && value && evidence) fields.push({ fieldKey: `roadRows.${rowId}.${key}`, value, uncertainty: "clear", pageNumber: page, sourceText: evidence, subjectKey: `road-${inputSha256.slice(0, 16)}`, subjectLabel: "物件" });
  }
}

for (const row of readJson(join(runRoot, "rule-text.json"), [])) {
  const key = String(row.key ?? row.fieldKey ?? "").replace(/^businessFields\./, "").trim();
  const value = String(row.value ?? "").trim();
  const page = Number(row.page ?? row.pageNumber ?? 0);
  const evidence = String(row.evidence ?? row.sourceText ?? "").trim();
  if (!/^c3_18[123]$/.test(key) || !value || page < 1 || !evidence || row.uncertainty !== "clear") continue;
  const separator = value.indexOf("；");
  if (separator <= 0 || separator >= value.length - 1) continue;
  const printed = value.slice(0, separator).trim();
  const detail = value.slice(separator + 1).trim();
  fields.push({ fieldKey: key, value: printed === "有" ? "該当" : printed === "無" ? "非該当" : printed, uncertainty: "clear", pageNumber: page, sourceText: `${evidence} | 本文: ${detail}`, subjectKey: `rule-${inputSha256.slice(0, 16)}`, subjectLabel: "物件" });
  if (detail) fields.push({ fieldKey: `${key}__detail`, value: detail, uncertainty: "clear", pageNumber: page, sourceText: `${evidence} | 本文: ${detail}`, subjectKey: `rule-${inputSha256.slice(0, 16)}`, subjectLabel: "物件" });
}

function parseQuotedStrings(value) {
  return [...value.matchAll(/"((?:\\.|[^"\\])*)"/gu)].map((match) => JSON.parse(`"${match[1]}"`));
}

function loadMultiSelectSemantics(sourcePath, catalogPath) {
  const source = readFileSync(sourcePath, "utf8");
  const catalogText = readFileSync(catalogPath, "utf8");
  const arrays = new Map();
  for (const match of source.matchAll(/const\s+(\w+)\s*=\s*\[((?:.|\n)*?)\]\s+as\s+const/gu)) arrays.set(match[1], parseQuotedStrings(match[2]));
  const byRow = new Map();
  for (const line of source.split("\n")) {
    const entry = line.match(/^\s*(\d+):\s*\{(.*)\},\s*$/u);
    if (!entry || !/\bmultiple:\s*true\b/u.test(entry[2])) continue;
    const optionArray = entry[2].match(/options:\s*\[((?:.|\n)*?)\]/u);
    const optionRef = entry[2].match(/options:\s*([A-Za-z_]\w*)/u);
    const options = optionArray ? parseQuotedStrings(optionArray[1]) : optionRef ? arrays.get(optionRef[1]) ?? [] : [];
    if (options.length) byRow.set(Number(entry[1]), options);
  }
  const result = new Map();
  for (const [key, sourceRow] of [...catalogText.matchAll(/"key":\s*"(c3_\d+)"[\s\S]*?"sourceRow":\s*(\d+)/gu)].map((match) => [match[1], Number(match[2])])) {
    const options = byRow.get(sourceRow);
    if (options) result.set(key, options);
  }
  return result;
}

function compact(value) { return value.normalize("NFKC").replace(/[「」]/gu, "").replace(/\s+/gu, "").trim(); }
function splitTokens(value) {
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed) && parsed.every((item) => typeof item === "string")) return parsed.map((item) => item.trim()).filter(Boolean);
  } catch { /* legacy delimiter form */ }
  return value.split(/[、,，;；\n]+/u).map((item) => item.trim()).filter(Boolean);
}
function mapMultiSelectCandidates(inputFields, optionMap) {
  const output = [];
  for (const field of inputFields) {
    const options = optionMap.get(field.fieldKey);
    if (!options || field.fieldKey.endsWith("__detail")) { output.push(field); continue; }
    const selected = [];
    const unsupported = [];
    for (const token of splitTokens(field.value)) {
      const found = options.find((option) => compact(option) === compact(token) || compact(option).replace(/[（(].*$/u, "") === compact(token));
      if (found && !selected.includes(found)) selected.push(found);
      else if (!unsupported.includes(token)) unsupported.push(token);
    }
    const hasChecked = /[☑☒✓✔■]/u.test(String(field.sourceText ?? ""));
    if (field.uncertainty !== "clear" || !hasChecked) { output.push({ ...field, fieldKey: `${field.fieldKey}__detail` }); continue; }
    if (selected.length) output.push({ ...field, value: JSON.stringify(selected) });
    if (unsupported.length) output.push({ ...field, fieldKey: `${field.fieldKey}__detail`, value: unsupported.join("\n") });
  }
  return output;
}

const mappedFields = mapMultiSelectCandidates(fields, loadMultiSelectSemantics(semantics, catalog));
const pages = (diagnostics.page_read_statuses ?? []).map((row) => ({ pageNumber: Number(row.page ?? row.pageNumber), lines: [] })).filter((row) => row.pageNumber > 0);
mkdirSync(dirname(output), { recursive: true, mode: 0o700 });
writeFileSync(output, JSON.stringify({ fields: mappedFields, pages, diagnostics, inputSha256 }, null, 2) + "\n", { mode: 0o600 });
console.log(JSON.stringify({ inputSha256, pages: pages.length, candidates: mappedFields.length, output }));
