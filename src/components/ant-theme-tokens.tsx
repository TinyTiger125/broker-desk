"use client";
import { theme } from "antd";

// Bridge the existing form layout variables to the same theme as the official controls.
export function AntThemeTokens() {
  const {token:t}=theme.useToken();
  const values={
    background:t.colorBgLayout, foreground:t.colorText, "bd-ink":t.colorText,
    "bd-surface":t.colorBgContainer, "bd-surface-soft":t.colorFillQuaternary, "bd-muted":t.colorTextSecondary,
    "bd-accent":t.colorPrimary, "bd-accent-dark":t.colorPrimaryActive, "bd-info-bg":t.colorInfoBg,
    "bd-line":t.colorBorderSecondary,"bd-line-strong":t.colorBorder,"bd-warning-bg":t.colorWarningBg,
    "bd-danger-bg":t.colorErrorBg,"bd-success-bg":t.colorSuccessBg,"bd-neutral-bg":t.colorFillTertiary,
    "bd-radius-sm":t.borderRadiusSM+"px","bd-radius-md":t.borderRadius+"px","bd-radius-lg":t.borderRadiusLG+"px",
    "bd-text-sm":t.fontSize+"px","bd-text-lg":t.fontSizeHeading4+"px","bd-text-xl":t.fontSizeHeading3+"px",
    "bd-weight-bold":t.fontWeightStrong, "bd-leading-normal":t.lineHeight,
  };
  return <style>{":root{"+Object.entries(values).map(([k,v])=>"--"+k+":"+v).join(";")+"}html[lang] body{font-family:"+t.fontFamily+"}"}</style>;
}
