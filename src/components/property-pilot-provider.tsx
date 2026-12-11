"use client";
import {type ReactNode} from "react";
import {ConfigProvider} from "antd";
import zh from "antd/locale/zh_CN";import ja from "antd/locale/ja_JP";import ko from "antd/locale/ko_KR";
import type {Locale} from "@/lib/locale";
export function PropertyPilotProvider({locale,children}:{locale:Locale;children:ReactNode}){
 return <ConfigProvider locale={{zh,ja,ko}[locale]} theme={{inherit:false}}>{children}</ConfigProvider>;
}
