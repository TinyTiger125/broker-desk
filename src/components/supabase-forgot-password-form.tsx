"use client";
import { Alert, Button, Card, Input } from "antd";

import { useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { Locale } from "@/lib/locale";

export function SupabaseForgotPasswordForm({ locale = "zh" }: { locale?: Locale }) {
  const copy = locale === "ja"
    ? {
        success: "有効なアカウントに登録されたメールアドレスであれば、パスワード再設定メールを送信しました。受信トレイを確認してください。",
        email: "メールアドレス",
        submit: "再設定メールを送信",
      }
    : {
        success: "如果邮箱对应有效账户，密码重置邮件已发送。请检查收件箱。",
        email: "邮箱",
        submit: "发送重置邮件",
      };
  const [email, setEmail] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    try {
      const supabase = createSupabaseBrowserClient();
      await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/auth/callback?next=/reset-password`,
      });
    } catch {
      // Keep the same response for unknown and known accounts.
    } finally {
      setSubmitted(true);
      setPending(false);
    }
  }

  if (submitted) {
    return <Alert role="status" showIcon type="success" title={copy.success}/>;
  }

  return (
    <Card><form onSubmit={submit} className="grid gap-4">
      <label className="grid gap-2 text-sm font-bold text-slate-900">
        <span>{copy.email}</span>
        <Input required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} />
      </label>
      <Button type="primary" htmlType="submit" loading={pending} disabled={pending}>{pending ? "…" : copy.submit}</Button>
    </form></Card>
  );
}
