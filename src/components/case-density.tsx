"use client";

import { Segmented, Space, Typography } from "antd";
import { useSyncExternalStore } from "react";
import type { ComponentPropsWithRef } from "react";
import type { Locale } from "@/lib/locale";
import styles from "./case-quick-layout.module.css";

type Density = "auto" | "compact" | "comfortable";
const storageKey = "brokerdesk.case-density.v1";
const changeEvent = "brokerdesk:case-density-change";
let fallback: Density = "auto";

function parseDensity(value: string | null): Density {
  return value === "compact" || value === "comfortable" ? value : "auto";
}

function snapshot(): Density {
  try { return parseDensity(window.localStorage.getItem(storageKey)); }
  catch { return fallback; }
}

function subscribe(onChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === storageKey || event.key === null) onChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(changeEvent, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(changeEvent, onChange);
  };
}

function setDensity(value: Density) {
  fallback = value;
  try { window.localStorage.setItem(storageKey, value); } catch { /* Session-only when browser storage is unavailable. */ }
  window.dispatchEvent(new Event(changeEvent));
}

function useDensity() {
  return useSyncExternalStore(subscribe, snapshot, () => "auto" as Density);
}

export function CaseDensityWorkspace({ className = "", ...props }: ComponentPropsWithRef<"div">) {
  const density = useDensity();
  return <div {...props} className={`${styles.workspace} ${className}`} data-case-density={density} />;
}

export function CaseDensitySwitch({ locale }: { locale: Locale }) {
  const density = useDensity();
  const labels = locale === "zh"
    ? { title: "显示密度", auto: "自动", compact: "紧凑", comfortable: "舒适" }
    : locale === "ko"
      ? { title: "표시 밀도", auto: "자동", compact: "조밀", comfortable: "여유" }
      : { title: "表示密度", auto: "自動", compact: "コンパクト", comfortable: "ゆったり" };
  return <Space size="small" wrap>
    <Typography.Text type="secondary">{labels.title}</Typography.Text>
    <Segmented<Density>
      aria-label={labels.title}
      value={density}
      options={(["auto", "compact", "comfortable"] as const).map(value => ({ value, label: labels[value] }))}
      onChange={setDensity}
    />
  </Space>;
}

// All record editors share the existing persisted preference (no key migration).
export const FormDensityWorkspace = CaseDensityWorkspace;
export const FormDensitySwitch = CaseDensitySwitch;
