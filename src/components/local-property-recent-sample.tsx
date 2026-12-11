"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Locale } from "@/lib/locale";

type LocalPropertyRecentSampleProps = {
  enabled: boolean;
  locale: Locale;
};

type LocalPropertyJourneySnapshot = {
  values?: { name?: string; roomNumber?: string; area?: string };
  journey?: { status?: string; savedAt?: string };
};

const copy = {
  ja: {
    title: "ローカル最近記録",
    label: "合成サンプル",
    reopen: "保存済みサンプルを再開",
    notSet: "未入力",
    saved: "ローカル保存済み",
  },
  zh: {
    title: "本地最近记录",
    label: "合成样例",
    reopen: "重新打开已保存样例",
    notSet: "未填写",
    saved: "已本地保存",
  },
  ko: {
    title: "로컬 최근 기록",
    label: "합성 샘플",
    reopen: "저장된 샘플 다시 열기",
    notSet: "미입력",
    saved: "로컬 저장됨",
  },
} as const;

export function LocalPropertyRecentSample({ enabled, locale }: LocalPropertyRecentSampleProps) {
  const [snapshot, setSnapshot] = useState<LocalPropertyJourneySnapshot | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    try {
      const raw = window.localStorage.getItem("broker-desk:local-property-journey:saved");
      if (!raw) return;
      const parsed = JSON.parse(raw) as LocalPropertyJourneySnapshot;
      if (parsed.journey?.status === "saved") queueMicrotask(() => { if (active) setSnapshot(parsed); });
    } catch {
      queueMicrotask(() => { if (active) setSnapshot(null); });
    }
    return () => { active = false; };
  }, [enabled]);
  if (!enabled || !snapshot) return null;
  const text = copy[locale];
  const name = snapshot.values?.name?.trim() || text.label;
  const room = snapshot.values?.roomNumber?.trim() || text.notSet;
  const area = snapshot.values?.area?.trim() || text.notSet;
  return (
    <section data-testid="local-property-recent-sample" aria-labelledby="local-property-recent-sample-heading" className="rounded-lg border border-slate-300 bg-slate-50 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="local-property-recent-sample-heading" className="text-sm font-bold text-slate-900">{text.title}</h2>
          <p className="mt-1 truncate text-sm font-semibold text-slate-800">{name} · {room}</p>
          <p className="mt-1 text-xs text-slate-600">{area} · {text.saved}</p>
        </div>
        <Link href="/properties/new?sample=c3-local-journey&resume=1" className="inline-flex min-h-10 items-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-700 hover:bg-slate-100">{text.reopen}</Link>
      </div>
    </section>
  );
}
