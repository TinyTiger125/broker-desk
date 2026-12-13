"use client";

import { quickNote, actions } from "./property-quick-copy";
import { useRef, useState } from "react";
import { Button, Input, Select, Segmented } from "antd";
import { CheckOutlined, RightOutlined, SearchOutlined } from "@ant-design/icons";
import type { Locale } from "@/lib/locale";
import { entryFileKey, type EntryPreviewCandidate, type EntryPreviewState } from "@/lib/entry-preview";
import { PROPERTY_BUSINESS_FIELDS } from "@/lib/property-business-field-catalog";
import { getPropertyFieldSemantics } from "@/lib/property-business-semantics";
import {
  QUICK_RULE_KEYS,
  QUICK_MAP_NAMES,
  QUICK_FEE_NOTES,
  QUICK_REGISTRY,
  sameTextBatch,
  QUICK_LAND_NOTE_KEYS,
  isLandNote,
  quickBaseKey as base,
  quickDetailLabel,
  QUICK_AUTO_KEYS,
  QUICK_CHECK_KEYS,
  QUICK_MANUAL_KEYS,
} from "@/lib/property-quick-fields";
import { parsePropertyRoadReviewKey } from "@/lib/property-road-rows";

export type QuickFormTools = {
  acceptGroup: (items: EntryPreviewCandidate[]) => boolean;
  value: (key: string) => string;
  locked: (key: string) => boolean;
  locate: (key: string) => void;
  edit: (key: string, value: string) => void;
  roads: { id: string; label: string }[];
};

type Props = {
  files: File[];
  locale: Locale;
  preview: EntryPreviewState;
  form: QuickFormTools;
  decisions: Record<string, string>;
  identityMismatch?: boolean;
  onConfirm: (items: EntryPreviewCandidate[], leaveBlank?: boolean) => boolean;
};

const messages = {
  ja: {
    condo: "区分所有建物の重説を確認",
    unsupported: "対応する重説の様式を確認できません。自動入力を停止しました。原本を見ながら手入力してください。",
    identity: "物件名または号室が未記入・不一致、または複数の物件が含まれています。原本を確認し、手入力してください。",
    auto: "自動入力",
    check: "要確認",
    manual: "追加入力",
    blanks: "原文付きの空欄",
    others: "その他の項目",
    back: "戻る",
    areaNote: "面積の単位を原本で確認してください。",
    tip: "原本を確認し、必要な項目だけ入力してください。",
    noMatch: "該当する項目はありません。",
    search: "項目を検索",
    next: "次の空欄",
    open: "入力欄へ",
    apply: "反映",
    skip: "あとで",
    done: "候補の確認が終わりました。",
    empty: "手入力",
    saved: "下書きに反映済み。保存で登録します。",
    locked: "ロック中",
    review: "原文を確認",
    noText: "文字を取得できないページがあるため自動入力を停止しました。原本を確認して手入力してください。",
    mismatch: "物件名・号室・所在地などが入力内容と異なります。自動入力を止めました。原本を確認してください。",
    keyboard: "文字入力後、Enter で次の空欄へ",
    multi: "複数の資料は自動入力されません。対象の重説を1部だけ残して、もう一度読み取ってください。",
    source: "原本を開く",
    conflict: "候補が複数あります。原本を確認して入力してください。",
  },
  zh: {
    condo: "已识别区分所有建筑重説",
    unsupported: "未识别出支持的重説版式，已暂停自动填写。可对照原件补录。",
    identity: "楼名或房号缺失、前后不一致，或文件含多个物件。已暂停自动填写，请核对原件并补录。",
    auto: "自动填入",
    check: "待核对",
    manual: "补录",
    blanks: "有原文提示的空栏",
    others: "其他栏位",
    back: "上一项",
    areaNote: "原件的面积单位需人工确认。",
    tip: "对照原件，只补录适用栏位。",
    noMatch: "未找到匹配的栏位。",
    search: "搜索栏位",
    next: "下一空栏",
    open: "定位表单",
    apply: "确认填入",
    skip: "稍后",
    done: "候选已核对完。",
    empty: "手动填写",
    saved: "已同步到草稿，点击保存后建档。",
    locked: "已锁定",
    review: "查看原文",
    noText: "以下页面未提取到文字，已暂停整份自动填写。请对照原件补录。",
    mismatch: "文件中的名称、房号或地址等与已填信息不符，已暂停自动填入。请先核对物件。",
    keyboard: "输入文字后按 Enter 跳到下一空栏",
    multi: "请仅保留一份重説，再点击读取。",
    source: "打开原件",
    conflict: "有多个候选，请对照原件填写。",
  },
  ko: {
    condo: "구분소유 건물 중요사항설명서 확인",
    unsupported: "지원되는 양식을 확인할 수 없어 자동 입력을 멈췄습니다. 원본을 보고 직접 입력하세요.",
    identity: "건물명이나 호수가 없거나 다르거나 여러 물건이 있습니다. 원본을 확인하고 직접 입력하세요.",
    auto: "자동 입력",
    check: "확인 필요",
    manual: "추가 입력",
    blanks: "원문이 있는 빈칸",
    others: "기타 항목",
    back: "이전",
    areaNote: "원문의 면적 단위를 확인하세요.",
    tip: "원문을 보고 필요한 항목만 입력하세요.",
    noMatch: "일치하는 항목이 없습니다.",
    search: "항목 검색",
    next: "다음 빈칸",
    open: "입력란으로",
    apply: "반영",
    skip: "나중에",
    done: "후보 확인이 끝났습니다.",
    empty: "직접 입력",
    saved: "초안에 반영했습니다. 저장하면 등록됩니다.",
    locked: "잠김",
    review: "원문 확인",
    noText: "텍스트가 없는 페이지가 있어 자동 입력을 멈췄습니다. 직접 입력하세요.",
    mismatch: "매물명, 호수 또는 주소 등이 입력값과 달라 자동 입력을 중지했습니다. 원본을 확인하세요.",
    keyboard: "텍스트 입력 후 Enter로 다음 빈칸으로 이동",
    multi: "중요사항설명서 한 부만 남기고 다시 읽어 주세요.",
    source: "원본 열기",
    conflict: "후보가 여러 개입니다. 원문을 확인하세요.",
  },
};

function openSource(file: File, page: number) {
  const url = URL.createObjectURL(file);
  window.open(url + "#page=" + page, "_blank", "noopener,noreferrer");
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function definition(key: string) {
  const fieldKey = parsePropertyRoadReviewKey(key)?.fieldKey ?? key;
  return PROPERTY_BUSINESS_FIELDS.find((f) => f.key === fieldKey);
}

function title(key: string) {
  const field = definition(key);
  if (!field) return key;
  return getPropertyFieldSemantics(field.sourceRow).displayLabel ?? field.groupId + "｜" + field.label;
}

function CandidateInput({
  candidate: c,
  onChange,
  onApply,
}: {
  candidate: EntryPreviewCandidate;
  onChange: (value: string) => void;
  onApply: () => void;
}) {
  const field = definition(c.key);
  const meta = field && getPropertyFieldSemantics(field.sourceRow);
  if (meta?.options?.length && !parsePropertyRoadReviewKey(c.key)) {
    const options = meta.options.map((v) => ({ label: v, value: v }));
    if (meta.multiple)
      return (
        <Select
          className="w-full"
          mode="multiple"
          options={options}
          value={selection(c.value)}
          onChange={(vs) => onChange(vs.length ? JSON.stringify(vs) : "")}
        />
      );
    return <Select className="w-full" options={options} value={c.value} onChange={(v) => onChange(v)} />;
  }
  return (
    <Input.TextArea
      aria-label={c.label}
      value={c.value}
      autoSize={{ minRows: 1, maxRows: 7 }}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
          e.preventDefault();
          onApply();
        }
      }}
    />
  );
}
function selection(value: string) {
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed) && parsed.every((x) => typeof x === "string")) return parsed as string[];
  } catch {
    /* Older single selections are plain strings. */
  }
  return value ? [value] : [];
}

const manualPriority = ["c3_001", "c3_004", "c3_005", "c3_003", "c3_154", "c3_157", "c3_168", "c3_029", "c3_105"];
const manualFields = [...new Set([...manualPriority, ...QUICK_MANUAL_KEYS, ...QUICK_CHECK_KEYS, ...QUICK_AUTO_KEYS])];

export function PropertyQuickReview({ files, locale, preview, form, decisions, identityMismatch, onConfirm }: Props) {
  const t = messages[locale];
  const manualNext = useRef<HTMLButtonElement>(null);
  const inputArea = useRef<HTMLDivElement>(null);
  const sources = preview.quickSources ?? [];
  const u = actions[locale];
  const template = sources.length === 1 ? sources[0].template : undefined;
  // Show one review position even when a main control and its detail both
  // persist. Road keys retain their row identity.
  const autoGroups = new Map<string, EntryPreviewCandidate[]>();
  const keptBlank = new Set<string>();
  for (const c of preview.candidates) {
    const k = base(c.key);
    if (decisions[c.id] === "rejected") keptBlank.add(k);
    if (decisions[c.id] !== "auto_saved") continue;
    if (!autoGroups.has(k)) autoGroups.set(k, []);
    autoGroups.get(k)!.push(c);
  }
  const auto = [...autoGroups]
    .filter(([, list]) => list.every((c) => form.value(c.key) === c.value))
    .map(([key, list]) => ({ ...list[0], key, value: list.map((c) => c.value).join(" · ") }));
  const occupied = (key: string) => !!form.value(key).trim() && form.value(key) !== "[]";
  const groups = new Map<string, EntryPreviewCandidate[]>();
  for (const c of preview.candidates) {
    if (c.reviewOnly || decisions[c.id]) continue;
    const k = base(c.key);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(c);
  }
  const positions = [...groups]
    .filter(([k, parts]) => !occupied(k) && !parts.some((c) => occupied(c.key)))
    .sort(([, a], [, b]) => (a[0].pageNumber ?? 0) - (b[0].pageNumber ?? 0));
  const [split, setSplit] = useState<Set<string>>(new Set());
  const [excerpt, setExcerpt] = useState<{ key: string; text: string; fileKey?: string }>();
  const [errorFor, setErrorFor] = useState("");
  const checks = new Map(positions);
  function combine(keys: Set<string>, primary: string, expected: number) {
    if (
      files.length !== 1 ||
      identityMismatch ||
      ![...keys].every((k) => checks.get(k)?.length === expected && !form.locked(k))
    )
      return false;
    const combined = [...keys].flatMap((k) => checks.get(k) ?? []);
    const textBatch = sameTextBatch(combined);
    if ((keys === QUICK_MAP_NAMES || keys === QUICK_FEE_NOTES) && !textBatch) return false;
    if (
      !combined[0]?.pageNumber ||
      !combined[0]?.fileKey ||
      new Set(combined.map((c) => c.key)).size !== combined.length ||
      combined.some(
        (c) =>
          c.uncertainty === "conflict" ||
          c.fileKey !== combined[0].fileKey ||
          (!textBatch && c.pageNumber !== combined[0].pageNumber),
      )
    )
      return false;
    checks.set(primary, combined);
    for (const k of keys) if (k !== primary) checks.delete(k);
    return true;
  }
  combine(QUICK_LAND_NOTE_KEYS, "c3_046", 1);
  const bundles = [
    { keys: QUICK_RULE_KEYS, primary: "c3_181", count: 2, title: u.rules },
    { keys: QUICK_MAP_NAMES, primary: "c3_114", count: 1, title: u.maps },
    { keys: QUICK_FEE_NOTES, primary: "c3_197", count: 1, title: u.fees },
  ];
  const grouped = bundles.filter((g) => !split.has(g.primary) && combine(g.keys, g.primary, g.count));
  const [mode, setMode] = useState(checks.size ? "check" : "manual");
  const [selected, setSelected] = useState("");
  const [cursor, setCursor] = useState("");
  const [held, setHeld] = useState<string[]>([]);
  const [history, setHistory] = useState<string[]>([]);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [editing, setEditing] = useState("");
  const [changed, setChanged] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState("");
  const okButton = useRef<HTMLButtonElement>(null);
  const order = [...checks].sort(([a], [b]) => Number(held.includes(a)) - Number(held.includes(b)));
  const active = order.find(([k]) => k === cursor) ?? order[0];
  const [checkKey, parts] = active ?? ["", []];
  const current = parts[0] as EntryPreviewCandidate | undefined;
  const land = QUICK_LAND_NOTE_KEYS.has(checkKey) && parts.some((c) => isLandNote(c.value));
  const pairedLand = QUICK_LAND_NOTE_KEYS.has(checkKey) && parts.length === 2;
  const bundle = grouped.find((g) => g.primary === checkKey);
  const splitGroup = bundles.find(
    (g) => g.keys.has(checkKey) && split.has(g.primary) && [...g.keys].every((k) => checks.has(k)),
  );
  const toggleGroup = bundle ?? splitGroup;
  const isMap = QUICK_MAP_NAMES.has(checkKey);
  const mapAttachment = sources[0]?.evidence.mapAttachment;
  const unitConflict = checkKey === "c3_019" && /m3/u.test(current?.sourceText?.normalize("NFKC") ?? "");
  const conflicts =
    parts.some((c) => c.uncertainty === "conflict") || new Set(parts.map((c) => c.key)).size !== parts.length;
  const edited = parts.map((c) => (changed[c.id] === undefined ? c : { ...c, value: changed[c.id] }));
  const isEditing = editing === checkKey && !!editing;
  const blocked = !!identityMismatch || files.length > 1 || conflicts || parts.some((c) => form.locked(c.key));
  const fieldTitle = (k: string) => {
    const road = parsePropertyRoadReviewKey(k);
    if (!road) return title(k);
    const row = form.roads.find((r) => r.id === road.rowId);
    const dir = form.value("roadRows." + road.rowId + ".c3_077");
    return [row?.label, dir, definition(k)?.label].filter(Boolean).join(" · ");
  };
  const caption = (k: string) =>
    k === "c3_046" && checks.get(k)?.length === 2
      ? u.land
      : (grouped.find((g) => g.primary === k)?.title ?? fieldTitle(k));
  const anchor = (k: string) => parsePropertyRoadReviewKey(k)?.fieldKey ?? k;
  const pageFor = (k: string) => sources.find((s) => s.evidence[anchor(k)])?.evidence[anchor(k)]?.pageNumber;
  const catalog = manualFields.flatMap((key) => {
    const field = definition(key);
    if (!field || field.duplicateOf) return [];
    if (field.groupId === "接道状況" && form.roads.length)
      return form.roads.map((row) => "roadRows." + row.id + "." + key);
    return [key];
  });
  // A per-road note belongs only to its matched row. Other rows remain searchable.
  const available = (key: string) =>
    !occupied(key) && !occupied(key + "__detail") && !groups.has(key) && !keptBlank.has(key) && !form.locked(key);
  const withPage = catalog
    .filter((k) => pageFor(k) && !parsePropertyRoadReviewKey(k))
    .sort((a, b) => (pageFor(a) ?? 0) - (pageFor(b) ?? 0) || a.localeCompare(b));
  const blanks = withPage.filter((k) => available(k) && !skipped.includes(k));
  const deferred = skipped.filter(available);
  const first = catalog.find((k) => ["c3_001", "c3_004", "c3_005"].includes(k) && available(k) && !skipped.includes(k));
  const currentKey = catalog.includes(selected)
    ? selected
    : (first ?? blanks[0] ?? catalog.find(available) ?? catalog[0]);
  const field = definition(currentKey);
  const meta = field && getPropertyFieldSemantics(field.sourceRow);
  const detailLabel = meta?.detailLabel ?? quickDetailLabel(currentKey);
  const value = form.value(currentKey);
  const locked = form.locked(currentKey);
  const registryPair =
    QUICK_REGISTRY.has(currentKey) &&
    files.length === 1 &&
    !identityMismatch &&
    [...QUICK_REGISTRY].every((k) => pageFor(k) && !groups.has(k) && !form.locked(k));
  const remaining = blanks.filter((k) => k !== currentKey && !(registryPair && QUICK_REGISTRY.has(k)));
  const later = remaining.filter((k) => withPage.indexOf(k) > withPage.indexOf(currentKey));
  const queue = [...later, ...remaining.filter((k) => !later.includes(k))];
  const focusInput = () =>
    requestAnimationFrame(() => {
      const area = inputArea.current;
      // Enter after a prior confirmation must not silently choose Yes.
      const target = area?.querySelector("[data-quick-choice]")
        ? manualNext.current
        : area?.querySelector<HTMLElement>("input:not(:disabled),textarea:not(:disabled)");
      target?.focus({ preventScroll: true });
    });
  const focusCheck = () => requestAnimationFrame(() => okButton.current?.focus({ preventScroll: true }));
  const move = (k: string, remember = true) => {
    if (remember && currentKey !== k) setHistory((stack) => [...stack.slice(-49), currentKey]);
    setSkipped((prev) => prev.filter((x) => x !== k));
    setExcerpt(undefined);
    setSelected(k);
    setMode("manual");
    focusInput();
  };
  const next = () => {
    if (registryPair) setSkipped((prev) => [...new Set([...prev, ...blanks.filter((k) => QUICK_REGISTRY.has(k))])]);
    else if (available(currentKey) && withPage.includes(currentKey) && !skipped.includes(currentKey))
      setSkipped((prev) => [...prev, currentKey]);
    if (queue.length) move(queue[0]);
    else if (checks.size) {
      setMode("check");
      focusCheck();
    }
  };
  const write = (v: string, detail = false) => {
    setSkipped((prev) => prev.filter((x) => x !== currentKey));
    setSelected(currentKey);
    form.edit(currentKey + (detail ? "__detail" : ""), v);
  };
  const option = (k: string, p = pageFor(k)) => ({
    value: k,
    label: (p ? "P." + p + "　" : "") + fieldTitle(k) + " · " + anchor(k).slice(-3),
  });
  const menu = [
    ...(blanks.length ? [{ label: t.blanks, options: blanks.map((k) => option(k)) }] : []),
    { label: t.others, options: catalog.filter((k) => !blanks.includes(k)).map((k) => option(k)) },
  ];
  const sourceBlock = (fileKey?: string, page?: number, quote?: string) => {
    const file = files.find((f) => entryFileKey(f) === fileKey);
    const useDetail = currentKey === "c3_184" && value === "該当" && !!detailLabel;
    const allowExcerpt =
      mode === "manual" &&
      !!quote &&
      !locked &&
      (useDetail || (field?.kind === "textarea" && !meta?.options?.length)) &&
      files.length === 1 &&
      !identityMismatch;
    // Only offer whole excerpts for the individual, short usage-rights
    // passages. Legal summaries still require selecting the relevant text.
    const asbestosQuote = currentKey === "c3_131" && quote?.startsWith("【左】") && quote.endsWith("実態は不明です。");
    const readyQuote =
      asbestosQuote && allowExcerpt && !value.trim()
        ? quote.slice(3).trim()
        : allowExcerpt &&
            !value.trim() &&
            quote?.startsWith("【右】") &&
            ["c3_187", "c3_188", "c3_190"].includes(currentKey) &&
            quote.length < 600 &&
            !quote.includes("専用使用権について")
          ? quote.slice(3).trim()
          : "";
    const pick = (e: React.SyntheticEvent<HTMLElement>) => {
      if (!allowExcerpt) return;
      const sel = window.getSelection();
      const text = sel?.toString().trim();
      setExcerpt(
        sel && text && e.currentTarget.contains(sel.anchorNode) && e.currentTarget.contains(sel.focusNode)
          ? { key: currentKey, text, fileKey }
          : undefined,
      );
    };
    const added = excerpt && excerpt.key === currentKey && excerpt.fileKey === fileKey ? excerpt.text : "";
    return (
      <div className="min-w-0 rounded-md bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-600">
        {file && page && (
          <button
            type="button"
            className="mb-1 font-semibold text-blue-700 hover:underline"
            title={file.name}
            onClick={() => openSource(file, page)}
          >
            P.{page} · {t.source} ↗
          </button>
        )}
        {quote && (
          <div
            tabIndex={0}
            onMouseUp={pick}
            onKeyUp={pick}
            className="max-h-32 select-text overflow-auto whitespace-pre-line break-words"
          >
            {quote}
          </div>
        )}
        {allowExcerpt && (
          <div className="mt-1 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-1">
            <Button
              size="small"
              data-append-quote=""
              disabled={!added && !readyQuote}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                const selectedText = added || readyQuote;
                if (!selectedText || form.locked(currentKey) || (!added && form.value(currentKey).trim())) return;
                const prev = useDetail ? form.value(currentKey + "__detail") : value;
                write([prev, selectedText].filter(Boolean).join("\n"), useDetail);
                setExcerpt(undefined);
                window.getSelection()?.removeAllRanges();
                requestAnimationFrame(() => inputArea.current?.querySelector("textarea")?.focus());
              }}
            >
              {!added && readyQuote ? u.fullQuote : u.quoteAdd}
            </Button>
            <span className="min-w-0 flex-1 truncate" title={added}>
              {added || u.quoteHelp}
            </span>
          </div>
        )}
      </div>
    );
  };
  const display = (c: EntryPreviewCandidate) => selection(c.value).join(" ・ ");
  const step = (accept: boolean, verifiedArea = false) => {
    if (!current) return;
    if (accept) {
      if (blocked || edited.some((c) => !c.value.trim())) return;
      // Ordinary Enter must never convert an unverified volume to area.
      if (!onConfirm(edited, land || (unitConflict && !verifiedArea))) {
        setErrorFor(checkKey);
        return;
      }
    }
    setErrorFor("");
    setEditing("");
    const nextItem = order.find(([k]) => k !== checkKey && !held.includes(k)) ?? order.find(([k]) => k !== checkKey);
    if (!accept) setHeld((h) => [...new Set([...h, checkKey])]);
    if (!nextItem || (!accept && held.includes(nextItem[0]))) {
      setCursor("");
      setMode("manual");
      setSelected("");
      focusInput();
    } else {
      setCursor(nextItem[0]);
      focusCheck();
    }
  };
  const changeMode = (v: string) => {
    setExcerpt(undefined);
    setMode(v);
    if (v === "check") focusCheck();
    if (v === "manual") focusInput();
  };
  const manualHints = preview.candidates.filter((c) => base(c.key) === currentKey);
  const note =
    mode === "manual" && currentKey === "c3_131" && sources[0]?.evidence.c3_131?.sourceText.startsWith("【左】")
      ? u.asbestos
      : quickNote(mode === "check" ? checkKey : currentKey, locale);
  const filtered = auto.filter((c) =>
    [fieldTitle(c.key), c.key, c.label, c.value].join(" ").toLowerCase().includes(filter.toLowerCase()),
  );
  const follow = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229) {
      e.preventDefault();
      next();
    }
  };
  const previous = () => {
    move(history[history.length - 1], false);
    setHistory((stack) => stack.slice(0, -1));
  };
  // No candidate is actionable until the operator resolves the file choice.
  // Avoid presenting an entire disabled review queue in that state.
  if (identityMismatch || files.length > 1) {
    return (
      <div data-testid="quick-review" role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
        <strong>{t.auto} 0</strong> · {files.length > 1 ? t.multi : t.mismatch}
      </div>
    );
  }
  return (
    <div
      data-testid="quick-review"
      className="mt-2 min-w-0 space-y-3 rounded-lg border border-slate-200 bg-white p-3"
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.stopPropagation();
          if (e.repeat) e.preventDefault();
        }
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented
          value={mode}
          onChange={(key) => changeMode(String(key))}
          options={[
            { value: "check", label: t.check + " " + positions.length },
            { value: "manual", label: t.manual + " " + blanks.length },
            { value: "auto", label: t.auto + " " + auto.length },
          ]}
        />
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
          {mode === "check" && checks.size > 0 && (
            <strong data-quick-steps={checks.size} className="text-slate-700">
              {u.left} {checks.size} {u.times}
            </strong>
          )}
          {template === "condo" && <span data-template={template}>{t.condo}</span>}
          {auto.length > 0 && <span>{t.saved}</span>}
        </div>
      </div>
      {(template === "unsupported" || template === "identity") && (
        <div role="status" data-template={template} className="space-y-2 text-sm text-amber-800">
          <p>{t[template]}</p>
          {template === "identity" && (
            <div className="flex flex-wrap gap-2">
              {Object.entries(sources[0].evidence)
                .filter(([k]) => k.startsWith("unit_"))
                .map(([key, ref]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => openSource(files[0], ref.pageNumber)}
                    className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-left text-xs hover:underline"
                  >
                    P.{ref.pageNumber} · {ref.sourceText} ↗
                  </button>
                ))}
            </div>
          )}
        </div>
      )}
      {sources
        .filter((s) => s.noTextPages.length)
        .map((s) => (
          <div key={s.fileKey} role="status" className="text-xs text-amber-800">
            {t.noText} {s.fileName} · {s.noTextPages.join(", ")}
          </div>
        ))}
      {mode === "check" &&
        (current ? (
          <div className="space-y-2" data-quick-key={checkKey}>
            <div className="flex flex-wrap items-center gap-2">
              <Select
                aria-label={t.search}
                className="min-w-0 flex-1"
                showSearch={{ optionFilterProp: "label" }}
                value={checkKey}
                options={order.map(([k, list]) => ({
                  value: k,
                  label:
                    "P." +
                    list[0].pageNumber +
                    "　" +
                    caption(k) +
                    " · " +
                    [...new Set(list.map((c) => base(c.key).slice(-3)))].join(" / "),
                }))}
                onChange={(k) => {
                  setCursor(k);
                  focusCheck();
                }}
              />
              <Button type="text" onClick={() => step(false)}>
                {u.later}
              </Button>
              <Button
                onClick={() => {
                  if (blocked || land || unitConflict) {
                    move(checkKey);
                    return;
                  }
                  if (isEditing) {
                    setChanged((prev) => {
                      const next = { ...prev };
                      for (const c of parts) delete next[c.id];
                      return next;
                    });
                    setEditing("");
                    focusCheck();
                  } else setEditing(checkKey);
                }}
              >
                {blocked || land || unitConflict ? t.open : isEditing ? u.reset : u.edit}
              </Button>
              {toggleGroup && (
                <Button
                  onClick={() => {
                    setSplit((prev) => {
                      const update = new Set(prev);
                      if (bundle) update.add(toggleGroup.primary);
                      else update.delete(toggleGroup.primary);
                      return update;
                    });
                    setCursor(toggleGroup.primary);
                    setEditing("");
                    focusCheck();
                  }}
                >
                  {bundle ? u.split : u.merge}
                </Button>
              )}
              <Button
                autoFocus
                ref={okButton}
                type="primary"
                icon={<CheckOutlined />}
                disabled={blocked || edited.some((c) => !c.value.trim())}
                onClick={() => step(true)}
              >
                {unitConflict
                  ? u.keep
                  : land
                    ? pairedLand
                      ? u.landOk
                      : u.keep
                    : bundle?.keys === QUICK_FEE_NOTES
                      ? u.feesOk
                      : bundle
                        ? u.rulesOk
                        : u.apply}
              </Button>
            </div>
            {errorFor === checkKey && (
              <div role="alert" className="text-sm text-rose-700">
                {u.failed}
              </div>
            )}
            {isMap && mapAttachment && (
              <div className="space-y-1 text-xs">
                {bundle && <p>{u.mapHelp}</p>}
                <div className="flex flex-wrap items-center gap-2">
                  <strong>{u.listing}</strong>
                  {sourceBlock(current.fileKey, mapAttachment.pageNumber, mapAttachment.sourceText)}
                </div>
              </div>
            )}
            {bundle ? (
              <div
                className={
                  "grid min-w-0 gap-2 " + (bundle.keys === QUICK_FEE_NOTES ? "lg:grid-cols-2" : "lg:grid-cols-3")
                }
                aria-live="polite"
              >
                {[...bundle.keys].map((k) => {
                  const item = edited.filter((c) => base(c.key) === k);
                  const first = item[0];
                  return (
                    <div key={k} data-quick-part={k} className="min-w-0 rounded-lg border border-slate-200 p-3 text-sm">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-1 font-semibold">
                        <span>{fieldTitle(k)}</span>
                        {sourceBlock(first.fileKey, first.pageNumber)}
                      </div>
                      {item.map((c) =>
                        isEditing ? (
                          <CandidateInput
                            key={c.id}
                            candidate={c}
                            onChange={(v) => setChanged((prev) => ({ ...prev, [c.id]: v }))}
                            onApply={() => step(true)}
                          />
                        ) : (
                          <div
                            key={c.id}
                            className={
                              c.key === k
                                ? "whitespace-pre-line break-words font-semibold text-teal-800"
                                : "mt-1 whitespace-pre-line break-words text-[13px] leading-5"
                            }
                          >
                            {display(c)}
                          </div>
                        ),
                      )}
                      <details className="mt-2 text-xs text-slate-600">
                        <summary className="cursor-pointer">{u.ref}</summary>
                        <div className="mt-1 whitespace-pre-line leading-5">{first.sourceText}</div>
                      </details>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="grid min-w-0 items-start gap-2 md:grid-cols-2">
                <div className="min-w-0 space-y-1 px-1 py-1 text-sm" aria-live="polite">
                  <div className="text-xs font-medium text-slate-600">{caption(checkKey)}</div>
                  {conflicts ? (
                    <strong>{t.conflict}</strong>
                  ) : land ? (
                    <div className="space-y-2">
                      <strong>{current.value}</strong>
                      {pairedLand && <p className="leading-6">{u.landHelp}</p>}
                    </div>
                  ) : unitConflict ? (
                    <div className="space-y-3">
                      <p className="rounded-md bg-amber-50 px-3 py-2 text-amber-900">{u.unitWarning}</p>
                      <Button data-verified-area disabled={blocked} onClick={() => step(true, true)}>
                        {u.areaAction} · {current.value} ㎡
                      </Button>
                    </div>
                  ) : (
                    edited.map((c) =>
                      isEditing ? (
                        <CandidateInput
                          key={c.id}
                          candidate={c}
                          onChange={(v) => setChanged((prev) => ({ ...prev, [c.id]: v }))}
                          onApply={() => step(true)}
                        />
                      ) : (
                        <div key={c.id} className="max-h-40 overflow-auto whitespace-pre-wrap break-words leading-6">
                          {pairedLand && <span className="mr-2 text-xs text-slate-500">{fieldTitle(c.key)}</span>}
                          {c.key.endsWith("__detail") ? <span>{c.value}</span> : <strong>{display(c)}</strong>}
                        </div>
                      ),
                    )
                  )}
                  {note && !pairedLand && !unitConflict && (
                    <div className="text-xs leading-5 text-amber-800">{note}</div>
                  )}
                  <div className="text-xs text-slate-500">
                    {form.locked(checkKey)
                      ? t.locked
                      : blocked
                        ? ""
                        : isEditing
                          ? u.editHint
                          : unitConflict || land
                            ? u.blankHint
                            : u.hint}
                  </div>
                </div>
                <div className="min-w-0 space-y-1">
                  {(conflicts ? parts : [current]).map((c) => (
                    <div key={c.id}>{sourceBlock(c.fileKey, c.pageNumber, c.sourceText)}</div>
                  ))}
                </div>
              </div>
            )}
            <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-2">
              {order
                .filter(([k]) => k !== checkKey)
                .slice(0, 3)
                .map(([k, list]) => (
                  <Button
                    key={k}
                    size="small"
                    className="!max-w-full"
                    onClick={() => {
                      setCursor(k);
                      focusCheck();
                    }}
                  >
                    <span className="truncate">
                      P.{list[0].pageNumber} · {caption(k)}
                    </span>
                  </Button>
                ))}
            </div>
          </div>
        ) : (
          <div role="status">
            {t.done}{" "}
            <Button type="link" onClick={() => changeMode("manual")}>
              {t.manual}
            </Button>
          </div>
        ))}
      {mode === "manual" && (
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
            <span>{blanks.length ? t.tip : u.empty}</span>
            {deferred.length > 0 && (
              <Button
                type="link"
                size="small"
                onClick={() => {
                  setSkipped([]);
                  move(deferred[0]);
                }}
              >
                {u.again} · {deferred.length}
              </Button>
            )}
            <Button size="small" type="text" disabled={!history.length} onClick={previous}>
              ← {t.back}
            </Button>
            {checks.size > 0 && (
              <Button type="link" size="small" onClick={() => changeMode("check")}>
                {u.more} · {checks.size}
              </Button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              showSearch={{ optionFilterProp: "label" }}
              aria-label={t.search}
              placeholder={t.search}
              value={currentKey}
              options={menu}
              onChange={(k) => move(k)}
              className="min-w-0 flex-1"
            />
            <Button onClick={() => form.locate(currentKey)}>
              {locked ? t.locked : t.open}
              <RightOutlined />
            </Button>
            <Button
              type="primary"
              ref={manualNext}
              data-manual-next=""
              onClick={next}
              disabled={!queue.length && !checks.size && !blanks.includes(currentKey) && !registryPair}
            >
              {registryPair ? u.registryNext : value || occupied(currentKey + "__detail") ? t.next : u.no}
            </Button>
          </div>
          {registryPair ? (
            <div ref={inputArea} data-quick-edit={currentKey} data-registry-pair="">
              <strong className="text-sm">{u.registry}</strong>
              <div className="mt-2 grid gap-3 md:grid-cols-2">
                {[...QUICK_REGISTRY].map((k) => {
                  const h = sources[0].evidence[k];
                  const f = definition(k)!;
                  const picked = form.value(k);
                  const choices = getPropertyFieldSemantics(f.sourceRow).options ?? [];
                  return (
                    <div className="min-w-0 space-y-2" key={k}>
                      <div className="text-sm font-medium">{fieldTitle(k)}</div>
                      <div className="text-xs text-amber-800">{k === "c3_023" ? u.registryHelp : u.certHelp}</div>
                      <div role="group" aria-label={fieldTitle(k)} className="flex gap-2">
                        {choices.map((v) => (
                          <Button
                            key={v}
                            data-quick-choice={v}
                            aria-pressed={picked === v}
                            type={picked === v ? "primary" : "default"}
                            onClick={() => {
                              if (form.locked(k)) return;
                              setSelected(currentKey);
                              setSkipped((prev) => prev.filter((n) => n !== k));
                              form.edit(k, picked === v ? "" : v);
                            }}
                          >
                            {v}
                          </Button>
                        ))}
                      </div>
                      {sourceBlock(sources[0].fileKey, h.pageNumber, h.sourceText)}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="grid min-w-0 items-start gap-2 md:grid-cols-2">
              <div ref={inputArea} key={currentKey} data-quick-edit={currentKey} className="min-w-0 space-y-2">
                <div className="text-sm font-semibold">{fieldTitle(currentKey)}</div>
                {note && <div className="text-xs leading-5 text-amber-800">{note}</div>}
                {meta?.options &&
                !meta.multiple &&
                meta.options.length > 0 &&
                meta.options.length <= 4 &&
                !parsePropertyRoadReviewKey(currentKey) ? (
                  <>
                    <div className="flex flex-wrap gap-2" role="group" aria-label={fieldTitle(currentKey)}>
                      {meta.options.map((v) => (
                        <Button
                          key={v}
                          data-quick-choice={v}
                          aria-pressed={value === v}
                          disabled={locked}
                          type={value === v ? "primary" : "default"}
                          onClick={() => {
                            write(v);
                            if (detailLabel && (v === "該当" || occupied(currentKey + "__detail"))) {
                              requestAnimationFrame(() => inputArea.current?.querySelector("textarea")?.focus());
                            } else if (queue.length) move(queue[0]);
                          }}
                        >
                          {v}
                        </Button>
                      ))}
                      {value && (
                        <Button type="text" disabled={locked} onClick={() => write("")}>
                          {u.clear}
                        </Button>
                      )}
                    </div>
                    {queue.length > 0 && !detailLabel && <span className="text-xs text-slate-500">{u.choose}</span>}
                  </>
                ) : meta?.multiple ? (
                  <Select
                    mode="multiple"
                    aria-label={t.manual}
                    className="w-full"
                    allowClear
                    showSearch={{ optionFilterProp: "label" }}
                    disabled={locked}
                    value={selection(value)}
                    placeholder={t.empty}
                    onChange={(vs) => write(vs.length ? JSON.stringify(vs) : "")}
                    options={meta.options?.map((v) => ({ value: v, label: v }))}
                  />
                ) : meta?.options?.length && !parsePropertyRoadReviewKey(currentKey) ? (
                  <Select
                    aria-label={t.manual}
                    className="w-full"
                    allowClear
                    disabled={locked}
                    value={value || undefined}
                    placeholder={t.empty}
                    onChange={(v) => write(v ?? "")}
                    options={meta.options.map((v) => ({ value: v, label: v }))}
                  />
                ) : field?.kind === "textarea" ? (
                  <Input.TextArea
                    aria-label={t.manual}
                    autoSize={{ minRows: 2, maxRows: 6 }}
                    value={value}
                    disabled={locked}
                    onChange={(e) => write(e.target.value)}
                    placeholder={t.empty}
                    onKeyDown={follow}
                  />
                ) : (
                  <Input
                    aria-label={t.manual}
                    placeholder={t.empty}
                    value={value}
                    disabled={locked}
                    type={field?.kind === "number" && !["c3_029", "c3_105"].includes(currentKey) ? "number" : "text"}
                    step="any"
                    suffix={meta?.unit}
                    onChange={(e) => write(e.target.value)}
                    onKeyDown={follow}
                  />
                )}
                {detailLabel && (
                  <Input.TextArea
                    autoSize={{ minRows: 1, maxRows: 6 }}
                    aria-label={detailLabel}
                    placeholder={detailLabel}
                    disabled={locked}
                    value={form.value(currentKey + "__detail")}
                    onChange={(e) => write(e.target.value, true)}
                    onKeyDown={follow}
                  />
                )}
                {!meta?.options?.length && !locked && <div className="text-xs text-slate-500">{t.keyboard}</div>}
              </div>
              <div className="min-w-0 space-y-1">
                {manualHints.length
                  ? manualHints
                      .filter(
                        (c, i, all) =>
                          all.findIndex((v) => v.fileKey === c.fileKey && v.sourceText === c.sourceText) === i,
                      )
                      .map((c) => <div key={c.id}>{sourceBlock(c.fileKey, c.pageNumber, c.sourceText)}</div>)
                  : sources.map((s) => {
                      const h = s.evidence[anchor(currentKey)];
                      return h ? <div key={s.fileKey}>{sourceBlock(s.fileKey, h.pageNumber, h.sourceText)}</div> : null;
                    })}
                {currentKey === "c3_147" &&
                  sources.map((s) => {
                    const h = s.evidence.c3_153;
                    return h && h.pageNumber !== s.evidence.c3_147?.pageNumber ? (
                      <div key={s.fileKey} className="text-xs">
                        <strong>{u.seismic}</strong>
                        {sourceBlock(s.fileKey, h.pageNumber, h.sourceText)}
                      </div>
                    ) : null;
                  })}
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2">
            {queue.slice(0, 3).map((k) => (
              <Button key={k} size="small" className="!max-w-full" onClick={() => move(k)}>
                <span className="truncate">
                  P.{pageFor(k)} · {fieldTitle(k)}
                </span>
              </Button>
            ))}
            {queue[0] &&
              pageFor(queue[0]) === pageFor(currentKey) &&
              queue.find((k) => pageFor(k) !== pageFor(currentKey)) && (
                <Button
                  type="link"
                  size="small"
                  onClick={() => {
                    const page = pageFor(currentKey);
                    setSkipped((prev) => [...new Set([...prev, ...blanks.filter((k) => pageFor(k) === page)])]);
                    move(queue.find((k) => pageFor(k) !== page)!);
                  }}
                >
                  {u.skip} →
                </Button>
              )}
          </div>
        </>
      )}
      {mode === "auto" && (
        <>
          <Input
            aria-label={t.search}
            prefix={<SearchOutlined />}
            placeholder={t.search}
            allowClear
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            onPressEnter={(e) => e.preventDefault()}
          />
          {!filtered.length && <span role="status">{t.noMatch}</span>}
          <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
            {filtered.map((c) => (
              <div
                key={c.id}
                data-quick-key={c.key}
                className="grid items-center gap-2 py-2 pr-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
              >
                <div className="min-w-0 text-sm">
                  <div className="text-xs text-slate-600">{fieldTitle(c.key)}</div>
                  <strong className="break-words">{c.value}</strong>
                </div>
                {sourceBlock(c.fileKey, c.pageNumber, c.sourceText)}
                <Button onClick={() => form.locate(c.key)}>{t.open}</Button>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
