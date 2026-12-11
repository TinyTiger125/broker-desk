"use client";
import { Button, Popover } from "antd";
import { QuestionCircleOutlined } from "@ant-design/icons";
import { useState, type ReactNode } from "react";
export function AntContextHelp({label, children}: {label:string; children:ReactNode}) {
  const [open, setOpen] = useState(false);
  return <Popover open={open} onOpenChange={setOpen} trigger="click" placement="bottomLeft" content={<div style={{maxWidth:300}}>{children}</div>}>
    <Button type="text" icon={<QuestionCircleOutlined />} aria-label={label} aria-expanded={open} onKeyDown={e=>{if(e.key==="Escape")setOpen(false)}} />
  </Popover>;
}
