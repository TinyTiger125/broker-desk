"use client";
import { Alert, Button, Card, Input } from "antd";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { Locale } from "@/lib/locale";

export async function updateSupabasePassword(
  auth: { updateUser: (input: { password: string }) => Promise<{ error: unknown | null }> },
  password: string,
) {
  const { error } = await auth.updateUser({ password });
  if (error) throw error;
}

export function SupabaseResetPasswordForm({ locale = "zh" }: { locale?: Locale }) {
  const router = useRouter();
  const copy = locale === "ja"
    ? {
        invalid: "パスワードは8文字以上で、2つの入力が一致している必要があります。",
        success: "パスワードを更新しました。もう一度ログインしてください。",
        failure: "パスワードを更新できませんでした。メールを開き直して、もう一度お試しください。",
        password: "新しいパスワード",
        confirmation: "新しいパスワード（確認）",
        submit: "パスワードを更新",
      }
    : {
        invalid: "密码至少需要 8 位，且两次输入必须一致。",
        success: "密码已更新，请重新登录。",
        failure: "密码更新失败，请重新打开邮件后再试。",
        password: "新密码",
        confirmation: "确认新密码",
        submit: "更新密码",
      };
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password.length < 8 || password !== confirmation) { setMessage(copy.invalid); return; }
    setPending(true); setMessage(null);
    try {
      await updateSupabasePassword(createSupabaseBrowserClient().auth, password);
      setMessage(copy.success);
      window.setTimeout(() => router.replace("/sign-in"), 600);
    } catch { setMessage(copy.failure); }
    finally { setPending(false); }
  }

  return <Card><form onSubmit={submit} className="grid gap-4">
    <label className="grid gap-2 text-sm font-bold"><span>{copy.password}</span><Input required minLength={8} type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
    <label className="grid gap-2 text-sm font-bold"><span>{copy.confirmation}</span><Input required minLength={8} type="password" autoComplete="new-password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></label>
    {message ? <Alert role="status" showIcon type="info" title={message}/> : null}
    <Button type="primary" htmlType="submit" loading={pending} disabled={pending}>{pending ? "…" : copy.submit}</Button>
  </form></Card>;
}
