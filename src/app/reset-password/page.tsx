import { getLocale } from "@/lib/locale";
import { Result } from "antd";
import Link from "next/link";
import { SupabaseResetPasswordForm } from "@/components/supabase-reset-password-form";
import { isSupabaseAuthEnabled } from "@/lib/auth-mode";

export default async function ResetPasswordPage() {
  const locale = await getLocale();
  if (!isSupabaseAuthEnabled()) return <main className="broker-desk-auth-route"><Result status="info" title={locale === "ja" ? "ログインサービスが未設定です。" : "登录服务尚未配置。"}/></main>;
  return <main className="broker-desk-auth-route mx-auto grid min-h-screen max-w-xl content-center gap-6 px-6 py-12"><div><p className="text-sm font-black uppercase tracking-[0.14em] text-[#1960a3]">Broker Desk</p><h1 className="mt-3 text-3xl font-black text-slate-950">{locale === "ja" ? "新しいパスワードを設定" : "设置新密码"}</h1></div><SupabaseResetPasswordForm locale={locale} /><Link href="/sign-in" className="text-sm font-bold text-[#1960a3] underline">{locale === "ja" ? "ログインへ戻る" : "返回登录"}</Link></main>;
}
