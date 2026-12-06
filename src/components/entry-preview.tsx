"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { previewEntryDocumentsAction } from "@/app/entry-preview-actions";
import { HelpHint } from "@/components/help-hint";
import { entryFileKey, safeEntryPreviewCandidates, selectableEntryPreviewCandidates, type EntryPreviewState } from "@/lib/entry-preview";
import type { Locale } from "@/lib/locale";
import { stageEntryUploadFiles } from "@/lib/entry-upload-staging-client";
import { PropertyEntryCandidateReview } from "@/components/property-entry-candidate-review";
import type { EntryUploadStagedFileRef } from "@/lib/entry-upload-staging";

export type EntryPreviewKind = "customer" | "property";
export type EntryPreviewCandidate = EntryPreviewState["candidates"][number];

/** Generate once per mounted new-entry form; browser retries keep this value. */
export function createEntryIntentId(): string {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((value) => value.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

type EntryPreviewProps = {
  files: File[];
  kind: EntryPreviewKind;
  context?: "entry" | "case";
  locale: Locale;
  compact?: boolean;
  onConfirm: (candidate: EntryPreviewCandidate) => void;
  onApplyCandidate?: (candidate: EntryPreviewCandidate, preview: EntryPreviewState) => void;
  onApplyPropertyCandidate?: (key: string, value: string) => boolean;
  onLocateCandidate?: (candidate: EntryPreviewCandidate) => void;
  onReadFileKeys: (keys: string[]) => void;
  onStagedFiles?: (refs: EntryUploadStagedFileRef[]) => void;
  onStagingPending?: (pending: boolean) => void;
  onReadComplete?: (state: EntryPreviewState) => void;
};

const copy = {
  ja: {
    title: "資料を読み取り、正式記録に保存する",
    description: "読み取り完了後、判読できて不一致のない既存項目は正式記録へ自動保存します。氏名など必須項目が不足する場合は、内容を保持して補完後に保存します。保存後も編集・再確認できます。",
    descriptionCase: "読み取り完了後、判読できて不一致のない既存項目は正式な案件記録へ自動保存します。案件名が不足する場合は、案件名を補完してから保存してください。保存後も編集・再確認できます。",
    descriptionProperty: "読み取り完了後、判読できて不一致のない既存項目は正式記録へ自動保存します。物件名が不足する場合は、現在の画面に候補と原本を保持します。物件名を補完して保存すると原本を正式記録へ保管します。保存後も編集・再確認できます。",
    read: "読み取る",
    retry: "未読資料を再試行",
    readComplete: "読み取り完了",
    reading: "読み取り中…",
    noFiles: "先に資料を選択してください。",
    ready: "読み取り完了。判読できて不一致のない項目を正式記録へ反映しました。必須項目が不足する場合は補完後に保存します。",
    readyProperty: "読み取り完了。判読できて不一致のない項目を正式記録へ反映しました。物件名が不足する場合は補完後に保存します。",
    empty: "確認できる候補はありません。正式記録は作成していません。原本は手入力で保存すると正式記録に添付されます。",
    needsReview: "候補はありますが、自動保存できる確実な値がありません。正式記録は作成していないため、内容を確認してフォームへ手入力してください。",
    needsPropertyName: "明確な候補がありますが、物件名が不足しています。現在の画面に候補と原本を保持しています。物件名を補って保存すると原本が正式記録に保管されます。正式記録はまだ作成されていません。",
    confirm: "反映",
    confirmed: "反映済み",
    reject: "採用しない",
    rejected: "不採用",
    source: "出典",
    page: "ページ",
    uncertainty: "確認が必要",
    uncertaintyReasons: { unclear: "判読が不確か", conflict: "資料間で不一致", not_found: "資料に記載なし" },
    failed: "資料を読み取れませんでした。ファイルを確認して再試行してください。",
    stagingFailed: "一時アップロードに失敗しました。資料は正式記録に保存されていません。もう一度選択して再試行してください。",
    stagingFileTooLarge: "この保存先で扱える資料サイズを超えています。ファイルを小さくして再試行してください。",
  },
  zh: {
    title: "读取资料并保存正式记录",
    description: "读取完成后，清晰且无冲突的现有字段会自动写入正式记录；若缺少姓名等必填项，会保留已读取内容并提示补充后保存。保存后仍可编辑和复核。",
    descriptionCase: "读取完成后，清晰且无冲突的现有字段会自动写入正式案件记录；若缺少案件名，请补全后保存。保存后仍可编辑和复核。",
    descriptionProperty: "读取完成后，清晰且无冲突的现有字段会自动写入正式记录；若缺少物件名，候选和原件只保留在当前页面，补充物件名并保存后才会归档原件。保存后仍可编辑和复核。",
    read: "读取",
    retry: "重试未读取资料",
    readComplete: "资料读取完成",
    reading: "读取中…",
    noFiles: "请先选择资料。",
    ready: "读取完成；清晰且无冲突的字段已写入正式记录。若必填项不足，请补充后保存。",
    readyProperty: "读取完成；清晰且无冲突的字段已写入正式记录。若物件名不足，请补充物件名后保存。",
    empty: "没有可确认的候选值。尚未创建正式记录；手动填写后保存时会归档原件。",
    needsReview: "发现候选，但没有可自动保存的确定值。尚未创建正式记录，请核对内容后手动填写。",
    needsPropertyName: "发现清晰候选，但缺少物件名。候选与原件目前仅保留在当前页面；请补充物件名后保存，保存后才会归档原件。尚未创建正式记录。",
    confirm: "反映",
    confirmed: "已反映",
    reject: "不采用",
    rejected: "已拒绝",
    source: "来源",
    page: "页",
    uncertainty: "需要确认",
    uncertaintyReasons: { unclear: "文字不清晰", conflict: "文件内容不一致", not_found: "资料未记载" },
    failed: "资料读取失败。请检查文件后重试。",
    stagingFailed: "临时上传失败。资料尚未保存到正式记录，请重新选择后重试。",
    stagingFileTooLarge: "文件超过当前保存方式允许的大小，请压缩文件后重试。",
  },
  ko: {
    title: "자료를 읽고 정식 기록으로 저장",
    description: "읽기가 끝나면 명확하고 불일치가 없는 기존 항목은 정식 기록으로 자동 저장됩니다. 이름 등 필수 항목이 없으면 내용을 유지하고 보완 후 저장합니다. 저장 후에도 수정하고 다시 확인할 수 있습니다.",
    descriptionCase: "읽기가 끝나면 명확하고 불일치가 없는 기존 항목은 정식 안건 기록으로 자동 저장됩니다. 안건명이 없으면 안건명을 보완한 후 저장해 주세요. 저장 후에도 수정하고 다시 확인할 수 있습니다.",
    descriptionProperty: "읽기가 끝나면 명확하고 불일치가 없는 기존 항목은 정식 기록으로 자동 저장됩니다. 매물명이 없으면 후보와 원본은 현재 화면에만 유지되며, 매물명을 보완해 저장한 후 원본이 정식 기록에 보관됩니다. 저장 후에도 수정하고 다시 확인할 수 있습니다.",
    read: "읽기",
    retry: "읽지 못한 자료 재시도",
    readComplete: "자료 읽기 완료",
    reading: "읽는 중…",
    noFiles: "먼저 자료를 선택해 주세요.",
    ready: "읽기 완료. 명확하고 일치하는 항목을 정식 기록에 반영했습니다. 필수 항목이 없으면 보완 후 저장해 주세요.",
    readyProperty: "읽기 완료. 명확하고 일치하는 항목을 정식 기록에 반영했습니다. 매물명이 없으면 매물명을 보완한 후 저장해 주세요.",
    empty: "확인할 후보가 없습니다. 정식 기록은 만들지 않았습니다. 직접 입력해 저장하면 원본이 첨부됩니다.",
    needsReview: "후보는 있지만 자동 저장할 만큼 확실한 값이 없습니다. 정식 기록은 만들지 않았으므로 확인 후 직접 입력해 주세요.",
    needsPropertyName: "명확한 후보가 있지만 매물명이 없습니다. 후보와 원본은 현재 화면에만 유지됩니다. 매물명을 보완해 저장하면 원본이 정식 기록에 보관되며, 아직 정식 기록은 만들어지지 않았습니다.",
    confirm: "반영",
    confirmed: "반영됨",
    reject: "채택하지 않음",
    rejected: "거부됨",
    source: "출처",
    page: "페이지",
    uncertainty: "확인 필요",
    uncertaintyReasons: { unclear: "판독 불확실", conflict: "자료 간 불일치", not_found: "자료에 없음" },
    failed: "자료를 읽지 못했습니다. 파일을 확인한 뒤 다시 시도해 주세요.",
    stagingFailed: "임시 업로드에 실패했습니다. 자료는 정식 기록에 저장되지 않았습니다. 다시 선택해 시도해 주세요.",
    stagingFileTooLarge: "현재 저장 방식에서 허용하는 자료 크기를 초과했습니다. 파일을 줄여 다시 시도해 주세요.",
  },
} as const;

export function buildEntryPreviewFormData(files: readonly File[], kind: EntryPreviewKind, context?: "entry" | "case", stagedFiles: readonly EntryUploadStagedFileRef[] = [], chunk?: { fileIndex: number; chunkIndex: number; chunkProofs: Record<string, string[]> }) {
  const formData = new FormData();
  formData.set("previewKind", kind);
  if (context) formData.set("previewContext", context);
  const stagedByKey = new Set(stagedFiles.map((ref) => `${ref.fileName.normalize("NFC").trim()}:${ref.fileSizeBytes}`));
  files.forEach((file) => {
    if (!stagedByKey.has(entryFileKey(file))) formData.append("uploadFile", file);
  });
  if (stagedFiles.length) formData.set("entryStagedFiles", JSON.stringify(stagedFiles));
  if (chunk) {
    formData.set("entryPreviewFileIndex", String(chunk.fileIndex));
    formData.set("entryPreviewChunkIndex", String(chunk.chunkIndex));
    formData.set("entryPreviewChunkProofs", JSON.stringify(chunk.chunkProofs));
  }
  return formData;
}

export function applyEntryPreviewCandidate<T extends Record<string, string>>(current: T, candidate: Pick<EntryPreviewCandidate, "key" | "value">): T {
  return candidate.key in current ? { ...current, [candidate.key]: candidate.value } : current;
}

export function hasPropertyNameCandidate(candidates: readonly Pick<EntryPreviewCandidate, "key" | "value">[]): boolean {
  return candidates.some((candidate) => candidate.key === "name" && candidate.value.trim().length > 0);
}

export function mergeEntryPreviewStates(previous: EntryPreviewState | undefined, incoming: EntryPreviewState): EntryPreviewState {
  const candidates = new Map<string, EntryPreviewCandidate>();
  for (const candidate of previous?.candidates ?? []) candidates.set(candidate.id, candidate);
  for (const candidate of incoming.candidates) candidates.set(candidate.id, candidate);
  const readProofs = { ...(previous?.readProofs ?? {}), ...(incoming.readProofs ?? {}) };
  const chunkProofs = { ...(previous?.chunkProofs ?? {}), ...(incoming.chunkProofs ?? {}) };
  return {
    ...incoming,
    candidates: [...candidates.values()],
    readFileKeys: [...new Set([...(previous?.readFileKeys ?? []), ...incoming.readFileKeys])],
    ...(Object.keys(readProofs).length > 0 ? { readProofs } : {}),
    ...(Object.keys(chunkProofs).length > 0 ? { chunkProofs } : {}),
    ...(incoming.chunkProgress ? { chunkProgress: incoming.chunkProgress } : previous?.chunkProgress ? { chunkProgress: previous.chunkProgress } : {}),
  };
}

export function getUnreadEntryFiles(files: readonly File[], readFileKeys: readonly string[]): File[] {
  const read = new Set(readFileKeys);
  return files.filter((file) => !read.has(entryFileKey(file)));
}

export function EntryPreview({ files, kind, context, locale, compact = false, onConfirm, onApplyCandidate, onApplyPropertyCandidate, onLocateCandidate, onReadFileKeys, onStagedFiles, onStagingPending, onReadComplete }: EntryPreviewProps) {
  const text = copy[locale];
  const [preview, setPreview] = useState<{ files: File[]; kind: EntryPreviewKind; context?: "entry" | "case"; state: EntryPreviewState }>();
  const [decisions, setDecisions] = useState<{ files: File[]; kind: EntryPreviewKind; context?: "entry" | "case"; values: Record<string, "auto_saved" | "confirmed" | "rejected"> }>();
  const [propertyApplied, setPropertyApplied] = useState<{ files: File[]; candidateIds: string[] }>();
  const [pending, startTransition] = useTransition();
  const requestIdRef = useRef(0);
  const pendingRef = useRef(false);
  const stagedFilesRef = useRef<EntryUploadStagedFileRef[]>([]);

  useEffect(() => {
    requestIdRef.current += 1;
    pendingRef.current = false;
    onStagingPending?.(false);
    const priorStagedFiles = stagedFilesRef.current;
    stagedFilesRef.current = [];
    onStagedFiles?.([]);
    if (priorStagedFiles.length) {
      void Promise.all(priorStagedFiles.map((ref) => fetch(`/api/entry-staging?id=${encodeURIComponent(ref.id)}`, { method: "DELETE" }).catch(() => undefined)));
    }
    onReadFileKeys([]);
  // The callback belongs to the parent form; file object identity, rather than callback identity, resets read keys.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files, kind, context]);

  const read = () => {
    if (pending || pendingRef.current) return;
    if (!files.length) {
      setPreview({ files, kind, context, state: { status: "error", candidates: [], readFileKeys: [], message: text.noFiles } });
      onReadFileKeys([]);
      return;
    }
    const previous = preview?.files === files && preview.kind === kind && preview.context === context ? preview.state : undefined;
    const readFileKeys = new Set(previous?.readFileKeys ?? []);
    const unread = getUnreadEntryFiles(files, [...readFileKeys]);
    const filesToRead = unread.length === 0 && previous?.candidates.length === 0 ? files : unread;
    if (!filesToRead.length) return;
    const requestId = ++requestIdRef.current;
    pendingRef.current = true;
    onStagingPending?.(true);
    startTransition(() => {
      void (async () => {
        // Stage every entry kind before reading. The reader then receives only
        // short, one-chunk Server Action requests; the browser keeps the
        // staged bytes private and submits the next chunk only after the
        // previous chunk proof has been verified by the server.
        const existingStagedKeys = new Set(stagedFilesRef.current.map((ref) => `${ref.fileName}:${ref.fileSizeBytes}`));
        const filesToStage = filesToRead.filter((file) => !existingStagedKeys.has(entryFileKey(file)));
        const staged = filesToStage.length ? await stageEntryUploadFiles(filesToStage) : [];
        if (staged.length) {
          const byKey = new Map(stagedFilesRef.current.map((ref) => [`${ref.fileName}:${ref.fileSizeBytes}`, ref]));
          for (const ref of staged) byKey.set(`${ref.fileName}:${ref.fileSizeBytes}`, ref);
          stagedFilesRef.current = [...byKey.values()];
          onStagedFiles?.(stagedFilesRef.current);
        }
        const refsForRequest = stagedFilesRef.current.filter((ref) => filesToRead.some((file) => entryFileKey(file) === `${ref.fileName}:${ref.fileSizeBytes}`));
        let workingState = previous;
        for (let fileIndex = 0; fileIndex < filesToRead.length; fileIndex += 1) {
          let chunkIndex = 0;
          while (true) {
            const formData = buildEntryPreviewFormData(filesToRead, kind, context, refsForRequest, {
              fileIndex,
              chunkIndex,
              chunkProofs: workingState?.chunkProofs ?? {},
            });
            const result = await previewEntryDocumentsAction(formData);
            workingState = mergeEntryPreviewStates(workingState, result);
            if (result.status === "error") return workingState;
            const progress = result.chunkProgress;
            if (!progress || progress.fileIndex !== fileIndex || progress.complete) break;
            chunkIndex = progress.chunkIndex + 1;
          }
        }
        return workingState ?? { status: "error", candidates: [], readFileKeys: [], message: text.failed };
      })().then((result) => {
        if (requestId !== requestIdRef.current) return;
        const merged = mergeEntryPreviewStates(previous, result);
        setPreview({ files, kind, context, state: merged });
        const propertyReview = kind === "property" && context !== "case";
        const safeCandidates = propertyReview ? [] : safeEntryPreviewCandidates(merged.candidates);
        if (!propertyReview) setDecisions((current) => ({ files, kind, context, values: {
          ...(current?.files === files && current.kind === kind && current.context === context ? current.values : {}),
          ...Object.fromEntries(safeCandidates.map((candidate) => [candidate.id, "auto_saved" as const])),
        } }));
        onReadFileKeys(merged.readFileKeys);
        for (const candidate of safeCandidates) onConfirm(candidate);
        if (result.status === "ready" && merged.readFileKeys.length === files.length && safeCandidates.length > 0) onReadComplete?.(merged);
      }).catch((error) => {
        if (requestId !== requestIdRef.current) return;
        const stagingFailure = error instanceof Error && error.message.startsWith("entry_upload_staging_");
        const merged = mergeEntryPreviewStates(previous, { status: "error", candidates: [], readFileKeys: [], ...(stagingFailure ? { errorCode: error.message, message: error.message === "entry_upload_staging_file_too_large" ? text.stagingFileTooLarge : text.stagingFailed } : { message: text.failed }) });
        setPreview({ files, kind, context, state: merged });
        onReadFileKeys(merged.readFileKeys);
      }).finally(() => {
        if (requestId === requestIdRef.current) {
          pendingRef.current = false;
          onStagingPending?.(false);
        }
      });
    });
  };

  const activePreview = preview?.files === files && preview.kind === kind && preview.context === context ? preview.state : undefined;
  const activeDecisions = decisions?.files === files && decisions.kind === kind && decisions.context === context ? decisions.values : {};
  const unreadFiles = getUnreadEntryFiles(files, activePreview?.readFileKeys ?? []);
  const allFilesRead = files.length > 0 && unreadFiles.length === 0 && Boolean(activePreview?.candidates.length);
  const safeCandidates = activePreview ? safeEntryPreviewCandidates(activePreview.candidates) : [];
  const selectableCandidateIds = new Set(activePreview ? selectableEntryPreviewCandidates(activePreview.candidates).map((candidate) => candidate.id) : []);
  const safeCandidateCount = safeCandidates.length;
  const hasPropertyName = kind !== "property" || hasPropertyNameCandidate(safeCandidates);
  const description = context === "case" ? text.descriptionCase : kind === "property" ? text.descriptionProperty : text.description;
  const ready = kind === "property" ? text.readyProperty : text.ready;
  const propertyReview = kind === "property" && context !== "case" && Boolean(onApplyPropertyCandidate);
  const appliedPropertyCandidateIds = propertyApplied?.files === files ? propertyApplied.candidateIds : [];

  return (
    <section aria-labelledby="entry-preview-heading" aria-busy={pending} className={compact ? "space-y-2" : "space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/50 p-4"}>
      <input type="hidden" name="entryReadProofs" value={JSON.stringify(activePreview?.readProofs ?? {})} />
      <input type="hidden" name="entryPreviewDecisions" value={JSON.stringify(activeDecisions)} />
      <div className="flex items-center gap-2">
        <h2 id="entry-preview-heading" tabIndex={-1} className="text-sm font-black text-slate-950 outline-none">{propertyReview ? locale === "zh" ? "读取资料并确认填入" : locale === "ko" ? "자료를 읽고 확인하여 입력" : "資料を読み取り確認して入力" : text.title}</h2>
        <HelpHint id="entry-preview-help" label={propertyReview ? locale === "zh" ? "读取资料并确认填入" : locale === "ko" ? "자료를 읽고 확인하여 입력" : "資料を読み取り確認して入力" : text.title} size="lg">{propertyReview ? locale === "zh" ? "识别后逐项选取或修改，点勾填入表单，再点击保存建立正式记录。" : locale === "ko" ? "인식 후 각 항목을 선택하거나 수정하고 체크하여 양식에 입력한 뒤 저장해 정식 기록을 만듭니다." : "読み取り後、候補を選択または修正し、チェックしてフォームに入力します。正式記録は保存ボタンで作成します。" : description}</HelpHint>
      </div>
      <button type="button" onClick={read} disabled={pending || allFilesRead} className="min-h-11 rounded-lg bg-indigo-700 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-800 disabled:cursor-wait disabled:opacity-60">
        {pending ? <span role="status" className="inline-flex items-center gap-2"><span aria-hidden="true" className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />{text.reading}</span> : allFilesRead ? text.readComplete : activePreview?.status === "error" && activePreview.readFileKeys.length > 0 ? text.retry : text.read}
      </button>
      {activePreview?.message ? <p role={activePreview.status === "error" ? "alert" : "status"} data-error-code={activePreview.status === "error" ? activePreview.errorCode : undefined} className={`text-xs font-bold ${activePreview.status === "error" ? "text-rose-700" : "text-amber-700"}`}>{activePreview.message}</p> : null}
      {propertyReview && activePreview && (activePreview.status === "ready" || activePreview.candidates.length > 0) ? (
        <PropertyEntryCandidateReview candidates={activePreview.candidates} appliedCandidateIds={appliedPropertyCandidateIds} locale={locale} onApply={(key, value, source) => {
          if (!onApplyPropertyCandidate?.(key, value)) return false;
          const handledIds = activePreview.candidates.filter((candidate) => candidate.key === key).map((candidate) => candidate.id);
          setPropertyApplied((current) => ({ files, candidateIds: [...new Set([...(current?.files === files ? current.candidateIds : []), ...handledIds])] }));
          if (source) setDecisions((current) => ({ files, kind, context, values: { ...(current?.files === files && current.kind === kind && current.context === context ? current.values : {}), [source.id]: "confirmed" } }));
          return true;
        }} />
      ) : null}
      {!propertyReview && activePreview && (activePreview.status === "ready" || activePreview.candidates.length > 0) ? (
        <div className="space-y-2" aria-live="polite">
          {safeCandidateCount > 0 && hasPropertyName ? <p className="text-xs font-semibold text-slate-700">{ready}</p> : safeCandidateCount > 0 && kind === "property" ? <p className="text-xs font-semibold text-amber-800">{text.needsPropertyName}</p> : activePreview.candidates.length > 0 ? <p className="text-xs font-semibold text-amber-800">{text.needsReview}</p> : null}
          {activePreview.status === "ready" && activePreview.candidates.length === 0 ? <p className="text-xs text-slate-600">{text.empty}</p> : activePreview.candidates.length > 0 ? (
            <ul className="divide-y divide-slate-100 overflow-hidden rounded-lg border border-indigo-100 bg-white">
              {activePreview.candidates.map((candidate) => {
                const canApplyCandidate = Boolean(onApplyCandidate && selectableCandidateIds.has(candidate.id));
                const applyLabel = locale === "zh" ? "选用并保存" : locale === "ko" ? "선택 후 저장" : "選択して保存";
                return (
                  <li key={candidate.id} className="grid gap-0.5 px-3 py-2 text-xs sm:grid-cols-[minmax(8rem,0.25fr)_minmax(0,1fr)_auto] sm:gap-x-3">
                    <span className="font-bold text-slate-950">{candidate.label}</span>
                    <span className="min-w-0 break-words text-slate-800">{canApplyCandidate ? <button type="button" onClick={() => onApplyCandidate?.(candidate, activePreview)} className="text-left font-semibold text-[#0046ad] underline decoration-dotted underline-offset-2 hover:text-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0046ad]" aria-label={locale === "zh" ? `采用并保存${candidate.label}` : locale === "ko" ? `${candidate.label} 선택 후 저장` : `${candidate.label}を選択して保存`}><span>{candidate.value}</span><span className="ml-2 text-[10px] font-bold no-underline">· {applyLabel}</span></button> : candidate.value}</span>
                    {onLocateCandidate && !canApplyCandidate ? <button type="button" onClick={() => onLocateCandidate(candidate)} className="min-h-8 justify-self-start rounded-md border border-slate-200 px-2 py-1 text-[11px] font-bold text-[#0046ad] hover:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0046ad] sm:col-start-3 sm:row-span-2 sm:row-start-1">{locale === "zh" ? "定位字段" : locale === "ko" ? "필드로 이동" : "項目へ移動"}</button> : null}
                    <span className="text-[11px] text-slate-500 sm:col-start-1 sm:col-span-2">{candidate.fileName}{candidate.pageNumber == null ? "" : ` · ${text.page} ${candidate.pageNumber}`}{candidate.uncertainty && candidate.uncertainty !== "clear" ? ` · ${text.uncertaintyReasons[candidate.uncertainty as keyof typeof text.uncertaintyReasons] ?? text.uncertainty}` : ""}</span>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
