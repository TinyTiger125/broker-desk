"use client";
import { useRef, useState, type ReactNode } from "react";
import { Button, Popover } from "antd";

export function HeaderPopover({title,children,trigger}: {title:string;panelClassName:string;children:ReactNode;trigger:ReactNode}) {
  const [open,setOpen]=useState(false);
  const ref=useRef<HTMLButtonElement>(null);
  return <Popover placement="bottomRight" trigger={["hover","click"]} open={open} onOpenChange={setOpen}
    content={<div className="bd-settings-content" onKeyDown={e=>{if(e.key==="Escape"){setOpen(false);ref.current?.focus()}}}>{children}</div>}>
    <Button ref={ref} aria-label={title} title={title} aria-expanded={open} aria-haspopup="dialog"
      onKeyDown={e=>{if(e.key==="Escape")setOpen(false)}} icon={trigger}/>
  </Popover>;
}
