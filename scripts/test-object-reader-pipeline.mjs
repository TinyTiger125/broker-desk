import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const Module = require("module");
const typescript = require("typescript");
const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const originalResolve = Module._resolveFilename;
function resolveCandidate(value) { return [value, `${value}.ts`, `${value}.tsx`, `${value}.mjs`, `${value}.js`].find((candidate) => existsSync(candidate) && statSync(candidate).isFile()); }
Module._resolveFilename = function(request, parent, ...rest) {
  const mapped = request.startsWith("@/") ? resolve(root, "src", request.slice(2)) : request;
  const relative = request.startsWith(".") && parent?.filename ? resolve(dirname(parent.filename), request) : mapped;
  return resolveCandidate(relative) ?? originalResolve.call(this, request, parent, ...rest);
};
require.extensions[".ts"] = (mod, filename) => mod._compile(typescript.transpileModule(readFileSync(filename, "utf8"), { compilerOptions: { module: typescript.ModuleKind.CommonJS, target: typescript.ScriptTarget.ES2022, esModuleInterop: true }, fileName: filename }).outputText, filename);
const originalLoad = Module._load;
let lastRedirectUrl = "";
Module._load = function(request, parent, ...rest) {
  if (parent?.filename === resolve(root, "src/lib/data.ts")) {
    if (request === "@/lib/data.postgres") return {};
    if (request === "react") return { cache: (fn) => fn };
    if (["next/headers", "@/lib/actor", "@/lib/auth-mode", "@/lib/clerk-auth", "@/lib/staging-access-policy"].includes(request)) return {};
    if (request === "@/lib/production-readiness") return { isPostgresDataStoreConfigured: () => false, assertProductionDataStoreReady: () => {}, isProductionRuntime: () => false };
  }
  return originalLoad.call(this, request, parent, ...rest);
};
const data = require(resolve(root, "src/lib/data.ts"));
data.resetBusinessDataForQa();
const tenant = await data.getTenantById("tenant_cherry");
const user = await data.getUserById("user_demo");
const membership = (await data.listTenantMemberships(user.id)).find((item) => item.tenantId === tenant.id);
const session = { tenant, user, membership, externalAuthSubject: user.externalAuthSubject };
const { registerTenantSessionProvenance } = require(resolve(root, "src/lib/tenant-session-provenance.ts"));
registerTenantSessionProvenance(session);
const property = await data.addProperty({ tenantId: tenant.id, createdByUserId: user.id, currentOwnerUserId: user.id, name: "Existing property", address: "Tokyo", listingPrice: 100000 });
const { writeCaseAssociationData } = require(resolve(root, "src/lib/case-associations.ts"));
const brokerageCase = await data.saveBrokerageCaseExtractionReview({ tenantId: tenant.id, userId: user.id, caseType: "rental", caseTitle: "Object reader synthetic", confirmedDataJson: writeCaseAssociationData({}, { parties: [], primaryPropertyId: property.id }, { propertyName: property.name }), sourceImportJobIds: [], reviewItems: [] });
let readerCalls = 0;
let readerResponse = { documentType: "property_lease_document", pages: [{ pageNumber: 1, lines: ["物件名: New reader name", "賃料 120000"] }], candidates: [
    { fieldKey: "property.name", value: "New reader name", pageNumber: 1, sourceText: "物件名: New reader name", uncertainty: "clear", subjectKey: "property-1", subjectLabel: "物件" },
    { fieldKey: "lease.rent", value: "120000", pageNumber: 1, sourceText: "賃料 120000", uncertainty: "clear", subjectKey: "property-1", subjectLabel: "物件" },
  ] };
const frameworkLoad = Module._load;
Module._load = function(request, parent, ...rest) {
  if (request === "@/lib/tenant-session" && parent?.filename.endsWith("/src/app/object-import-actions.ts")) return { requireTenantSession: async () => session };
  if (request === "next/navigation") return { redirect: (url) => { lastRedirectUrl = String(url); throw new Error(`REDIRECT:${url}`); } };
  if (request === "next/cache") return { revalidatePath: () => {} };
  if (request === "@/lib/openai-object-reader") return { readObjectDocumentWithOpenAi: async () => { readerCalls++; return readerResponse; } };
  return frameworkLoad.call(this, request, parent, ...rest);
};
const { uploadObjectImportAction } = require(resolve(root, "src/app/object-import-actions.ts"));
const { processIdentityImportJob } = require(resolve(root, "src/lib/identity-import-processor.ts"));
const { normalizeObjectReaderCandidateIdentityValue, normalizeObjectReaderCandidateValue, sameObjectReaderCandidateValue } = require(resolve(root, "src/lib/object-import-processor-adapter.ts"));
const { safeEntryPreviewCandidates, selectableEntryPreviewCandidates } = require(resolve(root, "src/lib/entry-preview.ts"));
assert.deepEqual(normalizeObjectReaderCandidateValue("property.listingPrice", "750万円", "clear"), { value: "7500000", uncertainty: "clear" });
assert.deepEqual(normalizeObjectReaderCandidateValue("property.listingPrice", "12345678 JPY", "clear"), { value: "12345678", uncertainty: "clear" }, "English currency units must become number-input-safe values");
assert.deepEqual(normalizeObjectReaderCandidateValue("property.listingPrice", "750万円から", "clear"), { value: "750万円から", uncertainty: "unclear" }, "money with a from/range suffix must remain unresolved");
assert.deepEqual(normalizeObjectReaderCandidateValue("property.managementFee", "管理費 月額 2,210 円", "clear"), { value: "2210", uncertainty: "clear" }, "allowed labels may precede one anchored amount");
assert.deepEqual(normalizeObjectReaderCandidateValue("property.listingPrice", "合計 750,000円、残金 6,750,000円", "clear"), { value: "合計 750,000円、残金 6,750,000円", uncertainty: "unclear" }, "multiple money values must not select the first amount");
assert.deepEqual(normalizeObjectReaderCandidateValue("property.sizeSqm", "1,234.56㎡", "clear"), { value: "1234.56", uncertainty: "clear" });
assert.deepEqual(normalizeObjectReaderCandidateValue("property.sizeSqm", "15.34 square meters", "clear"), { value: "15.34", uncertainty: "clear" }, "English area units must become number-input-safe values");
assert.deepEqual(normalizeObjectReaderCandidateValue("property.sizeSqm", "19.45㎡ / 15.34㎡", "clear"), { value: "19.45㎡ / 15.34㎡", uncertainty: "unclear" }, "multiple area values must remain unresolved");
assert.deepEqual(normalizeObjectReaderCandidateValue("property.sizeSqm", "１５：３４㎡", "clear"), { value: "15.34", uncertainty: "unclear" }, "colon area convention must be explicit low-confidence normalization");
assert.deepEqual(normalizeObjectReaderCandidateValue("c3_016", "床面積（壁芯） 42.10㎡", "clear"), { value: "42.1", uncertainty: "clear" }, "C3 wall-core area must become number-input-safe without changing its field key");
assert.deepEqual(normalizeObjectReaderCandidateValue("c3_017", "床面積（登記簿） 39.80㎡", "clear"), { value: "39.8", uncertainty: "clear" }, "C3 registry area must remain a separate number-input-safe candidate");
assert.deepEqual(normalizeObjectReaderCandidateValue("c3_129", "有", "clear"), { value: "有", uncertainty: "clear" }, "an explicit affirmative asbestos-use option remains eligible");
assert.deepEqual(normalizeObjectReaderCandidateValue("c3_129", "無", "clear"), { value: "無", uncertainty: "clear" }, "an explicit negative asbestos-use option remains eligible");
assert.equal(normalizeObjectReaderCandidateValue("c3_129", "報告書", "clear").uncertainty, "unclear", "an adjacent report-label must not auto-fill a yes/no field");
assert.equal(normalizeObjectReaderCandidateValue("c3_124", "報告書", "clear").uncertainty, "unclear", "the neighboring asbestos-record yes/no field must also reject a report-label");
assert.deepEqual(normalizeObjectReaderCandidateValue("c3_130", "報告書", "clear"), { value: "報告書", uncertainty: "clear" }, "the same word remains valid in its text field");
const booleanCandidate = (value) => ({ id: `c3_129-${value}`, key: "c3_129", sourceKey: "c3_129", label: "石綿使用の有無", value, rawValue: value, fileName: "synthetic.pdf", uncertainty: "clear" });
assert.equal(safeEntryPreviewCandidates([booleanCandidate("報告書")]).length, 0, "an invalid boolean candidate must not auto-fill from preview");
assert.equal(selectableEntryPreviewCandidates([booleanCandidate("報告書")]).length, 0, "an invalid boolean candidate must not be selectable without semantic evidence");
assert.equal(safeEntryPreviewCandidates([booleanCandidate("有")]).length, 1, "an explicit affirmative option remains auto-fill eligible");
assert.equal(safeEntryPreviewCandidates([booleanCandidate("無")]).length, 1, "an explicit negative option remains auto-fill eligible");
assert.equal(normalizeObjectReaderCandidateIdentityValue("c3_031", "1,234.50㎡"), "number:1234.5", "C3 decimal areas with thousands separators must have one comparable identity");
assert.equal(sameObjectReaderCandidateValue("c3_031", "1,234.50㎡", "1234.5"), true, "same area printed on two pages must merge by numeric meaning");
assert.equal(sameObjectReaderCandidateValue("c3_031", "1234.5", "1234.6"), false, "different numeric values must remain distinct");
assert.equal(normalizeObjectReaderCandidateIdentityValue("c3_105", "持分 25 分の 3"), "ratio:3/25", "Japanese B分のA ratios must compare by reduced fraction, not first-number extraction");
assert.equal(sameObjectReaderCandidateValue("c3_105", "25分の3", "3/25"), true, "equivalent Japanese and slash ratios must merge");
assert.equal(sameObjectReaderCandidateValue("c3_004", "1/2", "2/4"), false, "room numbers must not use share-ratio equivalence");
assert.equal(sameObjectReaderCandidateValue("c3_006", "25分の3", "3/25"), false, "parcel identifiers must not use share-ratio equivalence");
assert.equal(sameObjectReaderCandidateValue("c3_031", "25分の3", "3/25"), false, "unrelated numeric fields must not use share-ratio equivalence");
assert.equal(normalizeObjectReaderCandidateIdentityValue("c3_105", "管理規約25分の3"), "管理規約25分の3", "prose containing 分の is not a complete share value");
assert.deepEqual(normalizeObjectReaderCandidateValue("c3_105", "持分25分の3", "clear"), { value: "持分25分の3", uncertainty: "clear" }, "a clear printed share fraction must reach the text control");
assert.deepEqual(normalizeObjectReaderCandidateValue("c3_029", "25分の3", "clear"), { value: "25分の3", uncertainty: "clear" }, "c3_029 must retain a printed share fraction for its text control");
assert.deepEqual(normalizeObjectReaderCandidateValue("c3_029", "3/25", "clear"), { value: "3/25", uncertainty: "clear" }, "c3_029 slash fractions must remain lossless");
assert.equal(normalizeObjectReaderCandidateValue("c3_029", "25分の3 ほか", "clear").uncertainty, "unclear", "c3_029 prose around a fraction must remain unresolved");
assert.equal(sameObjectReaderCandidateValue("c3_029", "25分の3", "3/25"), true, "c3_029 fraction spellings compare by share meaning");
assert.equal(normalizeObjectReaderCandidateValue("c3_008", "7㎡", "clear").uncertainty, "unclear", "a floor-count field must reject an area unit");
assert.equal(normalizeObjectReaderCandidateValue("c3_010", "42階", "clear").uncertainty, "unclear", "an area field must reject a floor unit");
assert.equal(normalizeObjectReaderCandidateValue("c3_010", "42.10㎡", "clear").value, "42.1", "an area field may normalize its own unit");
assert.equal(normalizeObjectReaderCandidateValue("c3_176", "専有部分の床面積の割合による; 管理規約10条参照", "clear").uncertainty, "unclear", "clauses must not be reduced to an unrelated first number");
assert.equal(normalizeObjectReaderCandidateValue("c3_176", "専有部分の床面積の割合による", "clear").value, "各専有部分の面積の専有部分の合計床面積に対する割合による", "the abbreviated printed choice maps to the verified c3_176 option");
assert.equal(normalizeObjectReaderCandidateValue("c3_176", "専有部分の床面積の割合による", "clear").uncertainty, "clear", "the anchored abbreviated choice remains auto-fill eligible");
assert.equal(normalizeObjectReaderCandidateValue("c3_176", "その他（規約の定めによる）", "clear").uncertainty, "clear", "the c3_176 other-method choice remains separate from c3_177 notes");
const form = new FormData(); form.set("caseId", brokerageCase.id); form.set("targetType", "property"); form.set("targetId", property.id); form.set("uploadFile", new File(["%PDF-synthetic"], "lease.pdf", { type: "application/pdf" }));
await assert.rejects(uploadObjectImportAction(form), /REDIRECT:/);
const scope = { tenantId: tenant.id, userId: user.id };
const [target] = await data.listObjectImportTargets({ ...scope, caseId: brokerageCase.id });
assert(target);
assert.equal((await processIdentityImportJob({ ...scope, jobId: target.importJobId })).ok, true);
assert.equal(readerCalls, 1);
const candidates = await data.listObjectImportCandidates({ ...scope, targetId: target.id });
assert.equal(candidates.length, 2);
const rent = candidates.find((item) => item.fieldKey === "lease.rent");
const name = candidates.find((item) => item.fieldKey === "property.name");
assert(rent && name);
assert.equal(rent.provenance.pageNumber, 1);
assert.equal(rent.provenance.sourceText, "賃料 120000");
assert.equal(rent.provenance.subjectKey, "property-1");
assert.equal((await data.getObjectImportTarget({ ...scope, id: target.id })).status, "needs_review");
const { createRequestContext } = require(resolve(root, "src/lib/visibility-resolver.ts"));
const context = createRequestContext(session);
const currentCase = await data.getBrokerageCaseById({ caseId: brokerageCase.id, tenantId: tenant.id, userId: user.id });
assert(currentCase);
assert.equal(currentCase.confirmedDataJson["lease.rent"], "120000", "clear case facts must be saved immediately after recognition");
assert.equal((await data.listObjectImportCandidates({ ...scope, targetId: target.id })).find((item) => item.id === rent.id).finalSource, "model_draft");
const leaseData = { ...currentCase.confirmedDataJson, "lease.rent": "120000" };
const savedLease = await data.saveCaseWorkbenchWithObjectReview({ context, caseId: brokerageCase.id, confirmedDataJson: leaseData, objectReview: { context, targetId: target.id, fieldId: rent.id, expectedVersion: target.targetVersion, expectedCandidateValue: rent.candidateValue, decision: "confirm", value: "120000", caseFieldKey: "lease.rent", caseFieldValue: "120000" } });
assert.equal(savedLease.ok, true);
const afterLease = await data.getBrokerageCaseById({ caseId: brokerageCase.id, tenantId: tenant.id, userId: user.id });
assert.equal(afterLease.confirmedDataJson["lease.rent"], "120000");
assert.equal((await data.listObjectImportCandidates({ ...scope, targetId: target.id })).find((item) => item.id === rent.id).status, "confirmed");
const targetAfterLease = await data.getObjectImportTarget({ ...scope, id: target.id });
const explicitEdit = await data.saveCaseWorkbenchWithObjectReview({ context, caseId: brokerageCase.id, confirmedDataJson: { ...afterLease.confirmedDataJson, "property.name": "Manual property name" }, objectReview: { context, targetId: target.id, fieldId: name.id, expectedVersion: targetAfterLease.targetVersion, expectedCandidateValue: name.candidateValue, decision: "confirm", value: "Manual property name", caseFieldKey: "property.name", caseFieldValue: "Manual property name" } });
assert.equal(explicitEdit.ok, true);
assert.equal((await data.getPropertyById(property.id, tenant.id)).name, "Manual property name");
assert.equal((await data.listObjectImportCandidates({ ...scope, targetId: target.id })).find((item) => item.id === name.id).status, "confirmed");
assert.equal((await processIdentityImportJob({ ...scope, jobId: target.importJobId })).ok, true);
assert.equal(readerCalls, 1);

// Same object, two area bases: preserve both source candidates as one explicit
// conflict record so the reviewer chooses the existing sizeSqm field value.
const conflictProperty = await data.addProperty({ tenantId: tenant.id, createdByUserId: user.id, currentOwnerUserId: user.id, name: "Area conflict property", sizeSqm: 12.5 });
const conflictCase = await data.saveBrokerageCaseExtractionReview({ tenantId: tenant.id, userId: user.id, caseType: "rental", caseTitle: "Area basis conflict", confirmedDataJson: writeCaseAssociationData({}, { parties: [], primaryPropertyId: conflictProperty.id }, { propertyName: conflictProperty.name }), sourceImportJobIds: [], reviewItems: [] });
readerResponse = { documentType: "important_matters", pages: [{ pageNumber: 3, lines: ["専有面積（壁芯）19.45㎡", "登記面積 15.34㎡"] }], candidates: [
  { fieldKey: "property.name", value: "Area conflict property", pageNumber: 3, sourceText: "専有面積（壁芯）19.45㎡", uncertainty: "clear", subjectKey: "property-1", subjectLabel: "物件" },
  { fieldKey: "property.sizeSqm", value: "（壁芯）19.45㎡", pageNumber: 3, sourceText: "専有面積（壁芯）19.45㎡", uncertainty: "unclear", subjectKey: "property-1", subjectLabel: "物件", sourceLocation: { x: 10, y: 20, width: 30, height: 10 } },
  { fieldKey: "property.sizeSqm", value: "登記面積 15.34㎡", pageNumber: 3, sourceText: "登記面積 15.34㎡", uncertainty: "unclear", subjectKey: "property-1", subjectLabel: "物件", sourceLocation: { x: 10, y: 40, width: 30, height: 10 } },
] };
const conflictForm = new FormData(); conflictForm.set("caseId", conflictCase.id); conflictForm.set("targetType", "property"); conflictForm.set("targetId", conflictProperty.id); conflictForm.set("uploadFile", new File(["%PDF-area-conflict"], "重要事項説明書.pdf", { type: "application/pdf" }));
await assert.rejects(uploadObjectImportAction(conflictForm), /REDIRECT:/);
const [conflictTarget] = await data.listObjectImportTargets({ ...scope, caseId: conflictCase.id });
assert.equal((await processIdentityImportJob({ ...scope, jobId: conflictTarget.importJobId })).ok, true);
const conflictFields = await data.listObjectImportCandidates({ ...scope, targetId: conflictTarget.id });
const sizeConflict = conflictFields.find((item) => item.fieldKey === "property.sizeSqm");
assert(sizeConflict);
assert.equal(sizeConflict.status, "conflict");
assert.equal(sizeConflict.provenance.alternatives.length, 2);
assert.equal(sizeConflict.candidateValue, "19.45");
assert.equal(sizeConflict.provenance.alternatives[0].rawValue, "（壁芯）19.45㎡");
assert.equal(sizeConflict.provenance.alternatives[1].rawValue, "登記面積 15.34㎡");
assert.deepEqual(sizeConflict.provenance.sourceLocation, { x: 10, y: 20, width: 30, height: 10 });
assert.equal((await data.getPropertyById(conflictProperty.id, tenant.id)).sizeSqm, 12.5, "conflicting area candidates must not overwrite the existing value");
const chosenArea = await data.reviewObjectImportCandidate({ context: createRequestContext(session), targetId: conflictTarget.id, fieldId: sizeConflict.id, expectedVersion: conflictTarget.targetVersion, expectedCandidateValue: sizeConflict.candidateValue, decision: "confirm", value: "19.45" });
assert.equal(chosenArea.ok, true);
assert.equal((await data.getPropertyById(conflictProperty.id, tenant.id)).sizeSqm, 19.45, "explicit review may choose one existing sizeSqm value");
assert.equal((await data.listObjectImportCandidates({ ...scope, targetId: conflictTarget.id })).find((item) => item.id === sizeConflict.id).status, "confirmed");

// C3 business fields must remain candidates until an explicit review, then
// write both area bases to the same property and survive a fresh read. The
// Wall-core and registry areas remain independently stored in businessFields;
// the unqualified legacy sizeSqm field is not assigned either C3 basis.
const c3Property = await data.addProperty({ tenantId: tenant.id, createdByUserId: user.id, currentOwnerUserId: user.id, name: "C3 durable property", listingPrice: 150000 });
const c3Case = await data.saveBrokerageCaseExtractionReview({ tenantId: tenant.id, userId: user.id, caseType: "rental", caseTitle: "C3 business-field review", confirmedDataJson: writeCaseAssociationData({}, { parties: [], primaryPropertyId: c3Property.id }, { propertyName: c3Property.name }), sourceImportJobIds: [], reviewItems: [] });
readerResponse = { documentType: "important_matters", pages: [{ pageNumber: 4, lines: ["物件名 C3 durable reviewed", "床面積（壁芯）42.10㎡", "床面積（登記簿）39.80㎡"] }], candidates: [
  { fieldKey: "c3_001", value: "C3 durable reviewed", pageNumber: 4, sourceText: "物件名 C3 durable reviewed", uncertainty: "unclear", subjectKey: "property-1", subjectLabel: "物件" },
  { fieldKey: "c3_016", value: "42.10", pageNumber: 4, sourceText: "床面積（壁芯）42.10㎡", uncertainty: "unclear", subjectKey: "property-1", subjectLabel: "物件" },
  { fieldKey: "c3_017", value: "39.80", pageNumber: 4, sourceText: "床面積（登記簿）39.80㎡", uncertainty: "unclear", subjectKey: "property-1", subjectLabel: "物件" },
] };
const c3Form = new FormData(); c3Form.set("caseId", c3Case.id); c3Form.set("targetType", "property"); c3Form.set("targetId", c3Property.id); c3Form.set("uploadFile", new File(["%PDF-c3-business-fields"], "重要事項説明書.pdf", { type: "application/pdf" }));
await assert.rejects(uploadObjectImportAction(c3Form), /REDIRECT:/);
const [c3Target] = await data.listObjectImportTargets({ ...scope, caseId: c3Case.id });
assert.equal((await processIdentityImportJob({ ...scope, jobId: c3Target.importJobId })).ok, true);
const c3Fields = await data.listObjectImportCandidates({ ...scope, targetId: c3Target.id });
const c3Name = c3Fields.find((item) => item.fieldKey === "c3_001");
const c3WallArea = c3Fields.find((item) => item.fieldKey === "c3_016");
const c3RegistryArea = c3Fields.find((item) => item.fieldKey === "c3_017");
assert(c3Name && c3WallArea && c3RegistryArea);
assert.equal(c3WallArea.status, "low_confidence");
assert.equal(c3RegistryArea.status, "low_confidence");
const c3BeforeReview = await data.getPropertyById(c3Property.id, tenant.id);
assert(c3BeforeReview);
assert.equal(c3BeforeReview.name, "C3 durable property");
assert.equal(c3BeforeReview.sizeSqm, undefined);
assert.equal(c3BeforeReview.businessFields?.c3_016, undefined, "unconfirmed C3 wall-core area must not enter formal business fields");
assert.equal(c3BeforeReview.businessFields?.c3_017, undefined, "unconfirmed C3 registry area must not enter formal business fields");
for (const field of [c3Name, c3WallArea, c3RegistryArea]) {
  const currentTarget = await data.getObjectImportTarget({ ...scope, id: c3Target.id });
  const review = await data.reviewObjectImportCandidate({
    context: createRequestContext(session),
    targetId: c3Target.id,
    fieldId: field.id,
    expectedVersion: currentTarget.targetVersion,
    expectedCandidateValue: field.candidateValue,
    decision: "confirm",
    value: field.candidateValue,
  });
  assert.equal(review.ok, true, `explicit C3 review must confirm ${field.fieldKey}`);
}
const c3AfterReview = await data.getPropertyById(c3Property.id, tenant.id);
assert(c3AfterReview);
assert.equal(c3AfterReview.name, "C3 durable reviewed");
assert.equal(c3AfterReview.sizeSqm, undefined, "C3 area bases must not overwrite unqualified legacy sizeSqm");
assert.equal(c3AfterReview.businessFields?.c3_001, "C3 durable reviewed");
assert.equal(c3AfterReview.businessFields?.c3_016, "42.1");
assert.equal(c3AfterReview.businessFields?.c3_017, "39.8");
assert.equal((await data.getObjectImportTarget({ ...scope, id: c3Target.id })).status, "completed");

const secondProperty = await data.addProperty({ tenantId: tenant.id, createdByUserId: user.id, currentOwnerUserId: user.id, name: "Second property", listingPrice: 200000 });
const secondCase = await data.saveBrokerageCaseExtractionReview({ tenantId: tenant.id, userId: user.id, caseType: "rental", caseTitle: "Ambiguous object reader", confirmedDataJson: writeCaseAssociationData({}, { parties: [], primaryPropertyId: secondProperty.id }, { propertyName: secondProperty.name }), sourceImportJobIds: [], reviewItems: [] });
readerResponse = { documentType: "property_lease_document", pages: [{ pageNumber: 1, lines: ["物件A 賃料 100", "物件B 賃料 200"] }], candidates: [
  { fieldKey: "lease.rent", value: "100", pageNumber: 1, sourceText: "物件A 賃料 100", uncertainty: "clear", subjectKey: "property-A", subjectLabel: "物件1" },
  { fieldKey: "lease.rent", value: "200", pageNumber: 1, sourceText: "物件B 賃料 200", uncertainty: "clear", subjectKey: "property-B", subjectLabel: "物件2" },
] };
const ambiguousForm = new FormData(); ambiguousForm.set("caseId", secondCase.id); ambiguousForm.set("targetType", "property"); ambiguousForm.set("targetId", secondProperty.id); ambiguousForm.set("uploadFile", new File(["%PDF-ambiguous"], "ambiguous.pdf", { type: "application/pdf" }));
await assert.rejects(uploadObjectImportAction(ambiguousForm), /REDIRECT:/);
const [ambiguousTarget] = await data.listObjectImportTargets({ ...scope, caseId: secondCase.id });
assert.deepEqual(await processIdentityImportJob({ ...scope, jobId: ambiguousTarget.importJobId }), { ok: false, status: "failed", error: "object_reader_ambiguous_subject" });
assert.equal((await data.getObjectImportTarget({ ...scope, id: ambiguousTarget.id })).status, "conflict");
assert.equal((await data.listImportJobs(user.id, 500, tenant.id)).find((item) => item.id === ambiguousTarget.importJobId).status, "failed");
assert.equal((await data.listObjectImportCandidates({ ...scope, targetId: ambiguousTarget.id })).length, 0);

const thirdProperty = await data.addProperty({ tenantId: tenant.id, createdByUserId: user.id, currentOwnerUserId: user.id, name: "Third property", listingPrice: 300000 });
const thirdPropertyBefore = await data.getPropertyById(thirdProperty.id, tenant.id);
const thirdCase = await data.saveBrokerageCaseExtractionReview({ tenantId: tenant.id, userId: user.id, caseType: "rental", caseTitle: "Not found object reader", confirmedDataJson: writeCaseAssociationData({}, { parties: [], primaryPropertyId: thirdProperty.id }, { propertyName: thirdProperty.name }), sourceImportJobIds: [], reviewItems: [] });
readerResponse = { documentType: "unknown_property_document", pages: [{ pageNumber: 1, lines: ["空白资料"] }], candidates: [
  { fieldKey: "property.name", value: "", pageNumber: 1, sourceText: "", uncertainty: "not_found", subjectKey: "property-1", subjectLabel: "物件" },
] };
const notFoundForm = new FormData(); notFoundForm.set("caseId", thirdCase.id); notFoundForm.set("targetType", "property"); notFoundForm.set("targetId", thirdProperty.id); notFoundForm.set("uploadFile", new File(["%PDF-not-found"], "not-found.pdf", { type: "application/pdf" }));
await assert.rejects(uploadObjectImportAction(notFoundForm), /REDIRECT:/);
const [notFoundTarget] = await data.listObjectImportTargets({ ...scope, caseId: thirdCase.id });
assert.deepEqual(await processIdentityImportJob({ ...scope, jobId: notFoundTarget.importJobId }), { ok: false, status: "failed", error: "object_reader_no_readable_fields" });
const notFoundAfter = await data.getObjectImportTarget({ ...scope, id: notFoundTarget.id });
assert.equal(notFoundAfter.status, "failed");
assert.equal(notFoundAfter.errorCode, "object_reader_no_readable_fields");
assert.equal((await data.listImportJobs(user.id, 500, tenant.id)).find((item) => item.id === notFoundTarget.importJobId).status, "failed");
assert.deepEqual(await data.getPropertyById(thirdProperty.id, tenant.id), thirdPropertyBefore, "unreadable object reader input must preserve the whole property record");

const emptyReaderProperty = await data.addProperty({ tenantId: tenant.id, createdByUserId: user.id, currentOwnerUserId: user.id, name: "Empty reader property", listingPrice: 400000 });
const emptyReaderBefore = await data.getPropertyById(emptyReaderProperty.id, tenant.id);
const emptyReaderCase = await data.saveBrokerageCaseExtractionReview({ tenantId: tenant.id, userId: user.id, caseType: "rental", caseTitle: "Empty object reader", confirmedDataJson: writeCaseAssociationData({}, { parties: [], primaryPropertyId: emptyReaderProperty.id }, { propertyName: emptyReaderProperty.name }), sourceImportJobIds: [], reviewItems: [] });
readerResponse = { documentType: "unknown_property_document", pages: [{ pageNumber: 1, lines: [] }], candidates: [] };
const emptyReaderForm = new FormData(); emptyReaderForm.set("caseId", emptyReaderCase.id); emptyReaderForm.set("targetType", "property"); emptyReaderForm.set("targetId", emptyReaderProperty.id); emptyReaderForm.set("uploadFile", new File(["%PDF-empty-reader"], "empty-reader.pdf", { type: "application/pdf" }));
await assert.rejects(uploadObjectImportAction(emptyReaderForm), /REDIRECT:/);
const [emptyReaderTarget] = await data.listObjectImportTargets({ ...scope, caseId: emptyReaderCase.id });
assert.deepEqual(await processIdentityImportJob({ ...scope, jobId: emptyReaderTarget.importJobId }), { ok: false, status: "failed", error: "object_reader_no_readable_fields" });
assert.equal((await data.getObjectImportTarget({ ...scope, id: emptyReaderTarget.id })).status, "failed");
assert.deepEqual(await data.getPropertyById(emptyReaderProperty.id, tenant.id), emptyReaderBefore, "empty reader input must preserve the whole property record");

// Standalone property-profile intake has no case association. It may write
// only the 14 existing property fields; valid lease keys are out of context
// and must be filtered before review persistence.
const standaloneProperty = await data.addProperty({ tenantId: tenant.id, createdByUserId: user.id, currentOwnerUserId: user.id, name: "Standalone property" });
readerResponse = { documentType: "important_matters", pages: [{ pageNumber: 3, lines: ["通常の 月 額 2,210 円", "月額 3,540円", "7,500,000 円", "１５：３４㎡", "敷金 750,000 円"] }], candidates: [
  { fieldKey: "property.managementFee", value: "月額 2,210 円", pageNumber: 3, sourceText: "通常の 月 額 2,210 円", uncertainty: "clear", subjectKey: "property-1", subjectLabel: "物件" },
  { fieldKey: "property.repairFee", value: "月額 3,540円", pageNumber: 3, sourceText: "月額 3,540円", uncertainty: "clear", subjectKey: "property-1", subjectLabel: "物件" },
  { fieldKey: "property.listingPrice", value: "7,500,000 円", pageNumber: 3, sourceText: "7,500,000 円", uncertainty: "clear", subjectKey: "property-1", subjectLabel: "物件" },
  { fieldKey: "property.sizeSqm", value: "１５：３４㎡", pageNumber: 3, sourceText: "１５：３４㎡", uncertainty: "clear", subjectKey: "property-1", subjectLabel: "物件" },
  { fieldKey: "lease.deposit", value: "750,000 円", pageNumber: 3, sourceText: "敷金 750,000 円", uncertainty: "clear", subjectKey: "property-1", subjectLabel: "物件" },
] };
const standaloneForm = new FormData(); standaloneForm.set("targetType", "property"); standaloneForm.set("targetId", standaloneProperty.id); standaloneForm.set("uploadFile", new File(["%PDF-standalone"], "重要事項説明書.pdf", { type: "application/pdf" }));
await assert.rejects(uploadObjectImportAction(standaloneForm), /REDIRECT:/);
const [standaloneTarget] = await data.listObjectImportTargets({ ...scope, targetType: "property", targetId: standaloneProperty.id });
assert(standaloneTarget && !standaloneTarget.caseId);
assert.equal((await processIdentityImportJob({ ...scope, jobId: standaloneTarget.importJobId })).ok, true);
const standaloneFields = await data.listObjectImportCandidates({ ...scope, targetId: standaloneTarget.id });
assert.deepEqual(standaloneFields.map((item) => item.fieldKey).sort(), ["property.listingPrice", "property.managementFee", "property.repairFee", "property.sizeSqm"], "case-less property intake must filter lease candidates");
const management = standaloneFields.find((item) => item.fieldKey === "property.managementFee");
const repair = standaloneFields.find((item) => item.fieldKey === "property.repairFee");
const standaloneSize = standaloneFields.find((item) => item.fieldKey === "property.sizeSqm");
assert(management && repair && standaloneSize);
assert.equal(management.candidateValue, "2210");
assert.equal(management.provenance.rawCandidateValue, "月額 2,210 円");
assert.equal(repair.candidateValue, "3540");
assert.equal(standaloneSize.candidateValue, "15.34");
assert.equal(standaloneSize.status, "low_confidence", "area colon convention must remain explicitly unclear");
assert.equal(standaloneSize.provenance.rawCandidateValue, "１５：３４㎡");
const standaloneVersion = (await data.getObjectImportTarget({ ...scope, id: standaloneTarget.id })).targetVersion;
const standaloneReview = await data.reviewObjectImportCandidate({ context: createRequestContext(session), targetId: standaloneTarget.id, fieldId: management.id, expectedVersion: standaloneVersion, expectedCandidateValue: management.candidateValue, decision: "confirm", value: "2210" });
assert.equal(standaloneReview.ok, true);
assert.equal((await data.getPropertyById(standaloneProperty.id, tenant.id)).managementFee, 2210, "standalone confirmed profile field must survive property reopen");

// A previous permission failure may remain on the review target after a
// later, cost-free autosave/replay has already written or reconciled the
// model fields. Recovery clears only that stale status and leaves an audit
// trail; it must not overwrite the manually confirmed management fee.
await data.updateObjectImportTarget({
  ...scope,
  id: standaloneTarget.id,
  status: "needs_review",
  errorCode: "object_import_permission_denied",
  errorSummary: "stale permission status for recovery regression",
});
const recoveredCount = await data.autoSaveObjectImportCandidates({ ...scope, targetId: standaloneTarget.id });
const recoveredProperty = await data.getPropertyById(standaloneProperty.id, tenant.id);
const recoveredTarget = await data.getObjectImportTarget({ ...scope, id: standaloneTarget.id });
assert.equal(recoveredProperty.managementFee, 2210, "recovery must preserve the human-confirmed field");
assert.equal(recoveredProperty.repairFee, 3540, "recovery must retain the extracted repair fee");
assert.equal(recoveredProperty.listingPrice, 7500000, "recovery must retain the extracted listing price");
assert.equal(recoveredTarget.errorCode, undefined, "successful recovery must clear the stale error code");
assert.equal(recoveredTarget.errorSummary, undefined, "successful recovery must clear the stale error summary");
const recoveryLogs = (await data.listAuditLogs(user.id, { tenantId: tenant.id, action: "object_import_auto_save_recovered" }))
  .filter((item) => item.context?.importTargetId === standaloneTarget.id);
assert.equal(recoveryLogs.length, 1, "successful recovery must emit one reconciliation audit");
assert.equal(recoveryLogs[0].context.previousErrorCode, "object_import_permission_denied");
assert.ok(Number(recoveryLogs[0].context.savedFields ?? 0) + Number(recoveryLogs[0].context.reconciledFields ?? 0) > 0, "recovery audit must record saved or reconciled fields");
assert.ok(recoveredCount >= 0, "recovery return count remains the count of newly saved fields");

// Replaying an already reconciled target must also clear a stale status
// without writing any field a second time.
await data.updateObjectImportTarget({
  ...scope,
  id: standaloneTarget.id,
  status: "needs_review",
  errorCode: "object_import_permission_denied",
  errorSummary: "stale permission status for idempotent replay regression",
});
assert.equal(await data.autoSaveObjectImportCandidates({ ...scope, targetId: standaloneTarget.id }), 0, "idempotent replay must not count existing writes twice");
const replayTarget = await data.getObjectImportTarget({ ...scope, id: standaloneTarget.id });
assert.equal(replayTarget.errorCode, undefined, "idempotent recovery must clear the stale error code");
assert.equal(replayTarget.errorSummary, undefined, "idempotent recovery must clear the stale error summary");
const replayLogs = (await data.listAuditLogs(user.id, { tenantId: tenant.id, action: "object_import_auto_save_recovered" }))
  .filter((item) => item.context?.importTargetId === standaloneTarget.id);
assert.equal(replayLogs.length, 2, "idempotent recovery must retain a separate reconciliation audit");
assert.ok(Number(replayLogs[0].context.reconciledFields ?? 0) > 0, "idempotent recovery must record reconciled fields");

// A standalone property upload may contain all supplied source documents. Each
// PDF receives its own immutable target/evidence chain so sources remain
// independently reviewable and no document silently replaces another.
const multiUploadProperty = await data.addProperty({ tenantId: tenant.id, createdByUserId: user.id, currentOwnerUserId: user.id, name: "Multi-document property" });
const multiUpload = new FormData();
multiUpload.set("targetType", "property");
multiUpload.set("targetId", multiUploadProperty.id);
multiUpload.append("uploadFile", new File(["%PDF-registry"], "registry.pdf", { type: "application/pdf" }));
multiUpload.append("uploadFile", new File(["%PDF-contract"], "contract.pdf", { type: "application/pdf" }));
multiUpload.append("uploadFile", new File(["%PDF-disclosure"], "disclosure.pdf", { type: "application/pdf" }));
await assert.rejects(uploadObjectImportAction(multiUpload), /REDIRECT:/);
const multiTargets = await data.listObjectImportTargets({ ...scope, targetType: "property", targetId: multiUploadProperty.id });
assert.equal(multiTargets.length, 3, "multi-file standalone property upload must queue one source target per document");
assert.equal(new Set(multiTargets.map((item) => item.sourceAttachmentId)).size, 3, "multi-file property sources must retain independent attachments");
const redirectedJobs = new URL(`http://brokerdesk.local${lastRedirectUrl}`).searchParams.get("objectImportJobs")?.split(",") ?? [];
assert.deepEqual(new Set(redirectedJobs), new Set(multiTargets.map((item) => item.importJobId)), "redirect must expose every queued property source job");

// A queued source may outlive the user's membership change. The worker may
// retain the review task, but it must not write formal fields without the
// current capability/active membership.
const restrictedProperty = await data.addProperty({ tenantId: tenant.id, createdByUserId: "user_ops", currentOwnerUserId: "user_ops", name: "Restricted property" });
const restrictedTarget = await data.createObjectImportTarget({
  id: "target_permission_downgrade",
  tenantId: tenant.id,
  userId: "user_ops",
  importJobId: "job_permission_downgrade",
  targetType: "property",
  targetId: restrictedProperty.id,
  targetVersion: "version-permission-downgrade",
  status: "needs_review",
  idempotencyKey: "permission-downgrade-key",
  attemptCount: 1,
  createdAt: new Date(),
  updatedAt: new Date(),
});
assert(await data.updateTenantMemberStatus({ tenantId: tenant.id, membershipId: "membership_cherry_admin", status: "suspended", actorUserId: user.id }));
assert.equal(await data.autoSaveObjectImportCandidates({ tenantId: tenant.id, userId: "user_ops", targetId: restrictedTarget.id }), 0);
const restrictedAfterDowngrade = await data.getObjectImportTarget({ tenantId: tenant.id, userId: "user_ops", id: restrictedTarget.id });
assert.equal(restrictedAfterDowngrade.errorCode, "object_import_permission_denied", "membership downgrade before the worker check must fail closed");
assert.equal(restrictedAfterDowngrade.status, "needs_review", "permission denial must retain the review task for authorized recovery");
assert.equal((await data.getPropertyById(restrictedProperty.id, tenant.id)).name, "Restricted property");

// Corrupt role values from a database must be denied explicitly rather than
// reaching ROLE_PERMISSIONS with an invalid key or accidentally gaining access.
const invalidRoleProperty = await data.addProperty({ tenantId: tenant.id, createdByUserId: user.id, currentOwnerUserId: user.id, name: "Invalid role property" });
const invalidRoleTarget = await data.createObjectImportTarget({
  id: "target_invalid_membership_role", tenantId: tenant.id, userId: user.id, importJobId: "job_invalid_membership_role",
  targetType: "property", targetId: invalidRoleProperty.id, targetVersion: "invalid-role-version", status: "needs_review",
  idempotencyKey: "invalid-membership-role", attemptCount: 1, createdAt: new Date(), updatedAt: new Date(),
});
const dbHolder = globalThis.__brokerDbHolder;
const ownerMembership = dbHolder?.current.tenantMemberships.find((item) => item.tenantId === tenant.id && item.userId === user.id && item.status === "active");
assert(ownerMembership, "invalid-role regression requires the active owner membership");
const previousOwnerRole = ownerMembership.role;
ownerMembership.role = "corrupt_role";
assert.equal(await data.autoSaveObjectImportCandidates({ ...scope, targetId: invalidRoleTarget.id }), 0, "invalid tenant role must fail closed");
assert.equal((await data.getObjectImportTarget({ ...scope, id: invalidRoleTarget.id })).errorCode, "object_import_permission_denied");
ownerMembership.role = previousOwnerRole;

console.log("test-object-reader-pipeline: PASS");
