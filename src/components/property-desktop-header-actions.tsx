"use client";

import { Button, Flex } from "antd";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { Locale } from "@/lib/locale";

const copy = {
  ja: { add: "新規物件", save: "保存", saving: "保存中…", collapse: "全部折りたたむ" },
  zh: { add: "新增物件", save: "保存", saving: "保存中…", collapse: "全部收起" },
  ko: { add: "매물 추가", save: "저장", saving: "저장 중…", collapse: "모두 접기" },
} as const satisfies Record<Locale, Record<string, string>>;

function isPropertyEditPath(pathname: string) {
  return /^\/properties\/[^/]+\/edit$/.test(pathname);
}

function buildPropertyCreateHref(pathname: string, search: string) {
  if (pathname === "/properties") {
    const returnTo = `${pathname}${search}`;
    return `/properties/new?returnTo=${encodeURIComponent(returnTo)}`;
  }
  if (pathname === "/organize-center") {
    const params = new URLSearchParams(search);
    if (params.get("type") === "property") {
      const returnTo = `${pathname}${search}`;
      return `/properties/new?returnTo=${encodeURIComponent(returnTo)}`;
    }
  }
  return "/properties/new";
}

export function PropertyDesktopHeaderActions({ locale, canCreate }: { locale: Locale; canCreate: boolean }) {
  const pathname = usePathname() ?? "/";
  const searchParams = useSearchParams();
  const search = searchParams.toString();
  const text = copy[locale];
  const listRoute = pathname === "/properties" || (pathname === "/organize-center" && searchParams.get("type") === "property");
  const formRoute = pathname === "/properties/new" || isPropertyEditPath(pathname);
  const [formId, setFormId] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!formRoute) return;
    const findForm = () => {
      const form = document.querySelector<HTMLFormElement>(
        pathname === "/properties/new" ? "form#property-new-form" : "form[id^='property-edit-form-']",
      );
      setFormId(form?.id ?? null);
      setPending(form?.dataset.propertyFormPending === "true");
    };
    findForm();
    const handleFormState = (event: Event) => {
      const detail = (event as CustomEvent<{ formId?: string; pending?: boolean }>).detail;
      if (detail?.formId) {
        setFormId(detail.formId);
        setPending(Boolean(detail.pending));
      }
    };
    window.addEventListener("broker-desk:property-form-state", handleFormState);
    return () => window.removeEventListener("broker-desk:property-form-state", handleFormState);
  }, [formRoute, pathname]);

  const createHref = useMemo(() => buildPropertyCreateHref(pathname, search ? `?${search}` : ""), [pathname, search]);
  if (listRoute && !canCreate) return null;
  if (!listRoute && (!formRoute || !formId)) return null;

  return (
    <Flex data-property-topbar-actions align="center" gap="small">
      {listRoute ? (
        <Button
          type="primary"
          size="middle"
          href={createHref}
          data-testid="property-topbar-create"
        >
          {text.add}
        </Button>
      ) : (
        <>
          <Button
            type="default"
            size="middle"
            data-testid="property-topbar-collapse-all"
            onClick={() => window.dispatchEvent(new CustomEvent("broker-desk:property-collapse-all"))}
            className="shrink-0"
          >
            {text.collapse}
          </Button>
          <Button
            htmlType="submit"
            data-testid="property-topbar-save"
            onClick={()=>window.dispatchEvent(new Event("broker-desk:property-show-edit"))}
            form={formId ?? undefined}
            disabled={pending}
            type="primary"
            size="middle"
            className="shrink-0"
          >
            {pending ? text.saving : text.save}
          </Button>
        </>
      )}
    </Flex>
  );
}
