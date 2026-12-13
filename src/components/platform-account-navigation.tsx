import Link from "next/link";
import type { Locale } from "@/lib/locale";

type PlatformAccountNavigationProps = {
  locale: Locale;
  active: "accounts" | "closed-beta";
};

const copy = {
  ja: { label: "プラットフォーム管理", accounts: "アカウント管理", closedBeta: "クローズドベータ" },
  zh: { label: "平台管理", accounts: "账户管理", closedBeta: "封闭测试" },
  ko: { label: "플랫폼 관리", accounts: "계정 관리", closedBeta: "클로즈드 베타" },
} as const;

export function PlatformAccountNavigation({ locale, active }: PlatformAccountNavigationProps) {
  const text = copy[locale];
  return (
    <nav aria-label={text.label} className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
      <Link
        href="/platform/accounts"
        aria-current={active === "accounts" ? "page" : undefined}
        className={`inline-flex min-h-8 items-center rounded-md border px-3 py-1 text-sm font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0046ad] ${active === "accounts" ? "border-blue-100 bg-blue-50 text-blue-700" : "border-transparent bg-white text-slate-700 hover:bg-slate-50"}`}
      >
        {text.accounts}
      </Link>
      <Link
        href="/platform/closed-beta"
        aria-current={active === "closed-beta" ? "page" : undefined}
        className={`inline-flex min-h-8 items-center rounded-md border px-3 py-1 text-sm font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0046ad] ${active === "closed-beta" ? "border-blue-100 bg-blue-50 text-blue-700" : "border-transparent bg-white text-slate-700 hover:bg-slate-50"}`}
      >
        {text.closedBeta}
      </Link>
    </nav>
  );
}
