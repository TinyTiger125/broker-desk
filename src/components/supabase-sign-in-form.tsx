"use client";
import { Alert, Button, Card, Input } from "antd";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export function SupabaseSignInForm({
  emailLabel,
  passwordLabel,
  submitLabel,
  errorLabel,
  forgotPasswordLabel = "パスワードを忘れた場合",
}: {
  emailLabel: string;
  passwordLabel: string;
  submitLabel: string;
  errorLabel: string;
  forgotPasswordLabel?: string;
}) {
  const router = useRouter();
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => { setHydrated(true); }, []);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const result = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (result.error) {
        setError(errorLabel);
        return;
      }
      router.replace("/workspace");
      router.refresh();
    } catch {
      setError(errorLabel);
    } finally {
      setPending(false);
    }
  }

  return (
    <Card><form data-auth-hydrated={hydrated} onSubmit={submit} className="grid gap-4">
      <label className="grid gap-2 text-sm font-bold text-slate-900">
        <span>{emailLabel}</span>
        <Input
          required
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </label>
      <label className="grid gap-2 text-sm font-bold text-slate-900">
        <span>{passwordLabel}</span>
        <Input
          required
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </label>
      {error ? <Alert role="alert" type="error" showIcon title={error}/> : null}
      <Button type="primary" htmlType="submit" loading={pending}
        disabled={!hydrated || pending}
      >
        {pending ? "…" : submitLabel}
      </Button>
      <a href="/forgot-password" className="text-center text-sm font-bold text-[#1960a3] underline underline-offset-4">
        {forgotPasswordLabel}
      </a>
    </form></Card>
  );
}
