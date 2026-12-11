"use client";
import { createContext, useContext, useEffect, useState, type InputHTMLAttributes, type TextareaHTMLAttributes, type ButtonHTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button, Collapse, Flex, Input, Space, Tooltip, Typography, theme } from "antd";
import { CheckOutlined, LockOutlined, UnlockOutlined, QuestionCircleOutlined } from "@ant-design/icons";
import type { Locale } from "@/lib/locale";

export const SubjectNative = createContext(false);
export function useSubjectDesktop(enabled: boolean) {
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const mq = window.matchMedia("(min-width:1024px)");
    const sync = () => setDesktop(mq.matches);
    sync(); mq.addEventListener("change", sync); return () => mq.removeEventListener("change", sync);
  }, [enabled]);
  return enabled && desktop;
}
export function SubjectInput(props:InputHTMLAttributes<HTMLInputElement> & {unit?:string}) {
  const native=useContext(SubjectNative);
  const {unit,...plain}=props;
  if (!native) return <input {...plain}/>;
  const {size: _size,className: _class,...input}=plain; void _size; void _class;
  return <Input {...input} suffix={unit} status={input["aria-invalid"] ? "error":undefined}/>;
}
export function SubjectArea(props:TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const native=useContext(SubjectNative);
  return native?<Input.TextArea {...props} className={undefined}/>:<textarea {...props}/>;
}
export function SubjectButton(props:ButtonHTMLAttributes<HTMLButtonElement>) {
  const native=useContext(SubjectNative);
  if(!native) return <button {...props}/>;
  const {type,className:_cls,color:_color,...rest}=props;void _cls;void _color;
  return <Button {...rest} htmlType={type||"button"}/>;
}
type PanelProps={section:string;title:string;hint?:string;expanded:boolean;toggle:()=>void;summary:string;locked:boolean;lockLabel?:string;toggleLock?:()=>void;remaining:number;confirm?:()=>void;locale:Locale;children:ReactNode};
export function SubjectPanel({section,title,hint,expanded,toggle,summary,locked,lockLabel,toggleLock,remaining,confirm,locale,children}:PanelProps){
 const {token:t}=theme.useToken();
 const label=locale==="zh"?"确认剩余 "+remaining+" 项":locale==="ko"?"남은 "+remaining+"개 확인":"残り"+remaining+"件を確認";
 return <section data-subject-group={section} aria-labelledby={`client-${section}-heading`}><Collapse activeKey={expanded?[section]:[]} onChange={toggle} styles={locked?{header:{background:t.colorFillSecondary},body:{background:t.colorFillQuaternary}}:undefined} items={[{key:section,forceRender:true,label:<Space><Typography.Text strong id={`client-${section}-heading`}>{title}</Typography.Text><Typography.Text type="secondary">{summary}</Typography.Text>{hint&&<Tooltip title={hint}><QuestionCircleOutlined aria-label={hint}/></Tooltip>}</Space>,children:<div id={`client-${section}-content`}><Flex justify="end" gap="small" style={{marginBottom:t.marginSM}}>{remaining>0&&confirm&&<Button disabled={locked} onClick={confirm} data-testid="client-sample-confirm-group" icon={<CheckOutlined/>}>{label}</Button>}{toggleLock&&<Button data-testid="client-sample-lock-toggle" aria-pressed={locked} title={lockLabel} aria-label={lockLabel} icon={locked?<LockOutlined/>:<UnlockOutlined/>} onClick={toggleLock}/>}</Flex>{children}</div>}]} /></section>;
}
export function SubjectTools({formId,collapse,label,save,busy,disabled,readOnly}:{formId:string;collapse:()=>void;label:string;save:string;busy:boolean;disabled:boolean;readOnly:boolean}){
 const [slot,setSlot]=useState<HTMLElement|null>(null);
 useEffect(()=>{const frame=requestAnimationFrame(()=>setSlot(document.getElementById("subject-topbar-slot")));return ()=>cancelAnimationFrame(frame)},[formId]);
 const actions=<Space><Button data-testid="client-collapse-all" onClick={collapse}>{label}</Button>{!readOnly&&<Button type="primary" htmlType="submit" form={formId} loading={busy} disabled={disabled} data-testid="subject-topbar-save">{save}</Button>}</Space>;
 return slot?createPortal(actions,slot):actions;
}
export function SubjectEditTitle({name,title,help,back,backLabel,relation,relationLabel,densityControl}:{name?:string;title:string;help?:string;back:string;backLabel:string;relation?:string;relationLabel?:string;densityControl?:ReactNode}){
 return <Flex align="center" justify="space-between" gap="middle" wrap><Flex vertical gap={4}><Space><Typography.Title level={1} style={{fontSize:26,margin:0}}>{name||title}</Typography.Title>{help&&<Tooltip title={help}><Button type="text" aria-label={help} icon={<QuestionCircleOutlined/>}/></Tooltip>}</Space>{name&&<Typography.Text type="secondary">{title}</Typography.Text>}</Flex><Space wrap>{densityControl}{relation&&<Button href={relation}>{relationLabel}</Button>}<Button href={back}>{backLabel}</Button></Space></Flex>
}
