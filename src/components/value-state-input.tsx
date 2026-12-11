"use client";

import { Input, theme, type InputProps } from "antd";
import type { ComponentProps } from "react";

// Presence is a visual cue only; it does not imply review or validation.
export function hasFieldContent(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0;
  const text = String(value ?? "").trim();
  return text !== "" && text !== "[]";
}

function ValueInput(props: InputProps) {
  const { token } = theme.useToken();
  const filled = hasFieldContent(props.value ?? props.defaultValue);
  return <Input {...props} data-value-filled={filled} style={{ backgroundColor: props.disabled ? undefined : filled ? token.colorPrimaryBg : token.colorBgContainer, ...props.style }} />;
}

function ValueTextArea(props: ComponentProps<typeof Input.TextArea>) {
  const { token } = theme.useToken();
  const filled = hasFieldContent(props.value ?? props.defaultValue);
  return <Input.TextArea {...props} data-value-filled={filled} style={{ backgroundColor: props.disabled ? undefined : filled ? token.colorPrimaryBg : token.colorBgContainer, ...props.style }} />;
}

export const ValueStateInput = Object.assign(ValueInput, { TextArea: ValueTextArea });
