"use client";
import type { Locale } from "@/lib/locale";
import { Button } from "antd";

import { useClerk } from "@clerk/nextjs";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export function WorkspaceSignOutButton({ label, provider = "clerk", locale }: { label: string; provider?: "clerk" | "supabase"; locale?: Locale }) {
  return provider === "supabase" ? <SupabaseWorkspaceSignOutButton label={label} locale={locale} /> : <ClerkWorkspaceSignOutButton label={label} />;
}

function ClerkWorkspaceSignOutButton({ label }: { label: string }) {
  const { signOut } = useClerk();
  return (
    <Button htmlType="button"
      onClick={() => signOut({ redirectUrl: "/sign-in" })}
    >
      {label}
    </Button>
  );
}

function SupabaseWorkspaceSignOutButton({ label, locale }: { label: string; locale?: Locale }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  async function signOut() {
    if (pending) return;
    setPending(true);
    setError(false);
    try {
      const { error: signOutError } = await createSupabaseBrowserClient().auth.signOut();
      if (!signOutError) {
        router.push("/sign-in");
        router.refresh();
        return;
      }
      setError(true);
      setPending(false);
    } catch {
      setError(true);
      setPending(false);
    }
  }

  return (
    <div className="grid gap-1">
      <Button htmlType="button"
        onClick={() => void signOut()}
        disabled={pending} loading={pending}
        aria-busy={pending}
      >
        {pending ? (locale === "ja" ? "ログアウト中…" : "退出中…") : label}
      </Button>
      {error ? <p role="alert" className="text-xs font-semibold text-red-700">{locale === "ja" ? "ログアウトできませんでした。再度お試しください。" : "退出失败，请重试。"}</p> : null}
    </div>
  );
}
