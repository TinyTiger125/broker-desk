"use client";
import { Alert, Button, Tag } from "antd";

import { useCallback, useEffect, useRef, useState } from "react";

export type WorkspaceOption = {
  tenantId: string;
  name: string;
  accountLabel: string;
  roleLabel: string;
};

type WorkspaceSelectorProps = {
  items: WorkspaceOption[];
  copy: {
    loading: string;
    choose: string;
    error: string;
  };
  returnTo?: string;
};

export function WorkspaceSelector({ items, copy, returnTo = "/" }: WorkspaceSelectorProps) {
  const [pendingTenantId, setPendingTenantId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const pendingRef = useRef(false);
  const failedTenantIdRef = useRef<string | null>(null);
  const optionRefs = useRef(new Map<string, HTMLButtonElement>());

  useEffect(() => {
    if (!error || !failedTenantIdRef.current) return;
    optionRefs.current.get(failedTenantIdRef.current)?.focus();
  }, [error]);

  useEffect(() => {
    const blockPendingNavigation = (event: MouseEvent) => {
      if (!pendingRef.current || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement) || anchor.target.toLowerCase() === "_blank" || anchor.hasAttribute("download")) return;
      const destination = new URL(anchor.href, window.location.href);
      if (destination.origin !== window.location.origin || destination.pathname === "/workspace") return;
      event.preventDefault();
      event.stopPropagation();
    };

    window.addEventListener("click", blockPendingNavigation, true);
    return () => {
      window.removeEventListener("click", blockPendingNavigation, true);
    };
  }, []);

  const chooseWorkspace = useCallback(
    async (tenantId: string) => {
      if (pendingRef.current) return;
      setError("");
      failedTenantIdRef.current = null;
      pendingRef.current = true;
      setPendingTenantId(tenantId);
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 10000);
      try {
        const response = await fetch("/api/workspace", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ tenantId }),
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        });
        const result = (await response.json()) as { ok?: boolean };
        if (!response.ok || !result.ok) throw new Error("workspace_selection_failed");
        // The response has already persisted the tenant cookie. The pending
        // navigation guard keeps this selector mounted until this complete
        // navigation reads the cookie on the next server render.
        window.location.replace(returnTo);
      } catch {
        failedTenantIdRef.current = tenantId;
        pendingRef.current = false;
        setPendingTenantId(null);
        setError(copy.error);
      } finally {
        window.clearTimeout(timeoutId);
      }
    },
    [copy.error, returnTo],
  );

  return (
    <div className="grid gap-3" aria-busy={pendingTenantId !== null || undefined}>
      {items.map((item) => {
        const pending = pendingTenantId === item.tenantId;
        return (
          <Button
            key={item.tenantId}
            ref={(node) => {
              if (node instanceof HTMLButtonElement) optionRefs.current.set(item.tenantId, node);
              else optionRefs.current.delete(item.tenantId);
            }}
            htmlType="button"
            onClick={() => void chooseWorkspace(item.tenantId)}
            disabled={pendingTenantId !== null}
            data-workspace-tenant-id={item.tenantId}
            block style={{height:"auto",minHeight:64,padding:"12px 16px",justifyContent:"space-between",whiteSpace:"normal",textAlign:"start"}}
          >
            <span className="min-w-0">
              <span className="block break-words text-base font-black text-slate-950">{item.name}</span>
              <span className="mt-1 block text-sm text-slate-600">{item.accountLabel}</span>
            </span>
            <Tag>
              {pending ? copy.loading : item.roleLabel}
            </Tag>
          </Button>
        );
      })}
      {error ? <Alert role="alert" showIcon type="error" title={error}/> : null}
      <p className="mt-1 text-sm text-slate-500">{copy.choose}</p>
    </div>
  );
}
