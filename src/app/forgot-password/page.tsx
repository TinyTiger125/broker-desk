import { getLocale } from "@/lib/locale";
import { Result } from "antd";
import Link from "next/link";
import { SupabaseForgotPasswordForm } from "@/components/supabase-forgot-password-form";
import { isSupabaseAuthEnabled } from "@/lib/auth-mode";

export default async function ForgotPasswordPage() {
  const locale = await getLocale();
  if (!isSupabaseAuthEnabled()) return <main className="broker-desk-auth-route"><Result status="info" title={locale === "ja" ? "ログインサービスが未設定です。" : "登录服务尚未配置。"}/></main>;
  return (
    <main className="broker-desk-auth-route mx-auto grid min-h-screen max-w-xl content-center gap-6 px-6 py-12">
      <div><p className="text-sm font-black uppercase tracking-[0.14em] text-[#1960a3]">Broker Desk</p><h1 className="mt-3 text-3xl font-black text-slate-950">{locale === "ja" ? "パスワードを再設定" : "重置密码"}</h1><p className="mt-3 text-sm leading-6 text-slate-600">{locale === "ja" ? "招待されたメールアドレスを入力してください。アカウントの有無にかかわらず、同じ結果を表示します。" : "输入受邀请的邮箱。无论账户是否存在，我们都会显示相同结果。"}</p></div>
      <SupabaseForgotPasswordForm locale={locale} />
      <Link href="/sign-in" className="text-sm font-bold text-[#1960a3] underline">{locale === "ja" ? "ログインへ戻る" : "返回登录"}</Link>
    </main>
  );
}
