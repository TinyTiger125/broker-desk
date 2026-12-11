"use client";

import { useMemo, useState } from "react";
import { useFormStatus } from "react-dom";
import { saveExtractionReviewAction } from "@/app/actions";
import type { CaseMergeCandidateSummary } from "@/lib/case-merge";
import { getCaseFieldDefinition } from "@/lib/case-field-catalog";
import {
  buildPersistedExtractionReviewState,
  getExtractionReviewFieldId,
  type PersistedExtractionReviewItem,
} from "@/lib/extraction-review-materialization";
import type { ExtractedInputField, InputFileExtractionResult } from "@/lib/input-file-extractor";
import type { Locale } from "@/lib/locale";

type LocalReviewStatus = "suggested" | "accepted" | "edited" | "unknown" | "rejected";

export type ExtractionReviewDecision = {
  fieldId: string;
  reviewStatus: LocalReviewStatus;
  editedValue?: string;
};

type ReviewItem = ExtractedInputField & {
  groupKey: ExtractionGroupKey;
};

type ExtractionGroupKey = "property" | "parties" | "transaction" | "disclosure" | "needsReview";

const GROUP_ORDER: ExtractionGroupKey[] = ["property", "parties", "transaction", "disclosure", "needsReview"];

function tr(locale: Locale, values: Record<Locale, string>) {
  return values[locale];
}

function getGroupKey(field: ExtractedInputField): ExtractionGroupKey {
  const key = field.fieldKey.toLowerCase();
  if (key.startsWith("questionnaire.")) return "disclosure";
  if (
    key.includes("seller") ||
    key.includes("buyer") ||
    key.includes("owner") ||
    key.includes("broker") ||
    key.includes("agent")
  ) {
    return "parties";
  }
  if (
    key.includes("price") ||
    key.includes("deposit") ||
    key.includes("payment") ||
    key.includes("balance") ||
    key.includes("transaction")
  ) {
    return "transaction";
  }
  if (
    key.includes("property") ||
    key.includes("building") ||
    key.includes("unit") ||
    key.includes("area") ||
    key.includes("location") ||
    key.includes("address") ||
    key.includes("structure")
  ) {
    return "property";
  }
  return "needsReview";
}

function getGroupLabel(locale: Locale, groupKey: ExtractionGroupKey) {
  const labels: Record<ExtractionGroupKey, Record<Locale, string>> = {
    property: { ja: "物件", zh: "物件", ko: "매물" },
    parties: { ja: "関係者", zh: "客户 / 关系人", ko: "관계자" },
    transaction: { ja: "条件", zh: "条件", ko: "조건" },
    disclosure: { ja: "告知", zh: "告知", ko: "고지" },
    needsReview: { ja: "その他", zh: "其他", ko: "기타" },
  };
  return labels[groupKey][locale];
}

function getBusinessFieldLabel(locale: Locale, fieldKey: string) {
  const definition = getCaseFieldDefinition(fieldKey);
  if (definition?.label) return definition.label;
  return tr(locale, { ja: "確認項目", zh: "资料项目", ko: "확인 항목" });
}

function getStatusLabel(locale: Locale, status: LocalReviewStatus) {
  const labels: Record<LocalReviewStatus, Record<Locale, string>> = {
    suggested: { ja: "未確認", zh: "待核对", ko: "확인 필요" },
    accepted: { ja: "確認済み", zh: "已确认", ko: "확인됨" },
    edited: { ja: "修正済み", zh: "已修正", ko: "수정됨" },
    unknown: { ja: "保留", zh: "暂缓", ko: "보류" },
    rejected: { ja: "保存しない", zh: "不保存", ko: "저장 안 함" },
  };
  return labels[status][locale];
}

function getStatusClass(status: LocalReviewStatus, implicitNormal = false) {
  if (implicitNormal) return "bd-status-pill bd-status-pill-neutral";
  if (status === "accepted") return "bd-status-pill bd-status-pill-success";
  if (status === "edited") return "bd-status-pill bd-status-pill-info";
  if (status === "unknown") return "bd-status-pill bd-status-pill-neutral";
  if (status === "rejected") return "bd-status-pill bd-status-pill-danger";
  return "bd-status-pill bd-status-pill-warning";
}

function getMethodLabel(locale: Locale, method: ExtractedInputField["method"]) {
  if (method === "rule") {
    return tr(locale, { ja: "表の読み取り", zh: "表格读取", ko: "표 읽기" });
  }
  if (method === "ocr") {
    return tr(locale, { ja: "画像の読み取り", zh: "图片读取", ko: "이미지 읽기" });
  }
  if (method === "ai") {
    return tr(locale, { ja: "AI候補", zh: "AI 候选", ko: "AI 후보" });
  }
  return method;
}

function getSourceLabel(field: ExtractedInputField) {
  return field.sourceCell ?? field.sourceRange ?? "-";
}

function getFieldValue(field: ExtractedInputField) {
  return field.normalizedValue || field.value;
}

function getFieldReviewStatus(field: ExtractedInputField): LocalReviewStatus {
  const status = (field as unknown as { reviewStatus?: LocalReviewStatus }).reviewStatus;
  return status === "accepted" || status === "edited" || status === "unknown" || status === "rejected" ? status : "suggested";
}

function hasReadableValue(field: ExtractedInputField) {
  return getFieldValue(field).trim().length > 0;
}

/**
 * Keep the day-to-day queue focused on values that actually need a decision.
 * The extractor currently exposes confidence and readability as the reliable
 * signals; explicit conflicts and target ambiguity remain in the existing
 * merge/field review metadata and are never silently accepted here.
 */
function isExceptionField(field: ExtractedInputField) {
  const status = getFieldReviewStatus(field);
  if (status === "unknown") return true;
  if (status === "accepted" || status === "edited" || status === "rejected") return false;
  return !hasReadableValue(field) || field.confidence < 0.65;
}

function isImplicitNormalField(field: ExtractedInputField, explicitStatus: LocalReviewStatus | undefined) {
  return !explicitStatus && getFieldReviewStatus(field) === "suggested" && !isExceptionField(field);
}

function getEffectiveReviewStatus(field: ExtractedInputField, explicitStatus: LocalReviewStatus | undefined): LocalReviewStatus {
  return explicitStatus ?? (isImplicitNormalField(field, explicitStatus) ? "accepted" : getFieldReviewStatus(field));
}

function getDisplayReviewStatus(field: ExtractedInputField, explicitStatus: LocalReviewStatus | undefined): LocalReviewStatus {
  return isImplicitNormalField(field, explicitStatus) ? "suggested" : getEffectiveReviewStatus(field, explicitStatus);
}

function getDisplayStatusLabel(locale: Locale, status: LocalReviewStatus, implicitNormal: boolean) {
  if (implicitNormal) {
    return tr(locale, {
      ja: "読み取り済み・最終確認で採用",
      zh: "正常读取，最终确认时采用",
      ko: "정상 판독 · 최종 확인 시 채택",
    });
  }
  return getStatusLabel(locale, status);
}

export function buildExtractionReviewDecisions(
  items: ExtractedInputField[],
  reviewStatuses: Record<string, LocalReviewStatus> = {},
  editedValues: Record<string, string> = {},
): ExtractionReviewDecision[] {
  return items.map((field) => {
    const fieldId = getExtractionReviewFieldId(field);
    const explicitStatus = reviewStatuses[fieldId];
    const reviewStatus = getEffectiveReviewStatus(field, explicitStatus);
    return {
      fieldId,
      reviewStatus,
      editedValue: reviewStatus === "edited" ? editedValues[fieldId] ?? field.normalizedValue ?? field.value : undefined,
    };
  });
}

function getFieldPriority(field: ExtractedInputField) {
  if (!hasReadableValue(field)) return 0;
  if (field.confidence < 0.65) return 1;
  return 2;
}

function isResolvedStatus(status: LocalReviewStatus) {
  return status === "accepted" || status === "edited" || status === "rejected";
}

function isConfirmedStatus(status: LocalReviewStatus) {
  return status === "accepted" || status === "edited";
}

function SaveReviewButton({
  locale,
  mode,
  disabled = false,
}: {
  locale: Locale;
  mode: "append" | "merge" | "new";
  disabled?: boolean;
}) {
  const { pending } = useFormStatus();
  const defaultLabel =
    mode === "append"
      ? tr(locale, { ja: "確認して現在の案件に追加", zh: "确认并追加到当前案件", ko: "확인 후 현재 안건에 추가" })
      : mode === "merge"
        ? tr(locale, { ja: "確認して選択した案件に統合", zh: "确认并合并到所选案件", ko: "확인 후 선택한 안건에 병합" })
        : tr(locale, { ja: "確認して新しい案件として保存", zh: "确认并保存为新案件", ko: "확인 후 새 안건으로 저장" });

  return (
    <button
      type="submit"
      disabled={pending || disabled}
      aria-busy={pending || undefined}
      aria-live="polite"
      className="bd-primary-action inline-flex min-w-48 items-center justify-center gap-2 px-4 py-2"
    >
      {pending ? <span aria-hidden="true" className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/35 border-t-white" /> : null}
      {pending
        ? tr(locale, { ja: "保存中…", zh: "正在保存...", ko: "저장 중..." })
        : defaultLabel}
    </button>
  );
}

export function InputExtractionReview({
  extraction,
  locale,
  importJobId,
  mergeCandidates = [],
  targetCaseId,
  persistedReviewItems = [],
}: {
  extraction: InputFileExtractionResult;
  locale: Locale;
  importJobId: string;
  mergeCandidates?: CaseMergeCandidateSummary[];
  targetCaseId?: string;
  persistedReviewItems?: readonly PersistedExtractionReviewItem[];
}) {
  const items = useMemo<ReviewItem[]>(
    () =>
      extraction.fields
        .map((field) => ({
          ...field,
          groupKey: getGroupKey(field),
        }))
        .sort((a, b) => {
          const priorityDifference = getFieldPriority(a) - getFieldPriority(b);
          if (priorityDifference !== 0) return priorityDifference;
          if (a.fieldKey === b.fieldKey) return 0;
          return a.fieldKey < b.fieldKey ? -1 : 1;
        }),
    [extraction.fields],
  );
  const groupedItems = useMemo(
    () =>
      GROUP_ORDER.map((groupKey) => ({
        groupKey,
        label: getGroupLabel(locale, groupKey),
        items: items.filter((item) => item.groupKey === groupKey),
      })).filter((group) => group.items.length > 0),
    [items, locale],
  );
  const persistedReviewState = useMemo(
    () => buildPersistedExtractionReviewState(extraction.fields, persistedReviewItems, importJobId),
    [extraction.fields, importJobId, persistedReviewItems],
  );
  const [reviewStatuses, setReviewStatuses] = useState<Record<string, LocalReviewStatus>>(
    () => persistedReviewState.statusByFieldId,
  );
  const [editedValues, setEditedValues] = useState<Record<string, string>>(
    () => persistedReviewState.editedValueByFieldId,
  );
  const [selectedMergeCaseId, setSelectedMergeCaseId] = useState("");
  const [mergeConfirmed, setMergeConfirmed] = useState(false);
  const [reviewMode, setReviewMode] = useState<"pending" | "all">("pending");
  const [settlingFieldIds, setSettlingFieldIds] = useState<Set<string>>(() => new Set());
  const [confirmationNotice, setConfirmationNotice] = useState<{ id: string; label: string } | null>(null);
  const [recentlyConfirmedIds, setRecentlyConfirmedIds] = useState<Set<string>>(() => new Set());
  const extractionStats = useMemo(() => {
    const readable = items.filter(hasReadableValue).length;
    const empty = items.length - readable;
    const lowConfidence = items.filter((field) => hasReadableValue(field) && field.confidence < 0.65).length;
    return { readable, empty, lowConfidence };
  }, [items]);
  const reviewDecisionsJson = useMemo(
    () => JSON.stringify(buildExtractionReviewDecisions(items, reviewStatuses, editedValues)),
    [editedValues, items, reviewStatuses],
  );
  const reviewCounts = useMemo(() => {
    return {
      pending: items.filter((field) => {
        const id = getExtractionReviewFieldId(field);
        const status = getEffectiveReviewStatus(field, reviewStatuses[id]);
        return !isResolvedStatus(status);
      }).length,
    };
  }, [items, reviewStatuses]);
  const selectedMergeCandidate = useMemo(
    () => mergeCandidates.find((candidate) => candidate.caseId === selectedMergeCaseId),
    [mergeCandidates, selectedMergeCaseId],
  );
  const confirmedValueCount = useMemo(
    () =>
      items.filter((field) => {
        const id = getExtractionReviewFieldId(field);
        const status = getEffectiveReviewStatus(field, reviewStatuses[id]);
        return isConfirmedStatus(status);
      }).length,
    [items, reviewStatuses],
  );
  const visibleGroups = useMemo(
    () =>
      groupedItems
        .map((group) => ({
          ...group,
          items:
            reviewMode === "all"
              ? group.items
              : group.items.filter((field) => {
                  const id = getExtractionReviewFieldId(field);
                  const status = getEffectiveReviewStatus(field, reviewStatuses[id]);
                  return isExceptionField(field) && (!isResolvedStatus(status) || settlingFieldIds.has(id));
                }),
        }))
        .filter((group) => group.items.length > 0),
    [groupedItems, reviewMode, reviewStatuses, settlingFieldIds],
  );

  function setStatus(field: ExtractedInputField, status: LocalReviewStatus) {
    const id = getExtractionReviewFieldId(field);
    setReviewStatuses((current) => ({ ...current, [id]: status }));
    if (status === "edited") {
      setEditedValues((current) => ({ ...current, [id]: current[id] ?? field.normalizedValue ?? field.value }));
    }
  }

  function confirmField(field: ExtractedInputField) {
    const id = getExtractionReviewFieldId(field);
    const readValue = getFieldValue(field);
    const nextValue = editedValues[id] ?? readValue;
    if (!nextValue.trim()) {
      setReviewStatuses((current) => ({ ...current, [id]: "unknown" }));
      return;
    }
    setReviewStatuses((current) => ({
      ...current,
      [id]: nextValue === readValue ? "accepted" : "edited",
    }));
    setSettlingFieldIds((current) => {
      const next = new Set(current);
      next.add(id);
      return next;
    });
    setConfirmationNotice({ id, label: field.label });
    setRecentlyConfirmedIds((current) => new Set(current).add(id));
    window.setTimeout(() => {
      setSettlingFieldIds((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    }, 760);
    window.setTimeout(() => {
      setRecentlyConfirmedIds((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    }, 1500);
    window.setTimeout(() => {
      setConfirmationNotice((current) => (current?.id === id ? null : current));
    }, 2200);
  }

  return (
    <form action={saveExtractionReviewAction} className="space-y-4">
      <input type="hidden" name="jobId" value={importJobId} />
      <input type="hidden" name="reviewDecisionsJson" value={reviewDecisionsJson} />
      <input type="hidden" name="mergeTargetCaseId" value={selectedMergeCaseId} />
      {targetCaseId ? <input type="hidden" name="targetCaseId" value={targetCaseId} /> : null}
      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[11px] font-black uppercase tracking-wider text-blue-700">
                {tr(locale, { ja: "読み取り完了", zh: "读取完成", ko: "읽기 완료" })}
              </p>
              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                {tr(locale, { ja: "値を確認できます", zh: "可核对读取值", ko: "판독값 확인 가능" })}
              </span>
            </div>
            <h3 className="mt-1 text-lg font-black text-slate-950">{extraction.documentTypeLabel}</h3>
            <p className="mt-1 truncate text-xs text-slate-500">{extraction.sourceFilename}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
            <span className="rounded-lg bg-slate-100 px-3 py-2 text-slate-700">
              {tr(locale, { ja: "読み取り値", zh: "读取值", ko: "판독값" })} {extractionStats.readable}
            </span>
            <span className="rounded-lg bg-rose-50 px-3 py-2 text-rose-700">
              {tr(locale, { ja: "未読み取り", zh: "未读取", ko: "미판독" })} {extractionStats.empty}
            </span>
            {extractionStats.lowConfidence > 0 ? (
              <span className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800">
                {tr(locale, { ja: "要確認", zh: "需仔细核对", ko: "주의 확인" })} {extractionStats.lowConfidence}
              </span>
            ) : null}
          </div>
        </div>
      </section>

      {targetCaseId ? (
        <section className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
          <h4 className="text-sm font-bold text-emerald-950">
            {tr(locale, { ja: "この案件へ追加", zh: "追加到当前案件", ko: "현재 안건에 추가" })}
          </h4>
          <p className="mt-1 text-xs leading-5 text-emerald-900">
            {tr(locale, {
              ja: "保存すると、採用・修正した項目だけを開いている案件へ反映します。",
              zh: "保存后，只会把采用和修正后的项目写入当前案件。",
              ko: "저장하면 채택/수정한 항목만 현재 안건에 반영합니다.",
            })}
          </p>
        </section>
      ) : (
        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h4 className="text-sm font-bold text-slate-950">
                {tr(locale, { ja: "保存先", zh: "保存位置", ko: "저장 위치" })}
              </h4>
              <p className="mt-1 text-xs text-slate-600">
                {tr(locale, {
                  ja: "同じ案件と思われるものがある場合は、保存前にここで選択します。",
                  zh: "如果可能属于已有案件，保存前在这里选择。",
                  ko: "기존 안건 후보가 있으면 저장 전에 여기서 선택합니다.",
                })}
              </p>
            </div>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-[11px] font-bold text-slate-700">
              {mergeCandidates.length > 0
                ? tr(locale, { ja: "既存案件の可能性あり", zh: "可能属于已有案件", ko: "기존 안건 가능성 있음" })
                : tr(locale, { ja: "新規保存", zh: "新建保存", ko: "신규 저장" })}
            </span>
          </div>

          <div className="mt-3 space-y-2">
            <label className={`block rounded-lg border p-3 ${selectedMergeCaseId ? "border-slate-200 bg-slate-50" : "border-indigo-200 bg-indigo-50"}`}>
              <span className="flex items-start gap-2">
                <input
                  type="radio"
                  name="mergeMode"
                  value="new"
                  checked={!selectedMergeCaseId}
                  onChange={() => {
                    setSelectedMergeCaseId("");
                    setMergeConfirmed(false);
                  }}
                  className="mt-0.5"
                />
                <span>
                  <span className="block text-sm font-bold text-slate-900">
                    {tr(locale, { ja: "新しい案件として保存", zh: "保存为新案件", ko: "새 안건으로 저장" })}
                  </span>
                  <span className="mt-1 block text-xs text-slate-600">
                    {tr(locale, { ja: "既存案件に入れない資料はこちら。", zh: "不追加到已有案件时选择这里。", ko: "기존 안건에 넣지 않을 때 선택합니다." })}
                  </span>
                </span>
              </span>
            </label>

            {mergeCandidates.map((candidate) => (
              <label
                key={candidate.caseId}
                className={`block rounded-lg border p-3 ${
                  selectedMergeCaseId === candidate.caseId ? "border-emerald-300 bg-emerald-50" : "border-slate-200 bg-white"
                }`}
              >
                <span className="flex items-start gap-2">
                  <input
                    type="radio"
                    name="mergeMode"
                    value="merge"
                    checked={selectedMergeCaseId === candidate.caseId}
                    onChange={() => {
                      setSelectedMergeCaseId(candidate.caseId);
                      setMergeConfirmed(false);
                    }}
                    className="mt-0.5"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">{candidate.caseTitle}</span>
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                        {tr(locale, { ja: "参考度", zh: "参考度", ko: "참고도" })} {candidate.confidenceScore}%
                      </span>
                    </span>
                    <span className="mt-1 block text-xs text-slate-600">
                      {candidate.matchReasons.join(" / ")}
                      {candidate.conflictFields.length > 0
                        ? ` / ${tr(locale, { ja: "相違", zh: "不同", ko: "차이" })}: ${candidate.conflictFields.length}`
                        : ""}
                    </span>
                    <span className="mt-1 block text-[11px] text-slate-500">
                      {tr(locale, { ja: "既存資料", zh: "已有资料", ko: "기존 자료" })}: {candidate.sourceCount}
                      {" / "}
                      {tr(locale, { ja: "一致した内容", zh: "相同内容", ko: "일치한 내용" })}: {candidate.matchedFieldCount}
                    </span>
                    {candidate.conflictDetails.length > 0 ? (
                      <span className="mt-2 block rounded-md border border-amber-200 bg-amber-50 p-2 text-[11px] text-amber-900">
                        <span className="block font-bold">
                          {tr(locale, { ja: "異なる内容", zh: "不同之处", ko: "다른 내용" })}
                        </span>
                        {candidate.conflictDetails.slice(0, 3).map((detail) => (
                          <span key={detail.fieldKey} className="mt-1 block">
                            {getBusinessFieldLabel(locale, detail.fieldKey)}: {detail.existingValue} / {detail.incomingValue}
                          </span>
                        ))}
                      </span>
                    ) : null}
                  </span>
                </span>
              </label>
            ))}
          </div>

          {selectedMergeCaseId ? (
            <label className="mt-3 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
              <input
                type="checkbox"
                name="mergeConfirm"
                required
                checked={mergeConfirmed}
                onChange={(event) => setMergeConfirmed(event.target.checked)}
                className="mt-0.5"
              />
              <span>
                {tr(locale, {
                  ja: "照合理由と差分を確認しました。この資料を選択した既存案件へ追加し、合併履歴を残します。",
                  zh: "我已确认归属依据和差异；将这份资料追加到所选案件，并保留合并历史。",
                  ko: "대조 이유와 차이를 확인했습니다. 이 자료를 선택한 기존 안건에 추가하고 합병 이력을 남깁니다.",
                })}
              </span>
            </label>
          ) : null}
        </section>
      )}

      <section aria-live="polite" className="bd-review-save-bar rounded-xl border p-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-950">
              {tr(locale, { ja: "確認して保存", zh: "确认并保存", ko: "확인 후 저장" })}
            </p>
            <p className="mt-1 text-xs leading-5 text-slate-700">
              {targetCaseId
                ? tr(locale, {
                    ja: "開いている案件へ、今回確認した内容だけを追加します。",
                    zh: "将本次已确认的信息追加到当前案件。",
                    ko: "이번에 확인한 정보만 현재 안건에 추가합니다.",
                  })
                : selectedMergeCandidate
                  ? tr(locale, {
                      ja: `確認した内容を「${selectedMergeCandidate.caseTitle}」へ追加し、資料と統合履歴を残します。`,
                      zh: `将本次已确认的信息追加到「${selectedMergeCandidate.caseTitle}」，并保留原始资料和合并记录。`,
                      ko: `이번에 확인한 정보를 '${selectedMergeCandidate.caseTitle}'에 추가하고 원본 자료와 병합 기록을 남깁니다.`,
                    })
                  : tr(locale, {
                      ja: "確認後の内容を新しい案件として保存します。",
                      zh: "将本次已确认的信息保存为新案件。",
                      ko: "이번에 확인한 정보를 새 안건으로 저장합니다.",
                    })}
            </p>
            <p className="mt-1 text-xs font-medium text-slate-600">
              {tr(locale, {
                ja: `保存対象 ${confirmedValueCount} 項目。未確定 ${reviewCounts.pending} 項目と不採用の内容は保存しません。`,
                zh: `将写入 ${confirmedValueCount} 项已确认信息；${reviewCounts.pending} 项待处理及不采用内容不会写入。`,
                ko: `확정 ${confirmedValueCount}항목을 저장합니다. 미확정 ${reviewCounts.pending}항목과 미채택 내용은 저장하지 않습니다.`,
              })}
            </p>
            <p className="mt-1 text-xs font-semibold text-slate-700">
              {tr(locale, {
                ja: "確認後、通常の読み取り項目はまとめて保存します。未読み取り・拒否・保留の項目は保存しません。",
                zh: "确认后，正常读取的信息将一并写入；未读取、拒绝和仍待处理的信息不会写入。",
                ko: "확인 후 정상 판독 정보는 한 번에 저장합니다. 미판독·거부·보류 항목은 저장하지 않습니다.",
              })}
            </p>
            {selectedMergeCaseId && !mergeConfirmed ? (
              <p className="mt-2 text-xs font-bold text-amber-700">
                {tr(locale, {
                  ja: "統合確認にチェックを入れると実行できます。",
                  zh: "勾选合并确认后即可执行。",
                  ko: "병합 확인을 체크하면 실행할 수 있습니다.",
                })}
              </p>
            ) : null}
          </div>
          <SaveReviewButton
            locale={locale}
            mode={targetCaseId ? "append" : selectedMergeCaseId ? "merge" : "new"}
            disabled={Boolean(selectedMergeCaseId && !mergeConfirmed)}
          />
        </div>
      </section>

      <section className="grid min-w-0 items-start gap-4 2xl:grid-cols-[minmax(17rem,21rem)_minmax(0,1fr)]">
        <aside className="overflow-hidden rounded-xl border border-slate-200 bg-white 2xl:sticky 2xl:top-20">
          <div className="border-b border-slate-100 p-4">
            <p className="text-[11px] font-black uppercase tracking-wider text-indigo-700">
              {tr(locale, { ja: "要確認項目", zh: "待处理项目", ko: "확인 필요 항목" })}
            </p>
            <p className="mt-1 text-2xl font-black tabular-nums text-slate-950">
              {reviewCounts.pending}
            </p>
            <p className="mt-2 text-[11px] leading-5 text-slate-500">
              {tr(locale, {
                ja: "読み取れた通常項目は、最後の確認でまとめて採用します。要確認の項目だけ対応してください。",
                zh: "正常读取的项目会在最后一次确认时一并采用；这里只处理需要确认的项目。",
                ko: "정상 판독 항목은 마지막 확인에서 한 번에 채택합니다. 확인이 필요한 항목만 처리하세요.",
              })}
            </p>
          </div>
          <div className="max-h-[62vh] space-y-4 overflow-y-auto p-3">
            {groupedItems.map((group) => (
              <div key={`overview-${group.groupKey}`}>
                <div className="mb-1 flex items-center justify-between gap-2 px-1">
                  <p className="text-xs font-black text-slate-700">{group.label}</p>
                  <span className="text-[10px] font-bold tabular-nums text-slate-400">{group.items.length}</span>
                </div>
                <div className="divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-100">
                  {group.items.map((field) => {
                    const id = getExtractionReviewFieldId(field);
                    const explicitStatus = reviewStatuses[id];
                    const status = getEffectiveReviewStatus(field, explicitStatus);
                    const displayStatus = getDisplayReviewStatus(field, explicitStatus);
                    const implicitNormal = isImplicitNormalField(field, explicitStatus);
                    const displayedValue = status === "rejected" ? "" : editedValues[id] ?? getFieldValue(field);
                    return (
                      <a
                        key={`overview-${id}`}
                        href={`#review-field-${encodeURIComponent(id)}`}
                        className={`block px-3 py-2 transition-colors hover:bg-slate-50 ${
                          isConfirmedStatus(status) && !implicitNormal ? "bg-emerald-50/70" : "bg-white"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-[11px] font-bold text-slate-700">{field.label}</p>
                            <p className={`mt-0.5 truncate text-xs font-semibold ${displayedValue ? "text-slate-950" : "text-rose-600"}`}>
                              {status === "rejected"
                                ? tr(locale, { ja: "保存しない", zh: "不采用", ko: "저장 안 함" })
                                : displayedValue || tr(locale, { ja: "未入力", zh: "未填写", ko: "미입력" })}
                            </p>
                          </div>
                          <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold ${getStatusClass(displayStatus, implicitNormal)}`}>
                            {isConfirmedStatus(displayStatus) && !implicitNormal ? "✓ " : ""}
                            {getDisplayStatusLabel(locale, displayStatus, implicitNormal)}
                          </span>
                        </div>
                      </a>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </aside>

        <div className="space-y-4">
          {confirmationNotice ? (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-900 shadow-sm"
            >
              <span aria-hidden="true" className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-xs text-white">
                ✓
              </span>
              <span>
                {tr(locale, { ja: "「", zh: "「", ko: "「" })}
                {confirmationNotice.label}
                {tr(locale, {
                  ja: "」を確認しました。左側の一覧に反映しています。",
                  zh: "」已确认，已收束到左侧目录；点击“确认并保存”后才会写入案件。",
                  ko: "」을 확인했습니다. 왼쪽 목록을 업데이트했습니다.",
                })}
              </span>
            </div>
          ) : null}
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h4 className="text-sm font-black text-slate-950">
                {tr(locale, { ja: "値を確認・修正", zh: "核对并修正读取值", ko: "판독값 확인 및 수정" })}
              </h4>
              <p className="mt-1 text-xs text-slate-500">
                {tr(locale, {
                  ja: "読めなかった値はここですぐ入力できます。",
                  zh: "读取失败的项会直接给出填写框，修正值实时显示在左侧。",
                  ko: "판독하지 못한 항목은 여기서 바로 입력하고 수정값은 왼쪽에 즉시 표시됩니다.",
                })}
              </p>
            </div>
            <div className="inline-flex w-fit rounded-lg border border-slate-200 bg-slate-50 p-1" aria-label={tr(locale, { ja: "表示範囲", zh: "显示范围", ko: "표시 범위" })}>
              <button
                type="button"
                onClick={() => setReviewMode("pending")}
                className={`rounded-md px-3 py-1.5 text-xs font-bold ${reviewMode === "pending" ? "bg-white text-slate-950 shadow-sm" : "text-slate-500"}`}
              >
                {tr(locale, { ja: "未確定", zh: "待处理", ko: "미확정" })} {reviewCounts.pending}
              </button>
              <button
                type="button"
                onClick={() => setReviewMode("all")}
                className={`rounded-md px-3 py-1.5 text-xs font-bold ${reviewMode === "all" ? "bg-white text-slate-950 shadow-sm" : "text-slate-500"}`}
              >
                {tr(locale, { ja: "すべて", zh: "全部", ko: "전체" })} {items.length}
              </button>
            </div>
          </div>

          {visibleGroups.length === 0 ? (
            <section className="rounded-xl border border-emerald-200 bg-emerald-50 p-6 text-center">
              <span className="material-symbols-outlined text-3xl text-emerald-700">task_alt</span>
              <h4 className="mt-2 text-base font-black text-emerald-950">
                {tr(locale, { ja: "確認が完了しました", zh: "待处理项已全部确认", ko: "확인이 완료되었습니다" })}
              </h4>
              <button type="button" onClick={() => setReviewMode("all")} className="mt-3 text-xs font-bold text-emerald-800 underline underline-offset-4">
                {tr(locale, { ja: "すべての値を見直す", zh: "查看并修改全部值", ko: "전체 값 다시 보기" })}
              </button>
            </section>
          ) : null}

          {visibleGroups.map((group) => (
            <section key={group.groupKey} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-3">
                <h4 className="text-sm font-black text-slate-900">{group.label}</h4>
                <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-slate-600">{group.items.length}</span>
              </div>
              <div className="divide-y divide-slate-100">
                {group.items.map((field) => {
                  const id = getExtractionReviewFieldId(field);
                  const explicitStatus = reviewStatuses[id];
                  const currentStatus = getDisplayReviewStatus(field, explicitStatus);
                  const implicitNormal = isImplicitNormalField(field, explicitStatus);
                  const isConfirmed = isConfirmedStatus(currentStatus) && !implicitNormal;
                  const isSettling = reviewMode === "pending" && settlingFieldIds.has(id);
                  const wasRecentlyConfirmed = recentlyConfirmedIds.has(id);
                  const readValue = getFieldValue(field);
                  const currentValue = editedValues[id] ?? readValue;
                  const useTextarea = currentValue.length > 48 || currentValue.includes("\n") || field.fieldKey.toLowerCase().includes("address");
                  const updateValue = (value: string) => setEditedValues((current) => ({ ...current, [id]: value }));
                  const commitEditedValue = () => {
                    if (!Object.prototype.hasOwnProperty.call(editedValues, id) || currentValue === readValue) return;
                    setReviewStatuses((current) => ({ ...current, [id]: currentValue.trim() ? "edited" : "unknown" }));
                  };
                  return (
                    <article
                      id={`review-field-${encodeURIComponent(id)}`}
                      key={id}
                      className={`scroll-mt-24 overflow-hidden transition-all duration-500 ease-out ${
                        isSettling
                          ? "max-h-0 -translate-x-10 scale-[0.97] p-0 opacity-0"
                          : `max-h-[50rem] p-4 opacity-100 ${wasRecentlyConfirmed ? "bg-emerald-50/70 ring-2 ring-inset ring-emerald-300" : ""}`
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-black text-slate-950">{field.label}</p>
                          <div className="mt-1 flex flex-wrap items-center gap-2">
                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${getStatusClass(currentStatus, implicitNormal)}`}>
                              {isConfirmed ? "✓ " : ""}
                              {getDisplayStatusLabel(locale, currentStatus, implicitNormal)}
                            </span>
                            {!hasReadableValue(field) ? (
                              <span className="text-[11px] font-bold text-rose-600">
                                {tr(locale, { ja: "読み取れなかったため入力してください", zh: "未读取成功，请直接填写", ko: "판독하지 못했습니다. 직접 입력해 주세요" })}
                              </span>
                            ) : field.confidence < 0.65 ? (
                              <span className="text-[11px] font-bold text-amber-700">
                                {tr(locale, { ja: "読み取り値を詳しく確認", zh: "请仔细核对读取值", ko: "판독값을 주의해서 확인" })}
                              </span>
                            ) : null}
                          </div>
                        </div>
                        <details className="group text-right text-[11px] text-slate-500">
                          <summary className="inline-flex cursor-pointer list-none items-center gap-1 font-bold text-slate-600 [&::-webkit-details-marker]:hidden">
                            <span aria-hidden="true" className="material-symbols-outlined text-[16px] transition-transform group-open:rotate-90 motion-reduce:transition-none">chevron_right</span>
                            {tr(locale, { ja: "確認元", zh: "查看来源", ko: "출처 보기" })}
                          </summary>
                          <p className="mt-1 max-w-xs truncate">{field.sourceSheet} {getSourceLabel(field)}</p>
                          <p>{getMethodLabel(locale, field.method)}</p>
                        </details>
                      </div>
                      <div
                        className={`mt-3 rounded-lg border p-3 ${
                          isConfirmed
                            ? "border-emerald-200 bg-emerald-50/50"
                            : hasReadableValue(field)
                              ? "border-slate-200 bg-slate-50"
                              : "border-rose-200 bg-rose-50/50"
                        }`}
                      >
                        <label className="block">
                          <span className="text-[11px] font-bold text-slate-600">
                            {tr(locale, { ja: "確定する値", zh: "确认使用的值", ko: "확정할 값" })}
                          </span>
                          {useTextarea ? (
                            <textarea
                              value={currentValue}
                              onChange={(event) => updateValue(event.target.value)}
                              onBlur={commitEditedValue}
                              rows={3}
                              placeholder={tr(locale, { ja: "読み取れなかった値を入力", zh: "请填写未读取的值", ko: "판독하지 못한 값 입력" })}
                              className="mt-1.5 w-full resize-y rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                            />
                          ) : (
                            <input
                              value={currentValue}
                              onChange={(event) => updateValue(event.target.value)}
                              onBlur={commitEditedValue}
                              placeholder={tr(locale, { ja: "読み取れなかった値を入力", zh: "请填写未读取的值", ko: "판독하지 못한 값 입력" })}
                              className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                            />
                          )}
                        </label>
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                          <p className="text-[11px] text-slate-500">
                            {tr(locale, { ja: "入力中の値は左側にすぐ反映", zh: "输入中的值会实时显示在左侧", ko: "입력 중인 값이 왼쪽에 즉시 표시" })}
                          </p>
                          <div className="flex gap-2">
                            {isConfirmed ? (
                              <span className={`inline-flex items-center gap-1 rounded-md bg-emerald-100 px-3 py-2 text-xs font-bold text-emerald-800 transition-all duration-300 ${wasRecentlyConfirmed ? "scale-105 shadow-sm" : ""}`}>
                                <span aria-hidden="true">✓</span>
                                {tr(locale, { ja: "確認済み・保存待ち", zh: "已确认，待保存", ko: "확인됨 · 저장 대기" })}
                              </span>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onMouseDown={(event) => event.preventDefault()}
                                  onClick={() => setStatus(field, "rejected")}
                                  className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
                                >
                                  {tr(locale, { ja: "保存しない", zh: "不采用", ko: "저장 안 함" })}
                                </button>
                                <button
                                  type="button"
                                  onMouseDown={(event) => event.preventDefault()}
                                  onClick={() => confirmField(field)}
                                  disabled={!currentValue.trim() || isSettling}
                                  className="rounded-md bg-indigo-700 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-800 disabled:cursor-not-allowed disabled:bg-slate-300"
                                >
                                  {tr(locale, { ja: "この値を確定", zh: "确认此项", ko: "이 값 확정" })}
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </section>
    </form>
  );
}
