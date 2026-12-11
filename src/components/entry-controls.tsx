"use client";
import { Button, Input } from "antd";
import type { ButtonHTMLAttributes, InputHTMLAttributes, TextareaHTMLAttributes } from "react";
export function SubmitControl({type="submit", className: _style, ...rest}:Omit<ButtonHTMLAttributes<HTMLButtonElement>,"color">) {
  return <Button {...rest} htmlType={type} type="primary"/>;
}
export function EntryInput({size,className: _style,...rest}:InputHTMLAttributes<HTMLInputElement>) {
  return <Input {...rest} htmlSize={size}/>;
}
export function EntryArea({className: _style,...rest}:TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <Input.TextArea {...rest}/>;
}
