"use client";

import { useFormStatus } from "react-dom";
import { Button } from "antd";

export function TemplateCopyButton({ idleLabel, pendingLabel }: { idleLabel: string; pendingLabel: string }) {
  const { pending } = useFormStatus();
  return (
    <Button
      htmlType="submit"
      type="default"
      size="large"
      loading={pending}
      aria-live="polite"
      className="w-full"
    >
      {!pending ? <span aria-hidden="true" className="material-symbols-outlined text-[18px]">content_copy</span> : null}
      {pending ? pendingLabel : idleLabel}
    </Button>
  );
}
