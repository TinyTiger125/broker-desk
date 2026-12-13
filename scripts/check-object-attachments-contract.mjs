import assert from "node:assert/strict";
import fs from "node:fs";

const read = (path) => fs.readFileSync(path, "utf8");
const memory = read("src/lib/data.memory.ts");
const postgres = read("src/lib/data.postgres.ts");
const migration = read("db/migrations/20260830_001_object_attachment_links.sql");
const runtimeGrant = read("db/migrations/20260830_002_object_attachment_runtime_grant.sql");
const objectAttachments = read("src/lib/object-attachments.ts");
const actions = read("src/app/actions.ts");
const api = read("src/lib/w93-access.ts");
const component = read("src/components/object-attachment-section.tsx");
const attachmentList = read("src/components/object-attachment-list.tsx");
const attachmentRoute = read("src/app/api/attachments/[attachmentId]/route.ts");
const objectImportActions = read("src/app/object-import-actions.ts");
const importCenter = read("src/app/import-center/page.tsx");
const propertyImport = read("src/components/property-object-import-section.tsx");
const clientImport = read("src/components/client-identity-import-section.tsx");
const associationManager = read("src/components/case-association-manager.tsx");
const casePage = read("src/app/cases/[id]/page.tsx");
const pages = [
  read("src/app/clients/[id]/edit/page.tsx"),
  read("src/app/clients/[id]/page.tsx"),
  read("src/app/properties/[id]/edit/page.tsx"),
];

assert.match(migration, /UNIQUE \(tenant_id, attachment_id, target_type, target_id\)/, "one file/object link must be idempotent");
assert.match(migration, /CHECK \(target_type IN \('case', 'party', 'property'\)\)/, "link targets must stay bounded");
assert.match(migration, /ENABLE ROW LEVEL SECURITY[\s\S]*FORCE ROW LEVEL SECURITY/, "attachment links require forced tenant RLS");
assert.match(runtimeGrant, /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public\.attachment_links TO brokerdesk_runtime/, "runtime role must receive explicit attachment-link table access");
assert.match(postgres, /20260830_002_object_attachment_runtime_grant\.sql/, "runtime grant must remain a required deployment migration");
assert.match(postgres, /ON CONFLICT \(tenant_id, attachment_id, target_type, target_id\)/, "postgres link writes must be idempotent");
assert.match(memory, /const existing = db\.attachmentLinks\.find/, "memory link writes must be idempotent");
assert.match(objectAttachments, /linkImportJobAttachmentsToObject/, "import source files need an object-link operation");
assert.match(objectAttachments, /listObjectArchiveAttachments/, "object archive must expose a read-only source fallback");
assert.match(objectAttachments, /!target\.caseId/, "object archive fallback must exclude case-linked import targets");
assert.match(objectAttachments, /seenSourceAttachmentIds/, "object archive fallback must deduplicate source attachments");
assert.match(actions, /documentType: payload\.inputExtraction\.documentType/, "accepted OCR source files must receive a document-aware category");
assert.equal((actions.match(/linkImportJobAttachmentsToObject\(/g) ?? []).length >= 3, true, "new, append, and merge case paths must link source files");
assert.match(actions, /isObjectAttachmentTargetType[\s\S]*isObjectAttachmentCategory/, "direct object upload must validate target and category");
assert.match(api, /listAttachmentLinks[\s\S]*resolveW93Parent/, "downloads must resolve a readable linked parent");
assert.match(component, /attachmentFile/, "shared object UI must accept a file upload");
assert.match(component, /OBJECT_ATTACHMENT_CATEGORIES/, "shared object UI must expose the bounded category set");
assert.match(attachmentList, /\/api\/attachments\//, "shared object UI must expose authorized downloads");
assert.match(attachmentList, /disposition=inline/, "shared object UI must expose an explicit inline preview");
assert.doesNotMatch(component, /text\.hint/, "attachment controls must not be shifted by helper hint copy");
assert.match(attachmentRoute, /INLINE_PREVIEW_TYPES/, "attachment route must bound inline preview MIME types");
assert.match(attachmentRoute, /source\.download_original/, "inline preview must keep original-source permission");
assert.doesNotMatch(objectImportActions, /linkImportJobAttachmentsToObject/, "object upload must not add a second source-link write path");
assert.match(importCenter, /listObjectArchiveAttachments/, "central object intake must load the selected object's archive");
assert.match(importCenter, /archiveItems=\{selectedObjectAttachments\}/, "central object intake must render the selected object's archive below upload");
assert.match(propertyImport, /objectPage && visibleViews\.length === 0/, "property object pages must hide an empty completed review card");
assert.match(clientImport, /objectPage && visibleViews\.length === 0/, "client object pages must hide an empty completed review card");
assert.match(propertyImport, /uploadAction \? <div/, "property upload must be available in the object editor");
assert.match(clientImport, /uploadAction \? <div/, "client upload must be available in the object editor");
assert.match(associationManager, /ObjectAttachmentList/, "case association management must retain the attachment list");
assert.match(associationManager, /caseAttachments/, "case association management must receive case attachments");
assert.match(associationManager, /caseAttachments\.length > 0/, "empty case attachment lists must not create a large empty panel");
assert.match(associationManager, /data-case-association-details/, "case association details must have an explicit expandable container");
assert.match(associationManager, /associationNeedsAttention/, "compact association summary must retain the missing-association warning condition");
assert.match(associationManager, /const associationContent = \(/, "association management content must be defined once for both presentation modes");
assert.match(associationManager, /\{compact \? \(\s*<details className=\"group\" data-case-association-details/, "only compact overview mode may render the expandable details container");
assert.match(associationManager, /\) : \(\s*<div data-case-association-content>\{associationContent\}<\/div>/, "noncompact association management must render as a normal container");
assert.doesNotMatch(associationManager, /<details[^>]*open=/, "noncompact association management must not rely on a default details marker");
assert.equal((associationManager.match(/data-case-association-summary/g) ?? []).length, 1, "association summary entry must have one source");
assert.match(casePage, /caseAttachments=\{objectAttachments\}/, "case page must place case attachments in association management");
assert.doesNotMatch(casePage, /<ObjectAttachmentSection/, "case page must not render a second standalone generic upload form");
assert.equal((casePage.match(/associationPanel=\{associationPanel\}/g) ?? []).length, 2, "read-only and overview branches must retain the association panel");
assert.match(casePage, /\{quickAssociationPanel\}/, "quick case branch must retain the full association panel");
assert.match(casePage, /compact=\{compact\}/, "case association panel must support compact overview rendering");
for (const page of pages) {
  assert.match(page, /<ObjectAttachmentSection/, "object pages must render the shared attachment section");
  assert.match(page, /listObjectArchiveAttachments/, "object pages must read legacy import source files into the archive");
  assert.doesNotMatch(page, /PartyAttachmentDisclosure/, "customer archive must not be hidden beside the name");
  if (page.includes("<SharedCustomer")) {
    const first = page.indexOf("<ObjectAttachmentSection");
    assert(first > page.indexOf("<SharedCustomer") && page.slice(first, page.indexOf("/>", first)).includes("canWrite={false}"),
      "shared summary must precede the read-only archive");
    assert(!page.slice(page.indexOf("<SharedCustomer"),first).includes("<ClientForm"), "no full customer form for shared data");
  }
  if (page.includes("<ClientForm")) {
    assert(page.lastIndexOf("<ObjectAttachmentSection") > page.lastIndexOf("<ClientForm"), "owner archive must follow the profile form");
  }
}

console.log("object attachments contract: PASS");

assert.match(read("src/app/parties/[id]/edit/page.tsx"), /redirect\(`\/clients\//, "legacy party edit must use the unified customer editor");
