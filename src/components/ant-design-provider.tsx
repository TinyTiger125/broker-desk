"use client";
import { ConfigProvider } from "antd";
import { AntThemeTokens } from "./ant-theme-tokens";
import ja from "antd/locale/ja_JP";
import zh from "antd/locale/zh_CN";
import ko from "antd/locale/ko_KR";
import type { ReactNode } from "react";
import type { Locale } from "@/lib/locale";

const locales = { ja, zh, ko };
export function AntDesignProvider({locale, children}: {locale: Locale; children: ReactNode}) {
  return <ConfigProvider componentSize="middle" locale={locales[locale]} button={{autoInsertSpace: false}}><AntThemeTokens/>{children}</ConfigProvider>;
}
